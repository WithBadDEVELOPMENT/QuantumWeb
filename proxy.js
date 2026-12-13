const express = require('express');
const router = express.Router();

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

router.get('/proxy', async (req, res) => {
    const target = String(req.query.url || '').trim();
    if (!/^https?:\/\//i.test(target)) {
        return res.status(400).send('Invalid or missing URL');
    }

    try {
        const upstream = await fetch(target, {
            headers: {
                'User-Agent': UA,
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            },
            redirect: 'follow'
        });

        const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
        res.status(upstream.status);
        res.setHeader('Content-Type', contentType);
        res.removeHeader('X-Frame-Options');

        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.send(buffer);
    } catch (err) {
        res.status(502).send(`Proxy error: ${err.message}`);
    }
});

module.exports = router;
