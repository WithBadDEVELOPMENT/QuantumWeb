// Run: node server.js   (Node 18+, no dependencies)  ->  http://localhost:3000
// Put your index.html next to this file.
const http = require('http'), fs = require('fs'), path = require('path');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

async function webSearch(q, safe) {
    const r = await fetch('https://html.duckduckgo.com/html/', {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ q, kp: safe ? '1' : '-2' })
    });
    return r.text();
}

async function imageSearch(q, safe) {
    const kp = safe ? '1' : '-2';
    const page = await (await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`, { headers: { 'User-Agent': UA } })).text();
    const vqd = (page.match(/vqd=["']?([\d-]+)/) || [])[1];
    if (!vqd) return [];
    const r = await fetch(`https://duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(q)}&vqd=${vqd}&f=,,,,,&p=${kp}`,
        { headers: { 'User-Agent': UA, Referer: 'https://duckduckgo.com/' } });
    const data = await r.json();
    return (data.results || []).map(x => ({ img: x.image, thumb: x.thumbnail, title: x.title }));
}

http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    try {
        if (u.pathname === '/api/search') {
            const html = await webSearch(u.searchParams.get('q') || '', u.searchParams.get('safe') === '1');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(html);
        }
        if (u.pathname === '/api/images') {
            const results = await imageSearch(u.searchParams.get('q') || '', u.searchParams.get('safe') === '1');
            res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ results }));
        }
        const file = path.join(__dirname, u.pathname === '/' ? 'index.html' : u.pathname);
        if (!file.startsWith(__dirname) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html' : 'text/plain' });
        fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(502); res.end(String(e)); }
}).listen(3000, () => console.log('Quantum running on http://localhost:3000'));