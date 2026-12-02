// Erzeugt dist/worker.js: eine einzelne Datei mit eingebetteter Oberfläche (für das Cloudflare-Dashboard)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png' };
const assets = {};
for (const f of readdirSync('public')) {
  const ext = f.split('.').pop();
  const buf = readFileSync('public/' + f);
  assets['/' + f] = { type: types[ext], b64: ext === 'png', body: ext === 'png' ? buf.toString('base64') : buf.toString('utf8') };
}
let src = readFileSync('src/index.js', 'utf8');
const marker = 'return env.ASSETS.fetch(request);';
if (!src.includes(marker)) throw new Error('marker missing');
src = src.replace(marker, 'return env.ASSETS ? env.ASSETS.fetch(request) : serveEmbedded(url);');
src += `
/* ---------- Eingebettete Oberfläche ---------- */
const EMBEDDED = ${JSON.stringify(assets)};
function serveEmbedded(url) {
  const a = EMBEDDED[url.pathname] || EMBEDDED['/index.html'];
  const body = a.b64 ? Uint8Array.from(atob(a.body), (c) => c.charCodeAt(0)) : a.body;
  return new Response(body, { headers: { 'content-type': a.type, 'cache-control': a.type.startsWith('text/html') ? 'no-cache' : 'public, max-age=3600' } });
}
`;
writeFileSync('dist/worker.js', src);
console.log('dist/worker.js', src.length, 'bytes');
