const express = require('express');
const fs = require('fs');
const path = require('path');
const { checkForUpdate } = require('./updater');

const app = express();
app.disable('x-powered-by');

app.use(require('./proxy'));
require('./api')(app);

const WEB_DIR = fs.existsSync(path.join(__dirname, 'www'))
    ? path.join(__dirname, 'www')
    : __dirname;

const STATIC_FILES = new Set(
    fs.readdirSync(WEB_DIR)
        .filter((f) => /\.(png|ico|svg|webp|css|js|html)$/i.test(f) && !['server.js', 'proxy.js', 'api.js', 'updater.js', 'build-sidecar.js'].includes(f))
        .concat(['supabase-config.js', 'updater.html'])
);

app.get('/api/update/check', async (req, res) => {
    try {
        const info = await checkForUpdate();
        res.json(info);
    } catch (err) {
        res.status(502).json({ error: err.message });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(WEB_DIR, 'index.html'));
});

app.get('/updater', (req, res) => {
    res.sendFile(path.join(WEB_DIR, 'updater.html'));
});

app.get('/:file', (req, res, next) => {
    if (STATIC_FILES.has(req.params.file)) {
        return res.sendFile(path.join(WEB_DIR, req.params.file));
    }
    next();
});

const HOST = process.env.HOST || '127.0.0.1';

function start(port) {
    const server = app.listen(port, HOST, () => {
        console.log(`QUANTUMweb is running at http://${HOST}:${port}`);
    });

    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE' && !process.env.PORT) {
            return start(port + 1);
        }
        console.error(err.message);
        process.exit(1);
    });
}

start(Number(process.env.PORT) || 47321);
