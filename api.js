const cheerio = require('cheerio');

const enc = encodeURIComponent;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
let quoteCache = { day: '', data: null };

async function fetchText(url, extraHeaders = {}, init = {}) {
    const res = await fetch(url, {
        ...init,
        headers: {
            'User-Agent': UA,
            'Accept': 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
            ...extraHeaders
        }
    });
    if (!res.ok) {
        throw new Error(`${new URL(url).hostname} returned ${res.status}`);
    }
    return res.text();
}

function localize(query, near) {
    return near ? query.replace(/\bnear me\b/i, `near ${near}`) : query;
}

function unwrapBing(href) {
    try {
        const u = new URL(href);
        if (u.hostname.endsWith('bing.com') && u.pathname.startsWith('/ck/')) {
            const token = u.searchParams.get('u');
            if (token && token.startsWith('a1')) {
                return Buffer.from(token.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
            }
        }
    } catch { }
    return href;
}

async function bing(query, safe) {
    const html = await fetchText(
        `https://www.bing.com/search?q=${enc(query)}&setlang=en-US&cc=US&count=20&adlt=${safe ? 'strict' : 'off'}`
    );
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

async function brave(query, safe) {
    const html = await fetchText(
        `https://search.brave.com/search?q=${enc(query)}&source=web`,
        { Cookie: `safesearch=${safe ? 'strict' : 'off'}` }
    );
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

async function ddg(query, safe) {
    const html = await fetchText(
        'https://html.duckduckgo.com/html/',
        { 'Content-Type': 'application/x-www-form-urlencoded' },
        {
            method: 'POST',
            body: new URLSearchParams({ q: query, kp: safe ? '1' : '-2' }).toString()
        }
    );
    const $ = cheerio.load(html);
    const out = [];
    $('.result').each((_, el) => {
        const a = $(el).find('.result__a').first();
        let url = a.attr('href') || '';
        const match = url.match(/uddg=([^&]+)/);
        if (match) url = decodeURIComponent(match[1]);
        if (url.startsWith('//')) url = 'https:' + url;
        if (!/^https?:\/\//.test(url)) return;
        out.push({
            title: a.text().trim(),
            snippet: $(el).find('.result__snippet').text().trim(),
            url
        });
    });
    return out;
}

async function bingImages(query, safe) {
    const html = await fetchText(
        `https://www.bing.com/images/async?q=${enc(query)}&first=1&count=40&mmasync=1&adlt=${safe ? 'strict' : 'off'}`
    );
    const $ = cheerio.load(html);
    const out = [];
    $('a.iusc').each((_, el) => {
        try {
            const meta = JSON.parse($(el).attr('m'));
            if (meta.murl) {
                out.push({
                    img: meta.murl,
                    thumb: meta.turl,
                    title: String(meta.t || query).replace(/<[^>]+>/g, '')
                });
            }
        } catch { }
    });
    return out;
}

module.exports = function registerApiRoutes(app) {
    app.get('/api/search', async (req, res) => {
        const q = localize(String(req.query.q || ''), String(req.query.near || ''));
        const safe = req.query.safe === '1';
        const errors = [];
        let reached = false;

        for (const engine of [bing, brave, ddg]) {
            try {
                const results = await engine(q, safe);
                reached = true;
                if (results.length) {
                    return res.json({ results, engine: engine.name });
                }
            } catch (err) {
                errors.push(err.message);
            }
        }

        if (reached) {
            return res.json({ results: [] });
        }
        res.status(502).json({ error: errors.join(' | ') || 'No search engine reachable' });
    });

    app.get('/api/images', async (req, res) => {
        try {
            const q = localize(String(req.query.q || ''), String(req.query.near || ''));
            const results = await bingImages(q, req.query.safe === '1');
            res.json({ results });
        } catch (err) {
            res.status(502).json({ results: [], error: err.message });
        }
    });

    app.get('/api/quote', async (req, res) => {
        const day = new Date().toISOString().slice(0, 10);
        if (quoteCache.day === day && quoteCache.data) {
            return res.json(quoteCache.data);
        }

        try {
            const response = await fetch('https://zenquotes.io/api/today', {
                headers: { 'User-Agent': UA }
            });
            if (!response.ok) {
                throw new Error(`zenquotes.io returned ${response.status}`);
            }
            const [item] = await response.json();
            quoteCache = { day, data: { q: item.q, a: item.a } };
            res.json(quoteCache.data);
        } catch (err) {
            res.status(502).json({ error: err.message });
        }
    });
};
