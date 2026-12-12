const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.disable('x-powered-by');

app.use(require('./proxy'));
require('./api')(app);

const FILES = new Set(fs.readdirSync(__dirname).filter(f => /\.(png|ico|svg|webp)$/i.test(f)).concat('supabase-config.js'));

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/:file', (req, res, next) => FILES.has(req.params.file) ? res.sendFile(path.join(__dirname, req.params.file)) : next());

const HOST = process.env.HOST || '127.0.0.1';

function start(port) {
    const server = app.listen(port, HOST, () => console.log(`Quantum is running at http://${HOST}:${port}`));
    server.on('error', e => {
        if (e.code === 'EADDRINUSE' && !process.env.PORT) return start(port + 1);
        console.error(e.message);
        process.exit(1);
    });
}

start(Number(process.env.PORT) || 47321);