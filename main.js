const { app, BrowserWindow, Notification, net, ipcMain, session } = require('electron');
const { autoUpdater } = require('electron-updater');
const express = require('express');
const path = require('path');
const fs = require('fs');
const cheerio = require('cheerio');

app.disableHardwareAcceleration();

const enc = encodeURIComponent;
const PREFERRED_PORT = 47321;
const ALLOWED_FILES = new Set(['index.html', 'supabase-config.js', 'QUANTUMFavicon.png', 'QUANTUMTextIcon.png', 'QUANTUMwebFavicon.png']);
let UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const FALLBACK_UA = UA;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

function log(msg) {
    const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
    try {
        fs.appendFileSync(path.join(app.getPath('userData'), 'update.log'), `[${new Date().toISOString()}] ${text}\n`);
    } catch { }
}

async function get(url, extra = {}, init = {}) {
    const r = await net.fetch(url, {
        ...init,
        headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9', ...extra }
    });
    if (!r.ok) throw new Error(`${new URL(url).hostname} returned ${r.status}`);
    return r.text();
}

function localize(q, near) {
    return near ? q.replace(/\bnear me\b/i, `near ${near}`) : q;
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
let quoteCache = { day: '', data: null };

srv.get('/api/search', async (req, res) => {
    const q = localize(String(req.query.q || ''), String(req.query.near || ''));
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
        const q = localize(String(req.query.q || ''), String(req.query.near || ''));
        res.json({ results: await bingImages(q, req.query.safe === '1') });
    } catch (e) {
        res.status(502).json({ results: [], error: e.message });
    }
});

srv.get('/api/quote', async (req, res) => {
    const day = new Date().toISOString().slice(0, 10);
    if (quoteCache.day === day && quoteCache.data) return res.json(quoteCache.data);
    try {
        const r = await net.fetch('https://zenquotes.io/api/today', { headers: { 'User-Agent': UA } });
        if (!r.ok) throw new Error(`zenquotes.io returned ${r.status}`);
        const [d] = await r.json();
        quoteCache = { day, data: { q: d.q, a: d.a } };
        res.json(quoteCache.data);
    } catch (e) {
        res.status(502).json({ error: e.message });
    }
});

// Add authentication routes here.

srv.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
srv.get('/:file', (req, res, next) => {
    if (ALLOWED_FILES.has(req.params.file)) return res.sendFile(path.join(__dirname, req.params.file));
    next();
});

app.setAppUserModelId('com.quantum.browser');

let win = null;
let splash = null;
let server = null;
let startup = true;
let checkTimer = null;
let stallTimer = null;
let port = 0;

function notify(title, body) {
    if (Notification.isSupported()) new Notification({ title, body }).show();
}

function setStatus(text, pct) {
    if (splash && !splash.isDestroyed()) {
        splash.webContents.executeJavaScript(`setStatus(${JSON.stringify(text)}, ${JSON.stringify(pct ?? -1)})`).catch(() => { });
    }
}

function closeSplash() {
    if (splash && !splash.isDestroyed()) splash.close();
    splash = null;
}

function setupSession() {
    const ses = session.defaultSession;
    UA = ses.getUserAgent()
        .replace(/\sElectron\/[\d.]+/i, '')
        .replace(/\squantum-browser\/[\d.]+/i, '')
        .replace(/\sQUANTUMweb\/[\d.]+/i, '') || FALLBACK_UA;
    ses.setUserAgent(UA);

    ses.webRequest.onBeforeSendHeaders((details, callback) => {
        const h = details.requestHeaders;
        for (const k of Object.keys(h)) {
            if (k.toLowerCase() === 'sec-ch-ua' && typeof h[k] === 'string') {
                h[k] = h[k].replace(/,?\s*"Electron";v="[^"]*"/i, '').replace(/^\s*,\s*/, '');
            }
        }
        callback({ requestHeaders: h });
    });

    ses.setPermissionRequestHandler((wc, permission, callback) => {
        const allowed = ['media', 'fullscreen', 'clipboard-sanitized-write', 'notifications', 'geolocation'];
        callback(allowed.includes(permission));
    });
}

