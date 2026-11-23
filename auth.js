const express = require('express'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const router = express.Router();
router.use(express.json({ limit: '1mb' }));

const FILE = path.join(__dirname, 'users.json');
const SECRET = process.env.QUANTUM_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.QUANTUM_SECRET) console.warn('[auth] QUANTUM_SECRET not set: everyone is signed out on restart');

const load = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { return {} } };
const save = u => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(u)); fs.renameSync(FILE + '.tmp', FILE) };

const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
    ({ salt, h: crypto.scryptSync(pw, salt, 64).toString('hex') });
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y) };

const sign = p => { const b = Buffer.from(JSON.stringify(p)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url') };
function verify(t) {
    const [b, s] = String(t || '').split('.'); if (!b || !s) return null;
    if (!same(s, crypto.createHmac('sha256', SECRET).update(b).digest('base64url'))) return null;
    try { const p = JSON.parse(Buffer.from(b, 'base64url').toString()); return p.exp > Date.now() ? p : null } catch { return null }
}
const issue = email => sign({ e: email, exp: Date.now() + 30 * 864e5 });

const hits = new Map();
const limit = (req, res, next) => {
    const k = req.ip, now = Date.now(), a = (hits.get(k) || []).filter(t => now - t < 9e5);
    if (a.length >= 20) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    a.push(now); hits.set(k, a); next();
};

const need = (req, res, next) => {
    const p = verify((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!p) return res.status(401).json({ error: 'Please sign in again.' });
    req.email = p.e; next();
};

router.post('/signup', limit, (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase(), pw = String(req.body.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) return res.status(400).json({ error: 'Enter a valid email.' });
    if (pw.length < 8 || pw.length > 200) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    const u = load(); if (u[email]) return res.status(409).json({ error: 'That email already has an account.' });
    u[email] = { ...hash(pw), created: Date.now(), data: {} }; save(u);
    res.json({ token: issue(email), email });
});

router.post('/login', limit, (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase(), pw = String(req.body.password || '');
    const rec = load()[email];
    if (!rec || !same(rec.h, hash(pw, rec.salt).h)) return res.status(401).json({ error: 'Wrong email or password.' });
    res.json({ token: issue(email), email });
});

router.get('/me', need, (req, res) => res.json({ email: req.email }));
router.get('/sync', need, (req, res) => res.json({ data: (load()[req.email] || {}).data || {} }));
router.put('/sync', need, (req, res) => {
    const u = load(); if (!u[req.email]) return res.status(404).json({ error: 'Account not found.' });
    const { settings, bm, hist } = req.body || {};
    u[req.email].data = { settings, bm: Array.isArray(bm) ? bm.slice(0, 500) : [], hist: Array.isArray(hist) ? hist.slice(0, 1000) : [] };
    save(u); res.json({ ok: true });
});

module.exports = router;