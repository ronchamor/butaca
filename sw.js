// Butaca — Service Worker de streaming
// Intercepta /stream/<id> y lo convierte en una petición autenticada a la
// API de Google Drive, respetando los rangos de bytes para poder adelantar
// y retroceder sin descargar el archivo completo.

let token = null;
let tokenExp = 0;
let waiters = [];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'token' && d.token) {
    token = d.token;
    tokenExp = d.exp || 0;
    waiters.splice(0).forEach((r) => r(token));
  }
});

async function askToken(force) {
  if (!force && token && tokenExp > Date.now() + 30000) return token;
  const p = new Promise((resolve) => {
    waiters.push(resolve);
    setTimeout(() => resolve(null), 120000);
  });
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  clients.forEach((c) => c.postMessage({ type: 'need-token' }));
  return p;
}

// Funciona tanto en localhost (/stream/…) como en GitHub Pages (/butaca/stream/…)
const STREAM_PREFIX = new URL('stream/', self.registration.scope).pathname;

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith(STREAM_PREFIX)) {
    e.respondWith(stream(e.request, url));
  }
});

async function stream(req, url) {
  const id = decodeURIComponent(url.pathname.slice(STREAM_PREFIX.length));
  const size = Number(url.searchParams.get('size')) || 0;
  const mime = url.searchParams.get('mime') || 'video/mp4';
  const rangeHdr = req.headers.get('range');

  let start = 0;
  let end = size ? size - 1 : null;
  if (rangeHdr) {
    const m = /bytes=(\d*)-(\d*)/.exec(rangeHdr);
    if (m) {
      if (m[1]) start = Number(m[1]);
      if (m[2]) end = Number(m[2]);
    }
  }
  if (size && (end === null || end >= size)) end = size - 1;
  if (size && start >= size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }

  const driveUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`;
  let resp = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = await askToken(attempt > 0);
    if (!t) return new Response('Sesión de Google vencida', { status: 401 });
    const headers = { Authorization: 'Bearer ' + t };
    if (rangeHdr) headers.Range = `bytes=${start}-${end ?? ''}`;
    try {
      resp = await fetch(driveUrl, { headers, signal: req.signal });
    } catch (err) {
      return new Response('Error de red: ' + err.message, { status: 502 });
    }
    if (resp.status !== 401) break;
  }

  if (!resp.ok) {
    return new Response(await resp.text(), { status: resp.status });
  }

  // Las respuestas CORS de Google no siempre exponen Content-Range, así que
  // reconstruimos las cabeceras con el tamaño que ya conocemos.
  const headers = new Headers({
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (resp.status === 206) {
    if (size) {
      headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
      headers.set('Content-Length', String(end - start + 1));
    }
    return new Response(resp.body, { status: 206, headers });
  }
  if (size) headers.set('Content-Length', String(size));
  return new Response(resp.body, { status: 200, headers });
}