function openMain() {
    if (win) return;
    win = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 360,
        minHeight: 480,
        frame: false,
        show: false,
        backgroundColor: '#050507',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webviewTag: true,
            sandbox: false
        }
    });

    win.setMenuBarVisibility(false);

    win.webContents.on('will-attach-webview', (e, webPreferences, params) => {
        webPreferences.preload = path.join(__dirname, 'webview-preload.js');
        webPreferences.nodeIntegration = false;
        webPreferences.contextIsolation = false;
        webPreferences.sandbox = false;
        params.useragent = UA;
        params.allowpopups = 'true';
    });

    win.webContents.on('preload-error', (e, preloadPath, error) => {
        log(`Preload error in ${preloadPath}: ${error && error.stack}`);
    });

    win.on('maximize', () => win && win.webContents.send('win:state', true));
    win.on('unmaximize', () => win && win.webContents.send('win:state', false));
    win.once('ready-to-show', () => {
        win.show();
        closeSplash();
    });
    win.on('closed', () => { win = null; });
    win.loadURL(`http://127.0.0.1:${port}/`);
}

function finishStartup() {
    clearTimeout(checkTimer);
    clearTimeout(stallTimer);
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
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false
        }
    });
    splash.once('ready-to-show', () => {
        splash.show();
        setStatus('Checking for updates...', -1);
    });
    splash.loadFile(path.join(__dirname, 'updater.html'));
}

function startUpdater() {
    if (!app.isPackaged) {
        return openMain();
    }

    // Do not block the application behind the update splash screen.
    openMain();
    startup = false;

    autoUpdater.logger = {
        info: log,
        warn: log,
        error: log,
        debug: log
    };

    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    log(`Updater started. Installed version ${app.getVersion()}`);

    const armStall = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
            log('Download stalled');
            finishStartup();
        }, 60000);
    };

    autoUpdater.on('checking-for-update', () => setStatus('Checking for updates...', -1));

    autoUpdater.on('update-available', info => {
        clearTimeout(checkTimer);
        armStall();
        log(`Update available: ${info.version}`);
        notify('Update found', `Downloading QUANTUMweb ${info.version}...`);
        setStatus(`Downloading update ${info.version}`, 0);
    });

    autoUpdater.on('download-progress', p => {
        armStall();
        setStatus(`Downloading update... ${Math.round(p.percent)}%`, p.percent);
    });

    autoUpdater.on('update-downloaded', info => {
        clearTimeout(stallTimer);
        log(`Update downloaded: ${info.version}`);
        if (startup) {
            notify('Update downloaded', `Installing QUANTUMweb ${info.version} now.`);
            setStatus('Installing update...', 100);
            setTimeout(() => autoUpdater.quitAndInstall(false, true), 2000);
        } else {
            notify('Update downloaded', `QUANTUMweb ${info.version} will install when you close the app.`);
        }
    });

    autoUpdater.on('update-not-available', info => {
        log(`No update. Latest published version is ${info && info.version}`);
        finishStartup();
    });

    autoUpdater.on('error', err => {
        log(`Error: ${(err && err.stack) || err}`);
        if (!startup) return;
        setStatus('Update failed. Starting anyway...', -1);
        setTimeout(finishStartup, 2500);
    });

    checkTimer = setTimeout(() => {
        log('Update check timed out');
        finishStartup();
    }, 15000);

    autoUpdater.checkForUpdates().catch(err => {
        log(`Check failed: ${err}`);
        finishStartup();
    });

    setInterval(() => autoUpdater.checkForUpdates().catch(() => { }), 60 * 60 * 1000);
}

ipcMain.on('win:minimize', e => BrowserWindow.fromWebContents(e.sender)?.minimize());
ipcMain.on('win:maximize', e => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
});
ipcMain.on('win:close', e => BrowserWindow.fromWebContents(e.sender)?.close());
ipcMain.handle('site:clear', async () => {
    await session.defaultSession.clearStorageData();
    await session.defaultSession.clearCache();
});

app.on('web-contents-created', (_, contents) => {
    if (contents.getType() !== 'webview') return;
    contents.setWindowOpenHandler(({ url }) => {
        if (win && /^https?:\/\//i.test(url)) {
            win.webContents.executeJavaScript(`go(cur(),${JSON.stringify(url)})`).catch(() => { });
        }
        return { action: 'deny' };
    });
});

app.on('second-instance', () => {
    const w = win || splash;
    if (!w || w.isDestroyed()) return;
    if (w.isMinimized()) w.restore();
    w.focus();
});

function listen(p) {
    return new Promise((resolve, reject) => {
        const s = srv.listen(p, '127.0.0.1', () => resolve(s));
        s.once('error', reject);
    });
}

async function startServer() {
    try {
        return await listen(PREFERRED_PORT);
    } catch {
        return listen(0);
    }
}

if (gotLock) {
    startServer().then(s => {
        server = s;
        port = s.address().port;
        app.whenReady().then(() => {
            setupSession();
            startUpdater();
        });
    });
}

app.on('window-all-closed', () => {
    if (server) server.close();
    app.quit();
});