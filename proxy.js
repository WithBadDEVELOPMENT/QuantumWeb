const express = require('express');
const dns = require('dns').promises;
const net = require('net');
const { Readable } = require('stream');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CLEAN = 'ins.adsbygoogle,.adsbygoogle,[id^="google_ads"],[id^="div-gpt-ad"],[class*="ad-banner"],[class*="adbox"],[class*="cookie-banner"],[id*="cookie-banner"],[class*="cookie-consent"],[id*="cookie-consent"],iframe[src*="doubleclick"],iframe[src*="googlesyndication"]{display:none!important}';
const ADS = 'ins.adsbygoogle,.adsbygoogle,[id^="google_ads"],[id^="div-gpt-ad"],[class*="ad-banner"],[class*="adbox"],iframe[src*="doubleclick"],iframe[src*="googlesyndication"],[class*="sponsored-ad"],[id*="sponsored-ad"],[aria-label="Advertisement"]{display:none!important}';
const NIGHT = 'html{background:#fff;filter:invert(1) hue-rotate(180deg)!important}img,video,picture,canvas,iframe{filter:invert(1) hue-rotate(180deg)!important}';
const STRIP = new Set(['x-frame-options', 'content-security-policy', 'content-security-policy-report-only', 'content-encoding', 'content-length', 'transfer-encoding', 'set-cookie', 'connection', 'keep-alive', 'strict-transport-security', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy', 'report-to', 'nel', 'location']);
const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-downloads allow-modals';

function isPrivate(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
    }
    const l = ip.toLowerCase();
    if (l === '::1' || l === '::') return true;
    if (l.startsWith('::ffff:')) { const m = l.slice(7); return net.isIPv4(m) ? isPrivate(m) : true }
    return /^(fc|fd|fe8|fe9|fea|feb)/.test(l);
}

async function check(raw) {
    let u;
    try { u = new URL(raw) } catch { return null }
    if (!/^https?:$/.test(u.protocol)) return null;
    if (process.env.QUANTUM_ALLOW_PRIVATE === '1') return u;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some(a => isPrivate(a.address))) return null;
    return u;
}

const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function errorPage(title, msg) {
    return `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0d12;color:#f8fafc;font:15px system-ui,sans-serif;text-align:center;padding:24px"><div><h1 style="font-size:20px;margin:0 0 8px">${escHtml(title)}</h1><p style="color:#94a3b8;margin:0">${escHtml(msg)}</p></div></body>`;
}

function proxied(target, q) {
    return '/proxy?url=' + encodeURIComponent(target) + (q.ab ? '&ab=1' : '') + (q.cl ? '&cl=1' : '') + (q.nt ? '&nt=1' : '');
}

