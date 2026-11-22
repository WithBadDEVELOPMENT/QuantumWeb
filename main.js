const { app, BrowserWindow, Notification, net } = require('electron');
const { autoUpdater } = require('electron-updater');
const express = require('express');
const path = require('path');
const cheerio = require('cheerio');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const enc = encodeURIComponent;

async function get(url, extra = {}, init = {}) {
    const r = await net.fetch(url, {
        ...init,
        headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9', ...extra }
    });
    if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`);
    return r.text();
}

function unwrapBing(href) {
    try {
        const u = new URL(href);
        if (u.hostname.endsWith('bing.com') && u.pathname.startsWith('/ck/')) {
            const t = u.searchParams.get('u');
            if (t && t.startsWith('a1')) {
                return Buffer.from(t.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
            }
        }
    } catch { }
    return href;
}

async function bing(q, safe) {
    const html = await get(`https://www.bing.com/search?q=${enc(q)}&setlang=en-US&cc=US&count=20&adlt=${safe ? 'strict' : 'off'}`);
    const $ = cheerio.load(html);
    const out = [];
    $('li.b_algo').each((_, el) => {
        const a = $(el).find('h2 a').first();
        const url = unwrapBing(a.attr('href') || '');
        if (!/^https?:\/\//.test(url)) return;
        out.push({
            title: a.text().trim(),
            snippet: $(el).find('.b_caption p, .b_lineclamp2, .b_lineclamp3, .b_algoSlug').first().text().trim(),
            url
        });
    });
    return out;
}

async function brave(q, safe) {
    const html = await get(`https://search.brave.com/search?q=${enc(q)}&source=web`, { Cookie: `safesearch=${safe ? 'strict' : 'off'}` });
    const $ = cheerio.load(html);
    const out = [];
    $('div.snippet[data-type="web"]').each((_, el) => {
        const a = $(el).find('a').first();
        const url = a.attr('href') || '';
        if (!/^https?:\/\//.test(url)) return;
        out.push({
            title: ($(el).find('.title, .snippet-title').first().text() || a.text()).trim(),
            snippet: $(el).find('.snippet-description, .content').first().text().trim(),
            url
        });
    });
    return out;
}

async function ddg(q, safe) {
    const html = await get('https://html.duckduckgo.com/html/', { 'Content-Type': 'application/x-www-form-urlencoded' }, {
        method: 'POST',
        body: new URLSearchParams({ q, kp: safe ? '1' : '-2' }).toString()
    });
    const $ = cheerio.load(html);
    const out = [];
    $('.result').each((_, el) => {
        const a = $(el).find('.result__a').first();
        let url = a.attr('href') || '';
        const m = url.match(/uddg=([^&]+)/);
        if (m) url = decodeURIComponent(m[1]);
        if (url.startsWith('//')) url = 'https:' + url;
        if (!/^https?:\/\//.test(url)) return;
        out.push({ title: a.text().trim(), snippet: $(el).find('.result__snippet').text().trim(), url });
    });
    return out;
}

async function bingImages(q, safe) {
    const html = await get(`https://www.bing.com/images/async?q=${enc(q)}&first=1&count=40&mmasync=1&adlt=${safe ? 'strict' : 'off'}`);
    const $ = cheerio.load(html);
    const out = [];
    $('a.iusc').each((_, el) => {
        try {
            const m = JSON.parse($(el).attr('m'));
            if (m.murl) out.push({ img: m.murl, thumb: m.turl, title: String(m.t || q).replace(/<[^>]+>/g, '') });
        } catch { }
    });
    return out;
}

const srv = express();

srv.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '');
    const safe = req.query.safe === '1';
    const errors = [];
    let reached = false;
    for (const engine of [bing, brave, ddg]) {
        try {
            const results = await engine(q, safe);
            reached = true;
            if (results.length) return res.json({ results, engine: engine.name });
        } catch (e) {
            errors.push(e.message);
        }
    }
    if (reached) return res.json({ results: [] });
    res.status(502).json({ error: errors.join(' | ') || 'No search engine reachable' });
});

srv.get('/api/images', async (req, res) => {
    try {
        res.json({ results: await bingImages(String(req.query.q || ''), req.query.safe === '1') });
    } catch (e) {
        res.status(502).json({ results: [], error: e.message });
    }
});

srv.use(express.static(__dirname));

app.setAppUserModelId('com.quantum.browser');

let win = null;
let splash = null;
let startup = true;
let checkTimer = null;
let port = 0;

function notify(title, body) {
    if (Notification.isSupported()) new Notification({ title, body }).show();
}

function setStatus(text, pct) {
    if (splash && !splash.isDestroyed()) {
        splash.webContents.executeJavaScript(`setStatus(${JSON.stringify(text)}, ${pct})`).catch(() => { });
    }
}

function openMain() {
    if (win) return;
    win = new BrowserWindow({
        width: 1280,
        height: 800,
        backgroundColor: '#050507',
        webPreferences: { webviewTag: true }
    });
    win.setMenuBarVisibility(false);
    win.loadURL(`http://127.0.0.1:${port}/`);
    win.on('closed', () => { win = null; });
    if (splash && !splash.isDestroyed()) splash.close();
    splash = null;
}

function finishStartup() {
    clearTimeout(checkTimer);
    if (!startup) return;
    startup = false;
    openMain();
}

function openSplash() {
    splash = new BrowserWindow({
        width: 320,
        height: 280,
        frame: false,
        resizable: false,
        movable: true,
        center: true,
        alwaysOnTop: true,
        skipTaskbar: false,
        backgroundColor: '#0d0d12',
        show: false
    });
    splash.once('ready-to-show', () => {
        splash.show();
        setStatus('Checking for updates...', -1);
    });
    splash.loadFile(path.join(__dirname, 'updater.html'));
}

function startUpdater() {
    if (!app.isPackaged) return openMain();

    openSplash();
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => setStatus('Checking for updates...', -1));

    autoUpdater.on('update-available', info => {
        clearTimeout(checkTimer);
        notify('Update found', `Downloading QUANTUMweb ${info.version}...`);
        setStatus(`Downloading update ${info.version}`, 0);
    });

    autoUpdater.on('download-progress', p => {
        setStatus(`Downloading update... ${Math.round(p.percent)}%`, p.percent);
    });

    autoUpdater.on('update-downloaded', info => {
        if (startup) {
            notify('Update downloaded', `Installing QUANTUMweb ${info.version} now.`);
            setStatus('Installing update...', 100);
            setTimeout(() => autoUpdater.quitAndInstall(true, true), 2000);
        } else {
            notify('Update downloaded', `QUANTUMweb ${info.version} will install when you close the app.`);
        }
    });

    autoUpdater.on('update-not-available', finishStartup);
    autoUpdater.on('error', finishStartup);

    checkTimer = setTimeout(finishStartup, 15000);
    autoUpdater.checkForUpdates().catch(finishStartup);

    setInterval(() => autoUpdater.checkForUpdates().catch(() => { }), 60 * 60 * 1000);
}

const server = srv.listen(0, '127.0.0.1', () => {
    port = server.address().port;
    app.whenReady().then(startUpdater);
});

app.on('window-all-closed', () => {
    server.close();
    app.quit();
});