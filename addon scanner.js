function scanAddon(m) {
    const out = [];
    const blk = s => out.push({ level: 'block', msg: s });
    const wrn = s => out.push({ level: 'warn', msg: s });
    const CATS = ['Productivity', 'Search', 'Appearance', 'Page tools'];
    const KEYS = ['name', 'version', 'icon', 'category', 'description', 'pageCss', 'bangs', 'quickLinks', 'colors'];
    const BAD_HOST = /^(accounts\.google\.com|login\.live\.com|login\.microsoftonline\.com|appleid\.apple\.com|(www\.)?paypal\.com|checkout\.stripe\.com)$/i;
    const SHORT = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|ow\.ly|cutt\.ly|rb\.gy)$/i;
    const BAD_TXT = /<\s*\/?\s*(script|iframe|object|embed|link|meta|style|form|svg)|javascript:|vbscript:|data:text\/html|\bon[a-z]+\s*=|eval\s*\(|new\s+Function|document\.cookie|localStorage|sessionStorage|\.innerHTML|fromCharCode|atob\s*\(/i;
    const DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}$/i;
    const fin = () => ({ ok: !out.some(i => i.level === 'block'), clean: out.length === 0, issues: out });
    const str = (v, a, b, label) => { if (typeof v !== 'string' || v.trim().length < a || v.length > b) { blk(label + ' must be text between ' + a + ' and ' + b + ' characters.'); return false } return true };
    const url = (u, label) => {
        let x;
        try { x = new URL(String(u).replace('%s', 'x')) } catch { blk(label + ' is not a valid URL.'); return }
        if (x.protocol !== 'https:') blk(label + ' must use https.');
        if (x.username || x.password) blk(label + ' must not contain a username or password.');
        if (!x.hostname.includes('.') || /^[\d.]+$/.test(x.hostname) || x.hostname.includes(':')) blk(label + ' must use a normal domain name.');
        if (/xn--/i.test(x.hostname)) blk(label + ' uses an internationalised domain, which is not allowed.');
        if (SHORT.test(x.hostname)) blk(label + ' uses a link shortener.');
        if (String(u).length > 300) blk(label + ' is too long.')
    };
    if (!m || typeof m !== 'object' || Array.isArray(m)) { blk('Manifest must be a JSON object.'); return fin() }
    const raw = JSON.stringify(m);
    if (raw.length > 60000) { blk('Manifest is larger than 60 KB.'); return fin() }
    Object.keys(m).forEach(k => { if (!KEYS.includes(k)) blk('Unknown field: ' + k) });
    str(m.name, 2, 40, 'name');
    str(m.description, 10, 300, 'description');
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(m.version || '')) blk('version must look like 1.0.0.');
    if (typeof m.icon !== 'string' || !m.icon || m.icon.length > 8 || /[A-Za-z0-9<>"'&]/.test(m.icon)) blk('icon must be a single emoji.');
    if (!CATS.includes(m.category)) blk('category must be one of: ' + CATS.join(', ') + '.');
    if (BAD_TXT.test(raw)) blk('Contains code or markup that is not allowed (scripts, HTML tags, event handlers or storage access).');
    let caps = 0;
    if (m.pageCss !== undefined) {
        if (!Array.isArray(m.pageCss) || m.pageCss.length > 5) blk('pageCss must be a list of at most 5 entries.');
        else m.pageCss.forEach((p, i) => {
            const l = 'pageCss[' + i + ']'; caps++;
            if (!p || typeof p !== 'object' || !Array.isArray(p.hosts) || !p.hosts.length || p.hosts.length > 5 || typeof p.css !== 'string') { blk(l + ' needs hosts (1 to 5) and css.'); return }
            if (p.css.length > 20000) blk(l + ' css is larger than 20 KB.');
            p.hosts.forEach(h => {
                if (h === '*') { wrn(l + ' applies to every website.'); return }
                if (typeof h !== 'string' || !DOMAIN.test(h) || /xn--/i.test(h)) blk(l + ' has an invalid host: ' + String(h).slice(0, 40));
                else if (BAD_HOST.test(h)) blk(l + ' targets a sign-in or payment site (' + h + ').')
            });
            const c = p.css;
            if (/@import/i.test(c)) blk(l + ' uses @import.');
            (c.match(/url\s*\(\s*[^)]*\)?/gi) || []).forEach(u => { if (!/^url\(\s*['"]?data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+['"]?\s*\)$/i.test(u)) blk(l + ' loads an external or unsafe resource: ' + u.slice(0, 40)) });
            if (/image-set\s*\(|\bsrc\s*\(|expression\s*\(|behavior\s*:|-moz-binding|@namespace|@charset/i.test(c)) blk(l + ' uses a CSS feature that is not allowed.');
            if (/(input|textarea|select)[^{}]*\[\s*(value|name|type)\s*[\^$*~|]?=/i.test(c) || /\[\s*value\s*[\^$*~|]=/i.test(c)) blk(l + ' selects form fields by their value, which can be used to leak what people type.');
            if (p.hosts.includes('*') && /input|textarea|password|form|button/i.test(c)) blk(l + ' targets form fields on every website.');
            if (/position\s*:\s*fixed/i.test(c)) wrn(l + ' uses fixed positioning, which can cover parts of a page.');
            if (/(^|[^a-z-])(100vw|100vh)/i.test(c) && /z-index/i.test(c)) wrn(l + ' may cover the whole page.')
        })
    }
    if (m.bangs !== undefined) {
        caps++;
        if (!m.bangs || typeof m.bangs !== 'object' || Array.isArray(m.bangs) || Object.keys(m.bangs).length > 10) blk('bangs must be an object with at most 10 entries.');
        else Object.entries(m.bangs).forEach(([k, v]) => {
            if (!/^[a-z0-9]{1,8}$/.test(k)) blk('bang "' + k.slice(0, 12) + '" must be 1 to 8 lowercase letters or digits.');
            if (typeof v !== 'string' || v.split('%s').length !== 2) blk('bang "' + k.slice(0, 12) + '" must contain %s exactly once.');
            else url(v, 'bang "' + k.slice(0, 12) + '"')
        })
    }
    if (m.quickLinks !== undefined) {
        caps++;
        if (!Array.isArray(m.quickLinks) || m.quickLinks.length > 8) blk('quickLinks must be a list of at most 8 links.');
        else m.quickLinks.forEach((q, i) => {
            if (!q || typeof q !== 'object') { blk('quickLinks[' + i + '] is invalid.'); return }
            str(q.title, 1, 30, 'quickLinks[' + i + '].title'); url(q.url, 'quickLinks[' + i + ']')
        })
    }
    if (m.colors !== undefined) {
        caps++;
        if (!Array.isArray(m.colors) || m.colors.length > 8 || m.colors.some(c => !/^#[0-9a-f]{6}$/i.test(c))) blk('colors must be a list of at most 8 values like #ff5500.')
    }
    if (!caps) blk('The add-on does nothing. Add pageCss, bangs, quickLinks or colors.');
    return fin()
}
if (typeof document === 'undefined') globalThis.scanAddon = scanAddon;