function clientScript(real) {
    const body = `(function(){
var REAL=${JSON.stringify(real).replace(/</g, '\\u003c')};
function send(m){try{parent.postMessage(Object.assign({q:'qx'},m),'*')}catch(e){}}
function abs(h){try{return new URL(h,document.baseURI).href}catch(e){return ''}}
function mem(){var d={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}
['localStorage','sessionStorage'].forEach(function(n){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(e){}});
try{Object.defineProperty(document,'cookie',{get:function(){return ''},set:function(){},configurable:true})}catch(e){}
['pushState','replaceState'].forEach(function(n){var o=history[n];history[n]=function(){try{return o.apply(history,arguments)}catch(e){}}});
window.open=function(u){var x=abs(u||'');if(/^https?:/i.test(x))send({t:'tab',url:x});return null};
document.addEventListener('click',function(e){
if(e.button!==0)return;
var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;
var raw=a.getAttribute('href');
if(/^(javascript:|mailto:|tel:|blob:|data:)/i.test(raw))return;
if(raw.charAt(0)==='#'){e.preventDefault();var id=raw.slice(1),el=id&&(document.getElementById(id)||document.getElementsByName(id)[0]);if(el)el.scrollIntoView();return}
var u=abs(raw);if(!/^https?:/i.test(u))return;
e.preventDefault();e.stopImmediatePropagation();
send({t:(e.ctrlKey||e.metaKey||a.target==='_blank')?'tab':'go',url:u})
},true);
document.addEventListener('auxclick',function(e){
if(e.button!==1)return;
var a=e.target.closest&&e.target.closest('a[href]');if(!a)return;
e.preventDefault();
var u=abs(a.getAttribute('href'));if(/^https?:/i.test(u))send({t:'tab',url:u})
},true);
document.addEventListener('submit',function(e){
var f=e.target;if(!f||f.tagName!=='FORM')return;
e.preventDefault();e.stopImmediatePropagation();
if((f.getAttribute('method')||'get').toLowerCase()!=='get'){send({t:'note',text:'Forms that send data (POST) are not supported here'});return}
var u=new URL(abs(f.getAttribute('action')||'')||REAL);
u.search='';
new FormData(f).forEach(function(v,k){if(typeof v==='string')u.searchParams.append(k,v)});
send({t:'go',url:u.href})
},true);
var last=null;
function meta(){if(document.title===last)return;last=document.title;send({t:'meta',title:last,url:REAL})}
addEventListener('load',meta);setTimeout(meta,300);
var tm=0;
try{new MutationObserver(function(){clearTimeout(tm);tm=setTimeout(meta,400)}).observe(document.head||document.documentElement,{subtree:true,childList:true,characterData:true})}catch(e){}
})();`;
    return body;
}

function decode(buf, type) {
    const head = buf.subarray(0, 2048).toString('latin1');
    const cs = ((type.match(/charset=([^;\s]+)/i) || [])[1] || (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1] || 'utf-8').replace(/["']/g, '');
    try { return new TextDecoder(cs).decode(buf) } catch { return buf.toString('utf8') }
}

const router = express.Router();

router.get('/proxy', async (req, res) => {
    const u = await check(String(req.query.url || ''));
    if (!u) return res.status(400).set('content-security-policy', SANDBOX).type('html').send(errorPage('Blocked address', 'That address cannot be opened through Quantum.'));

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    res.on('close', () => ctl.abort());

    let up;
    try {
        up = await fetch(u, {
            redirect: 'manual',
            signal: ctl.signal,
            headers: { 'user-agent': UA, accept: req.headers.accept || '*/*', 'accept-language': req.headers['accept-language'] || 'en-US,en;q=0.9' }
        });
    } catch (e) {
        clearTimeout(timer);
        return res.status(502).set('content-security-policy', SANDBOX).type('html').send(errorPage('Could not load this page', (e.cause && e.cause.code) || e.name === 'AbortError' ? 'The site took too long to respond or could not be reached.' : e.message));
    }
    clearTimeout(timer);

    const loc = up.headers.get('location');
    if (up.status >= 300 && up.status < 400 && loc) {
        let next;
        try { next = new URL(loc, u).href } catch { return res.status(502).type('html').send(errorPage('Bad redirect', 'The site sent an invalid redirect.')) }
        return res.redirect(302, proxied(next, req.query));
    }

    for (const [k, v] of up.headers) if (!STRIP.has(k.toLowerCase())) res.setHeader(k, v);
    res.setHeader('content-security-policy', SANDBOX);
    res.setHeader('referrer-policy', 'no-referrer');
    res.status(up.status);

    const type = up.headers.get('content-type') || '';
    if (/text\/html|application\/xhtml/i.test(type)) {
        const buf = Buffer.from(await up.arrayBuffer());
        let html = decode(buf, type).replace(/<meta[^>]+http-equiv=["']?content-security-policy["']?[^>]*>/gi, '');
        const css = (req.query.ab ? ADS : '') + (req.query.cl ? CLEAN : '') + (req.query.nt ? NIGHT : '');
        const inject = `<base href="${escHtml(u.href)}">` + (css ? `<style>${css}</style>` : '') + `<script>${clientScript(u.href)}</script>`;
        html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + inject) : inject + html;
        res.setHeader('content-type', 'text/html; charset=utf-8');
        return res.send(html);
    }

    if (!up.body) return res.end();
    Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
});

module.exports = router;