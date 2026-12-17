/* ============================================================
   Butaca — tu propio reproductor tipo "Infuse" para Google Drive
   ============================================================ */
'use strict';

const C = window.CONFIG || {};
const APP = C.APP_NAME || 'Butaca';
const SCOPES = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata';
const FOLDER = 'application/vnd.google-apps.folder';
const VIDEO_EXT = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|wmv|flv|mpg|mpeg|3gp|ogv)$/i;
const SUB_EXT = /\.(srt|vtt)$/i;
const SYNC_NAME = 'butaca-sync.json';

// ---------- Utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
const img = (path, size) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);
const seasonOrder = (n) => (n === 0 ? 9999 : n);
const epLabel = (ep) => (ep.season === 0 ? `Especial ${ep.episode}` : `T${ep.season}:E${ep.episode}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGS = { es: ['spa', 'es'], en: ['eng', 'en'], ja: ['jpn', 'ja'], pt: ['por', 'pt'], fr: ['fre', 'fra', 'fr'] };
function langName(code) {
  const c = String(code || '').toLowerCase();
  const names = { spa: 'Español', es: 'Español', eng: 'Inglés', en: 'Inglés', jpn: 'Japonés', ja: 'Japonés', por: 'Portugués', pt: 'Portugués', fre: 'Francés', fra: 'Francés', fr: 'Francés', ita: 'Italiano', it: 'Italiano', ger: 'Alemán', deu: 'Alemán', de: 'Alemán' };
  return names[c] || names[c.split('-')[0]] || (c && c !== 'und' ? c.toUpperCase() : '');
}
const subLangMatch = (lang) => (LANGS[S.settings.subLang] || [S.settings.subLang]).some((l) => String(lang || '').toLowerCase().startsWith(l));

function fmtTime(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}
function hashHue(s) {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}
function groupBy(arr, fn) {
  const o = {};
  for (const x of arr) (o[fn(x)] ||= []).push(x);
  return o;
}
function timeAgo(t) {
  if (!t) return 'nunca';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'hace un momento';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

const store = {
  get(k, d) {
    try { const v = localStorage.getItem('butaca:' + k); return v ? JSON.parse(v) : d; } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem('butaca:' + k, JSON.stringify(v)); } catch (e) { console.warn('No se pudo guardar', k, e); }
  },
};

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  back10: '<svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"/><text x="12" y="16.3" font-size="6.5" text-anchor="middle" font-family="system-ui" font-weight="700">10</text></svg>',
  fwd10: '<svg viewBox="0 0 24 24"><path d="M12 5V1l5 5-5 5V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z"/><text x="12" y="16.3" font-size="6.5" text-anchor="middle" font-family="system-ui" font-weight="700">10</text></svg>',
  vol: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M6 6l8.5 6L6 18zM16 6h2v12h-2z"/></svg>',
  cc: '<svg viewBox="0 0 24 24"><path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1z"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M3 5h18v2H3zm0 6h18v2H3zm0 6h12v2H3z"/></svg>',
  pip: '<svg viewBox="0 0 24 24"><path d="M19 11h-8v6h8v-6zm4 8V5a2 2 0 0 0-2-2H3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2zm-2 0H3V5h18v14z"/></svg>',
  fs: '<svg viewBox="0 0 24 24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>',
  speed: '<svg viewBox="0 0 24 24"><path d="M20.4 8.6l-1.3 1.9a8 8 0 0 1-.2 7.5H5.1A8 8 0 0 1 15.5 6.9l1.9-1.3A10 10 0 0 0 3.4 19a2 2 0 0 0 1.7 1h13.8a2 2 0 0 0 1.7-1 10 10 0 0 0-.2-10.4zM10.6 15.4a2 2 0 0 0 2.8 0l5.7-8.5-8.5 5.7a2 2 0 0 0 0 2.8z"/></svg>',
  audio: '<svg viewBox="0 0 24 24"><path d="M12 3v10.6A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.7a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.7c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>',
};

// ---------- Estado ----------
const DEFAULT_SETTINGS = {
  libraries: [],          // [{id, name}]
  autoNext: true,
  countdown: 10,          // segundos de cuenta regresiva
  creditsSec: 35,         // segundos finales que cuentan como créditos
  introDefault: 0,        // "saltar los primeros N s" si la serie no tiene intro marcada
  subAuto: false,
  audioLang: '',          // '' = la pista predeterminada del archivo
  subLang: 'es',
  subSize: 100,
  volume: 1,
  muted: false,
  updatedAt: 0,
};

const S = {
  token: store.get('token', null),        // {access_token, exp}
  user: store.get('user', null),
  settings: { ...DEFAULT_SETTINGS, ...store.get('settings', {}) },
  progress: store.get('progress', {}),    // fileId -> {pos, dur, watched, updatedAt}
  showPrefs: store.get('showPrefs', {}),  // showKey -> {introStart, introEnd, creditsFromEnd, updatedAt}
  lib: store.get('lib', { shows: {}, movies: {}, scannedAt: 0 }),
  meta: store.get('meta', {}),            // key -> datos de TMDB
  syncFileId: store.get('syncFileId', null),
  lastSync: 0,
  lastPull: 0,
  scanning: false,
};
let INDEX = {};
let STATUS = '';
const SEASON_SEL = {};

function buildIndex() {
  INDEX = {};
  for (const s of Object.values(S.lib.shows)) s.episodes.forEach((ep, idx) => (INDEX[ep.id] = { type: 'ep', show: s, ep, idx }));
  for (const m of Object.values(S.lib.movies)) INDEX[m.id] = { type: 'movie', movie: m, ep: m };
}

function saveSettings(sync = true) {
  if (sync) S.settings.updatedAt = Date.now();
  store.set('settings', S.settings);
  if (sync) scheduleSync(3000);
}

// ---------- Interfaz común ----------
function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function showBanner(text, btn, fn) {
  const b = $('#banner');
  b.innerHTML = `<span>${esc(text)}</span><button class="btn primary sm">${esc(btn)}</button>`;
  b.hidden = false;
  $('button', b).onclick = fn;
}
function hideBanner() { $('#banner').hidden = true; }
function setStatus(t) {
  STATUS = t || '';
  const el = $('#status');
  if (el) { el.textContent = STATUS; el.hidden = !STATUS; }
}
function modal(html, cls = '') {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${cls}">${html}</div>`;
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) wrap.remove(); });
  document.body.appendChild(wrap);
  return wrap;
}

// ---------- Google: sesión ----------
let tokenClient = null;
let tokenWaiters = [];
let refreshing = false;

function tokenValid() { return !!(S.token && S.token.exp > Date.now() + 60000); }

function loadGIS() {
  return new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = res;
    s.onerror = () => rej(new Error('No se pudo cargar el inicio de sesión de Google. ¿Hay internet?'));
    document.head.appendChild(s);
  }).then(() => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: C.GOOGLE_CLIENT_ID,
      scope: SCOPES,
      callback: (resp) => {
        refreshing = false;
        if (resp.error) { tokenWaiters.splice(0).forEach((w) => w.rej(new Error(resp.error))); return; }
        S.token = { access_token: resp.access_token, exp: Date.now() + (Number(resp.expires_in) - 30) * 1000 };
        store.set('token', S.token);
        store.set('signedIn', true);
        sendTokenToSW();
        hideBanner();
        tokenWaiters.splice(0).forEach((w) => w.res(S.token.access_token));
      },
      error_callback: (err) => {
        refreshing = false;
        tokenWaiters.splice(0).forEach((w) => w.rej(new Error(err?.type || 'popup_closed')));
      },
    });
  });
}

const isStandalone = () => window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
const IS_TOUCH = window.matchMedia?.('(pointer: coarse)').matches;
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

// En la app de la pantalla de inicio del iPhone las ventanitas emergentes no funcionan bien,
// así que ahí iniciamos sesión yendo a la página de Google y volviendo.
function redirectLogin(prompt) {
  store.set('returnHash', location.hash && !/access_token=/.test(location.hash) ? location.hash : '#/');
  const params = { client_id: C.GOOGLE_CLIENT_ID, redirect_uri: appUrl(), response_type: 'token', scope: SCOPES, include_granted_scopes: 'true' };
  if (prompt) params.prompt = prompt;
  if (S.user?.emailAddress) params.login_hint = S.user.emailAddress;
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(params);
}
function consumeRedirectToken() {
  const h = location.hash;
  if (!/(access_token|error)=/.test(h)) return;
  const p = new URLSearchParams(h.slice(1));
  if (p.get('access_token')) {
    S.token = { access_token: p.get('access_token'), exp: Date.now() + (Number(p.get('expires_in') || 3600) - 30) * 1000 };
    store.set('token', S.token);
    store.set('signedIn', true);
  } else {
    setTimeout(() => toast('No se pudo iniciar sesión: ' + p.get('error')), 500);
  }
  history.replaceState(null, '', location.pathname + (store.get('returnHash') || '#/'));
}

function requestToken(prompt = '') {
  if (isStandalone()) {
    if (P) saveProgress(true);
    redirectLogin(prompt);
    return new Promise(() => {});
  }
  return new Promise((res, rej) => {
    tokenWaiters.push({ res, rej });
    refreshing = true;
    const opts = { prompt };
    if (S.user?.emailAddress) opts.login_hint = S.user.emailAddress;
    tokenClient.requestAccessToken(opts);
  });
}

async function getToken() {
  if (tokenValid()) return S.token.access_token;
  showBanner('Tu sesión de Google venció.', 'Renovar sesión', () => requestToken('').catch(() => {}));
  return new Promise((res, rej) => tokenWaiters.push({ res, rej }));
}

// Renueva el token aprovechando un clic del usuario (así el navegador no bloquea la ventanita).
document.addEventListener('pointerdown', () => {
  if (isStandalone() && P) return; // no interrumpir un episodio para renovar
  if (tokenClient && !refreshing && store.get('signedIn') && S.token && S.token.exp < Date.now() + 10 * 60000) {
    requestToken('').catch(() => {});
  }
}, true);

// ---------- Service Worker ----------
async function setupSW() {
  if (!('serviceWorker' in navigator)) throw new Error('Este navegador no soporta Service Workers. Usá Chrome.');
  await navigator.serviceWorker.register('sw.js');
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((r) => {
      navigator.serviceWorker.addEventListener('controllerchange', r, { once: true });
      setTimeout(r, 3000);
    });
  }
  navigator.serviceWorker.addEventListener('message', async (e) => {
    if (e.data?.type === 'need-token') {
      try { await getToken(); sendTokenToSW(); } catch { /* el usuario no renovó */ }
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange', sendTokenToSW);
  sendTokenToSW();
}
function sendTokenToSW() {
  const c = navigator.serviceWorker?.controller;
  if (c && S.token) c.postMessage({ type: 'token', token: S.token.access_token, exp: S.token.exp });
}

// ---------- Google Drive API ----------
async function drive(path, params = {}, opts = {}) {
  const base = opts.upload ? 'https://www.googleapis.com/upload/drive/v3/' : 'https://www.googleapis.com/drive/v3/';
  const url = new URL(base + path);
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && url.searchParams.set(k, v));
  for (let i = 0; i < 2; i++) {
    const t = await getToken();
    const r = await fetch(url, {
      method: opts.method || 'GET',
      body: opts.body,
      headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) },
    });
    if (r.status === 401 && i === 0) { S.token = null; store.set('token', null); continue; }
    if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return opts.raw ? r : r.json();
  }
}

const FILE_FIELDS = 'id,name,mimeType,size,createdTime,thumbnailLink,videoMediaMetadata(durationMillis)';
async function listFiles(q, extra = {}, fields = FILE_FIELDS) {
  const out = [];
  let pageToken;
  do {
    const r = await drive('files', {
      q, fields: `nextPageToken,files(${fields})`, pageSize: 1000, pageToken,
      supportsAllDrives: true, includeItemsFromAllDrives: true, ...extra,
    });
    out.push(...(r.files || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

async function walk(folderId, path, acc, onProgress) {
  const items = await listFiles(`'${folderId}' in parents and trashed=false`, { corpora: 'allDrives' });
  const folders = [];
  for (const f of items) {
    if (f.mimeType === FOLDER) folders.push(f);
    else if (VIDEO_EXT.test(f.name) || f.mimeType.startsWith('video/')) acc.videos.push({ ...f, path, folderId });
    else if (SUB_EXT.test(f.name)) acc.subs.push({ ...f, path, folderId });
  }
  onProgress?.(acc.videos.length);
  for (let i = 0; i < folders.length; i += 4) {
    await Promise.all(folders.slice(i, i + 4).map((sub) => walk(sub.id, [...path, sub.name], acc, onProgress)));
  }
}

// ---------- Reconocer series, temporadas y episodios ----------
const SEASON_DIR = /^(?:season|temporada|temp|series|serie|s)[\s._-]*(\d{1,2})\b|^(\d{1,2})(?:st|nd|rd|th|a|ª)?[\s._-]*(?:season|temporada)\b|^(?:specials?|especiales?)$/i;
function seasonFromDir(name) {
  const m = SEASON_DIR.exec(String(name).trim());
  if (!m) return null;
  if (m[1] || m[2]) return Number(m[1] || m[2]);
  return 0; // especiales
}

function parseEp(name) {
  const base = name.replace(/\.[^.]+$/, '');
  // idx/len apuntan al código (S01E02) sin el separador que lo precede
  const pos = (m, core) => { const off = m[0].search(core); return { idx: m.index + off, len: m[0].length - off }; };
  let m = /(?:^|[^a-z0-9])s(\d{1,2})[\s._-]*e[p]?(\d{1,3})(?![0-9])/i.exec(base);
  if (m) return { season: Number(m[1]), episode: Number(m[2]), ...pos(m, /s/i) };
  m = /(?:^|[^0-9])(\d{1,2})x(\d{2,3})(?![0-9])/i.exec(base);
  if (m) return { season: Number(m[1]), episode: Number(m[2]), ...pos(m, /\d/) };
  m = /(?:^|[^a-z0-9])(?:ep(?:isod(?:e|io))?|cap(?:itulo|ítulo)?|e)[\s._-]*(\d{1,3})(?![0-9])/i.exec(base);
  if (m) return { season: null, episode: Number(m[1]), ...pos(m, /[a-z]/i) };
  m = /^(\d{1,3})(?=[\s._-])/.exec(base);
  if (m) return { season: null, episode: Number(m[1]), idx: 0, len: m[0].length, weak: true };
  return null;
}

const JUNK = /\b(2160p|1080p|720p|576p|480p|4k|uhd|hdr|x264|x265|h\.?264|h\.?265|hevc|avc|web[- .]?dl|webrip|web|bluray|blu-ray|brrip|bdrip|dvdrip|hdtv|hdrip|aac\d?(\.\d)?|ac3|eac3|dts|ddp?5\.1|5\.1|10bit|proper|repack|latino|castellano|español|espanol|spanish|english|dual|multi|subs?|subtitulado|nf|amzn|hmax|dsnp)\b.*$/i;
function cleanTitle(s, isFile = true, fallback = true) {
  let t = String(s);
  if (isFile) t = t.replace(/\.[a-z0-9]{2,4}$/i, '');
  t = t.replace(/[._]+/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ');
  let year = null;
  const ym = /\(?\b(19[2-9]\d|20[0-4]\d)\b\)?/.exec(t);
  if (ym && ym.index > 0) { year = Number(ym[1]); t = t.slice(0, ym.index); }
  t = t.replace(JUNK, '').replace(/\([^)]*\)/g, ' ').replace(/[\s\-–:]+$/, '').replace(/^[\s\-–]+/, '').replace(/\s{2,}/g, ' ').trim();
  return { title: t || (fallback ? String(s) : ''), year };
}

function langFromName(subName, videoBase) {
  let rest = subName.replace(SUB_EXT, '').toLowerCase();
  if (rest.startsWith(videoBase)) rest = rest.slice(videoBase.length);
  const m = /(?:^|[.\s_-])(es|spa|esp|español|espanol|spanish|lat|latino|en|eng|english|pt|por|fr|fre|de|ger|it|ita)(?:[.\s_-]|$)/i.exec(rest);
  if (!m) return '';
  const code = m[1].toLowerCase();
  if (/^(es|spa|esp|español|espanol|spanish|lat|latino)$/.test(code)) return 'es';
  if (/^(en|eng|english)$/.test(code)) return 'en';
  return code.slice(0, 2);
}

function matchSubs(v, subs, videosInFolder) {
  const base = v.name.replace(/\.[^.]+$/, '').toLowerCase();
  const ep = parseEp(v.name);
  const near = subs.filter((s) => s.folderId === v.folderId ||
    (s.path.length === v.path.length + 1 && /sub|subt/i.test(s.path[s.path.length - 1]) && s.path.slice(0, -1).join('/') === v.path.join('/')));
  let m = near.filter((s) => s.name.toLowerCase().startsWith(base));
  if (!m.length && ep && ep.season != null) {
    m = near.filter((s) => { const e = parseEp(s.name); return e && e.season === ep.season && e.episode === ep.episode; });
  }
  if (!m.length && videosInFolder === 1) m = near;
  return m.map((s) => ({ id: s.id, name: s.name, lang: langFromName(s.name, base) }));
}

function buildFromScan(lib, acc, shows, movies) {
  const byFolder = groupBy(acc.videos, (v) => v.folderId);
  for (const list of Object.values(byFolder)) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  for (const v of acc.videos) {
    const siblings = byFolder[v.folderId];
    const ep = parseEp(v.name);
    const dirSeason = [...v.path].reverse().map(seasonFromDir).find((x) => x != null);
    const isEpisode = (ep && (!ep.weak || siblings.length > 1 || dirSeason != null)) || dirSeason != null;
    const base = {
      id: v.id, name: v.name, size: Number(v.size) || 0, mime: v.mimeType,
      dur: v.videoMediaMetadata?.durationMillis ? Number(v.videoMediaMetadata.durationMillis) / 1000 : 0,
      thumb: v.thumbnailLink || null, createdTime: v.createdTime,
      subs: matchSubs(v, acc.subs, siblings.length),
    };

    if (isEpisode) {
      const nonSeason = v.path.filter((p) => seasonFromDir(p) == null);
      let showName = nonSeason.length ? nonSeason[nonSeason.length - 1] : null;
      if (!showName) {
        const prefix = ep && ep.idx > 0 ? cleanTitle(v.name.slice(0, ep.idx), false).title : '';
        showName = prefix.length > 1 ? prefix : lib.name;
      }
      const { title, year } = cleanTitle(showName, false);
      const key = 'tv-' + slug(title);
      const show = (shows[key] ||= { key, title, year, episodes: [], libId: lib.id, addedAt: v.createdTime });
      const season = ep?.season ?? dirSeason ?? 1;
      const episode = ep?.episode ?? siblings.indexOf(v) + 1;
      let epTitle = null;
      if (ep) {
        const after = v.name.replace(/\.[^.]+$/, '').slice(ep.idx + ep.len);
        const t = cleanTitle(after, false, false).title.replace(/^[\s\-–._]+/, '');
        if (t.length > 1 && !/^\d+$/.test(t)) epTitle = t;
      }
      show.episodes.push({ ...base, season, episode, title: epTitle });
      if (v.createdTime > show.addedAt) show.addedAt = v.createdTime;
    } else {
      let { title, year } = cleanTitle(v.name);
      const parent = v.path[v.path.length - 1];
      // "Coco (2017)/movie.mp4": si la carpeta tiene año o el archivo tiene un nombre genérico, usamos la carpeta
      if (parent && siblings.length === 1) {
        const p = cleanTitle(parent, false);
        const generic = title.length < 3 || /^(movie|pelicula|película|video|file|archivo|untitled)\b/i.test(title);
        if (p.title.length > 1 && (p.year || generic)) { title = p.title; year = p.year || year; }
      }
      const key = 'mv-' + slug(title) + (year ? '-' + year : '');
      if (!movies[key]) movies[key] = { ...base, key, title, year, addedAt: v.createdTime };
    }
  }
}

function sortEpisodes(show) {
  show.episodes.sort((a, b) => seasonOrder(a.season) - seasonOrder(b.season) || a.episode - b.episode || a.name.localeCompare(b.name));
}

async function scanLibraries() {
  if (S.scanning) return;
  if (!S.settings.libraries.length) return;
  S.scanning = true;
  const shows = {}, movies = {};
  try {
    for (const lib of S.settings.libraries) {
      const acc = { videos: [], subs: [] };
      setStatus(`Escaneando ${lib.name}…`);
      await walk(lib.id, [], acc, (n) => setStatus(`Escaneando ${lib.name}… ${n} videos`));
      buildFromScan(lib, acc, shows, movies);
    }
    Object.values(shows).forEach(sortEpisodes);
    S.lib = { shows, movies, scannedAt: Date.now() };
    store.set('lib', S.lib);
    buildIndex();
    if (!P) route();
    await fetchAllMeta();
  } catch (e) {
    console.error(e);
    toast('Error al escanear: ' + e.message, 6000);
  } finally {
    S.scanning = false;
    setStatus('');
    if (!P) route();
  }
}

// ---------- TMDB (portadas y descripciones) ----------
async function tmdb(path, params = {}) {
  const key = (C.TMDB_API_KEY || '').trim();
  if (!key) return null;
  const url = new URL('https://api.themoviedb.org/3/' + path);
  url.searchParams.set('language', C.LANGUAGE || 'es-MX');
  Object.entries(params).forEach(([k, v]) => v != null && v !== '' && url.searchParams.set(k, v));
  const headers = { accept: 'application/json' };
  if (key.length > 40) headers.Authorization = 'Bearer ' + key;
  else url.searchParams.set('api_key', key);
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error('TMDB ' + r.status);
  return r.json();
}

async function fetchShowMeta(show, { force = false, query = null, tmdbId = null } = {}) {
  if (!force && S.meta[show.key]) return;
  let id = tmdbId;
  if (!id) {
    let r = await tmdb('search/tv', { query: query || show.title, first_air_date_year: query ? null : show.year });
    if (!r?.results?.length && show.year && !query) r = await tmdb('search/tv', { query: show.title });
    id = r?.results?.[0]?.id;
  }
  if (!id) { S.meta[show.key] = { none: true }; return; }
  const d = await tmdb(`tv/${id}`);
  let overview = d.overview;
  if (!overview) overview = (await tmdb(`tv/${id}`, { language: 'en-US' }))?.overview || '';
  const eps = {};
  for (const sn of [...new Set(show.episodes.map((e) => e.season))]) {
    try {
      const sd = await tmdb(`tv/${id}/season/${sn}`);
      for (const e of sd.episodes || []) {
        eps[`${sn}x${e.episode_number}`] = { title: e.name, overview: e.overview, still: e.still_path, runtime: e.runtime };
      }
    } catch { /* temporada no encontrada */ }
  }
  S.meta[show.key] = {
    tmdbId: id, title: d.name, overview, poster: d.poster_path, backdrop: d.backdrop_path,
    year: (d.first_air_date || '').slice(0, 4), genres: (d.genres || []).map((g) => g.name),
    rating: d.vote_average, eps,
  };
}

async function fetchMovieMeta(m, { force = false, query = null, tmdbId = null } = {}) {
  if (!force && S.meta[m.key]) return;
  let id = tmdbId;
  if (!id) {
    let r = await tmdb('search/movie', { query: query || m.title, year: query ? null : m.year });
    if (!r?.results?.length && m.year && !query) r = await tmdb('search/movie', { query: m.title });
    id = r?.results?.[0]?.id;
  }
  if (!id) { S.meta[m.key] = { none: true }; return; }
  const d = await tmdb(`movie/${id}`);
  let overview = d.overview;
  if (!overview) overview = (await tmdb(`movie/${id}`, { language: 'en-US' }))?.overview || '';
  S.meta[m.key] = {
    tmdbId: id, title: d.title, overview, poster: d.poster_path, backdrop: d.backdrop_path,
    year: (d.release_date || '').slice(0, 4), genres: (d.genres || []).map((g) => g.name),
    runtime: d.runtime, rating: d.vote_average,
  };
}

async function fetchAllMeta(force = false) {
  if (!C.TMDB_API_KEY) return;
  const items = [...Object.values(S.lib.shows).map((s) => ['tv', s]), ...Object.values(S.lib.movies).map((m) => ['mv', m])];
  let i = 0;
  for (const [type, it] of items) {
    i++;
    if (!force && S.meta[it.key]) continue;
    setStatus(`Buscando portadas… ${i}/${items.length}`);
    try {
      if (type === 'tv') await fetchShowMeta(it, { force }); else await fetchMovieMeta(it, { force });
      store.set('meta', S.meta);
    } catch (e) {
      console.warn('TMDB', it.title, e);
      if (/401/.test(e.message)) { toast('La clave de TMDB no es válida. Revisá config.js', 6000); break; }
    }
  }
  setStatus('');
}

function showView(show) {
  const m = S.meta[show.key] || {};
  return {
    title: m.title || show.title, poster: img(m.poster, 'w342'), backdrop: img(m.backdrop, 'w1280'),
    overview: m.overview || '', year: m.year || show.year || '', genres: m.genres || [],
  };
}
function movieView(mv) {
  const m = S.meta[mv.key] || {};
  return {
    title: m.title || mv.title, poster: img(m.poster, 'w342'), backdrop: img(m.backdrop, 'w1280'),
    overview: m.overview || '', year: m.year || mv.year || '', genres: m.genres || [], runtime: m.runtime,
  };
}
function epInfo(show, ep) {
  const m = S.meta[show.key]?.eps?.[`${ep.season}x${ep.episode}`] || {};
  return {
    title: m.title || ep.title || `Episodio ${ep.episode}`,
    overview: m.overview || '', still: img(m.still, 'w300') || ep.thumb || null, runtime: m.runtime,
  };
}

// ---------- Progreso ----------
const prog = (id) => S.progress[id];
function pct(id) {
  const p = prog(id);
  if (!p) return 0;
  if (p.watched) return 100;
  return p.dur ? Math.min(100, (p.pos / p.dur) * 100) : 0;
}
function setProgress(id, data, syncDelay = 15000) {
  S.progress[id] = { ...(S.progress[id] || {}), ...data, updatedAt: Date.now() };
  store.set('progress', S.progress);
  scheduleSync(syncDelay);
}
function toggleWatched(id) {
  const w = !!prog(id)?.watched;
  const it = INDEX[id];
  setProgress(id, { watched: !w, pos: w ? 0 : (prog(id)?.dur || it?.ep?.dur || 0) }, 3000);
}

function nextUp(show) {
  const eps = show.episodes;
  let best = null;
  for (const e of eps) {
    const p = prog(e.id);
    if (p && !p.watched && p.pos > 5 && (!best || p.updatedAt > prog(best.id).updatedAt)) best = e;
  }
  if (best) return { ep: best, resume: true };
  let lastIdx = -1, lastT = 0;
  eps.forEach((e, i) => { const p = prog(e.id); if (p?.watched && p.updatedAt >= lastT) { lastT = p.updatedAt; lastIdx = i; } });
  if (lastIdx >= 0) {
    for (let i = lastIdx + 1; i < eps.length; i++) if (!prog(eps[i].id)?.watched) return { ep: eps[i] };
    for (let i = 0; i < eps.length; i++) if (!prog(eps[i].id)?.watched) return { ep: eps[i] };
    return { ep: eps[0], done: true };
  }
  return { ep: eps[0], fresh: true };
}

function continueList() {
  const seen = new Set(), out = [];
  Object.entries(S.progress)
    .filter(([id, p]) => INDEX[id] && !p.watched && p.pos > 5)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .forEach(([id]) => {
      const it = INDEX[id];
      if (it.type === 'ep') { if (seen.has(it.show.key)) return; seen.add(it.show.key); }
      out.push(it);
    });
  return out;
}
function upNextList(exclude) {
  const out = [];
  for (const s of Object.values(S.lib.shows)) {
    if (exclude.has(s.key)) continue;
    const n = nextUp(s);
    if (n.resume || n.fresh || n.done) continue;
    out.push({ it: INDEX[n.ep.id], last: Math.max(...s.episodes.map((e) => prog(e.id)?.updatedAt || 0)) });
  }
  return out.sort((a, b) => b.last - a.last).map((x) => x.it);
}

// ---------- Sincronización entre dispositivos (carpeta oculta de la app en tu Drive) ----------
let syncTimer = null;
function scheduleSync(delay = 15000) {
  if (!store.get('signedIn')) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => pushSync().catch((e) => console.warn('sync', e)), delay);
}
function syncPayload() {
  const { volume, muted, ...settings } = S.settings;
  return { v: 1, updatedAt: Date.now(), settings, progress: S.progress, showPrefs: S.showPrefs };
}
async function findSyncFile() {
  if (S.syncFileId) return S.syncFileId;
  const r = await drive('files', { spaces: 'appDataFolder', q: `name='${SYNC_NAME}' and trashed=false`, fields: 'files(id)' });
  S.syncFileId = r.files?.[0]?.id || null;
  store.set('syncFileId', S.syncFileId);
  return S.syncFileId;
}
function mergeRemote(remote) {
  let changed = false;
  for (const [id, p] of Object.entries(remote.progress || {})) {
    if (!S.progress[id] || (p.updatedAt || 0) > (S.progress[id].updatedAt || 0)) { S.progress[id] = p; changed = true; }
  }
  for (const [k, p] of Object.entries(remote.showPrefs || {})) {
    if (!S.showPrefs[k] || (p.updatedAt || 0) > (S.showPrefs[k].updatedAt || 0)) { S.showPrefs[k] = p; changed = true; }
  }
  let libsChanged = false;
  if (remote.settings && (remote.settings.updatedAt || 0) > (S.settings.updatedAt || 0)) {
    const before = S.settings.libraries.map((l) => l.id).join();
    S.settings = { ...S.settings, ...remote.settings, volume: S.settings.volume, muted: S.settings.muted };
    libsChanged = before !== S.settings.libraries.map((l) => l.id).join();
    changed = true;
  }
  if (changed) {
    store.set('progress', S.progress);
    store.set('showPrefs', S.showPrefs);
    store.set('settings', S.settings);
  }
  return { changed, libsChanged };
}
async function pullSync() {
  const id = await findSyncFile();
  S.lastPull = Date.now();
  if (!id) return { changed: false };
  try {
    const r = await drive(`files/${id}`, { alt: 'media' }, { raw: true });
    return mergeRemote(await r.json());
  } catch (e) {
    if (/404/.test(e.message)) { S.syncFileId = null; store.set('syncFileId', null); return { changed: false }; }
    throw e;
  }
}
async function pushSync() {
  clearTimeout(syncTimer);
  await pullSync().catch(() => {});
  const body = JSON.stringify(syncPayload());
  let id = S.syncFileId;
  if (id) {
    try {
      await drive(`files/${id}`, { uploadType: 'media' }, { upload: true, method: 'PATCH', body, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      if (/404/.test(e.message)) { id = null; S.syncFileId = null; } else throw e;
    }
  }
  if (!id) {
    const b = 'butaca' + Math.random().toString(36).slice(2);
    const meta = { name: SYNC_NAME, parents: ['appDataFolder'], mimeType: 'application/json' };
    const mp = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
    const r = await drive('files', { uploadType: 'multipart', fields: 'id' }, { upload: true, method: 'POST', body: mp, headers: { 'Content-Type': `multipart/related; boundary=${b}` } });
    S.syncFileId = r.id;
    store.set('syncFileId', r.id);
  }
  S.lastSync = Date.now();
  const el = $('#syncState');
  if (el) el.textContent = 'Sincronizado ' + timeAgo(S.lastSync);
}

// ---------- Enrutador ----------
function currentQuery() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  return path === '/search' ? new URLSearchParams(qs || '').get('q') || '' : '';
}

function route() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(qs || '');
  if (P) closePlayer();
  if (!store.get('signedIn')) return renderLogin();
  if (parts[0] === 'watch') return openPlayer(parts[1]);
  $('#player-root').hidden = true;
  document.body.classList.remove('watching');
  renderHeader();
  switch (parts[0]) {
    case undefined: renderHome(); break;
    case 'shows': renderGrid('shows'); break;
    case 'movies': renderGrid('movies'); break;
    case 'show': renderShow(parts[1]); break;
    case 'movie': renderMovie(parts[1]); break;
    case 'settings': renderSettings(); break;
    case 'search': renderSearch(params.get('q') || ''); break;
    default: renderHome();
  }
}

// ---------- Pantallas ----------
function renderMessage(title, html) {
  $('#topbar').hidden = true;
  $('#main').innerHTML = `<div class="center-card"><div class="logo-big">🍿</div><h1>${esc(title)}</h1>${html}</div>`;
}

function renderSetupNeeded() {
  renderMessage(`Falta configurar ${APP}`, `
    <p>Abrí <code>config.js</code> y pegá tu <b>ID de cliente de Google</b>.</p>
    <p class="muted">Los pasos están en el archivo <code>README.md</code> (toma unos 10 minutos y es gratis).</p>`);
}

function renderLogin() {
  $('#topbar').hidden = true;
  $('#player-root').hidden = true;
  $('#main').innerHTML = `
    <div class="center-card">
      <div class="logo-big">🍿</div>
      <h1>${esc(APP)}</h1>
      <p>Tus series y películas de Google Drive, organizadas como en una plataforma de streaming. Sin descargar ni mover nada.</p>
      <button class="btn primary lg" data-act="login">Iniciar sesión con Google</button>
      <p class="muted small">Solo pedimos permiso de <b>lectura</b> para tus archivos, más una carpeta oculta para guardar tu progreso.</p>
    </div>`;
}

function renderHeader() {
  const h = $('#topbar');
  h.hidden = false;
  const cur = (location.hash || '#/').split('?')[0];
  const on = (x) => (cur === x ? 'on' : '');
  h.innerHTML = `
    <a class="logo" href="#/">🍿 ${esc(APP)}</a>
    <nav>
      <a href="#/" class="${on('#/') || (cur === '' ? 'on' : '')}">Inicio</a>
      <a href="#/shows" class="${on('#/shows')}">Series</a>
      <a href="#/movies" class="${on('#/movies')}">Películas</a>
    </nav>
    <div class="spacer"></div>
    <span id="status" class="status" ${STATUS ? '' : 'hidden'}>${esc(STATUS)}</span>
    <form class="search" id="searchForm">${ICON.search}<input id="searchInput" placeholder="Buscar" value="${esc(currentQuery())}" autocomplete="off"></form>
    <a class="icon-btn" href="#/settings" title="Ajustes">${ICON.gear}</a>
    ${S.user?.photoLink ? `<img class="avatar" src="${esc(S.user.photoLink)}" referrerpolicy="no-referrer" alt="" title="${esc(S.user.displayName || '')}">` : ''}`;
  $('#searchForm').onsubmit = (e) => {
    e.preventDefault();
    const q = $('#searchInput').value.trim();
    location.hash = q ? '#/search?q=' + encodeURIComponent(q) : '#/';
  };
}

function fallbackArt(title, cls = 'fallback') {
  const h = hashHue(title);
  return `<div class="${cls}" style="--h:${h}"><span>${esc(title)}</span></div>`;
}

function posterCard(item, type) {
  const v = type === 'show' ? showView(item) : movieView(item);
  let badge = '';
  if (type === 'show') {
    const left = item.episodes.filter((e) => !prog(e.id)?.watched).length;
    badge = left ? `<span class="badge">${left}</span>` : `<span class="badge done">${ICON.check}</span>`;
  } else {
    const pc = pct(item.id);
    if (pc >= 100) badge = `<span class="badge done">${ICON.check}</span>`;
    else if (pc > 0) badge = `<div class="bar"><i style="width:${pc}%"></i></div>`;
  }
  return `
    <a class="poster" href="#/${type}/${encodeURIComponent(item.key)}" title="${esc(v.title)}">
      <div class="poster-art">${fallbackArt(v.title)}${v.poster ? `<img loading="lazy" src="${esc(v.poster)}" alt="" onerror="this.remove()">` : ''}${badge}</div>
      <div class="poster-title">${esc(v.title)}</div>
      <div class="poster-sub">${esc([v.year, type === 'show' ? `${new Set(item.episodes.map((e) => e.season)).size} temp.` : ''].filter(Boolean).join(' · '))}</div>
    </a>`;
}

function wideCard(it) {
  const p = prog(it.ep.id);
  const pc = pct(it.ep.id);
  let title, sub, image;
  if (it.type === 'ep') {
    const sv = showView(it.show), ei = epInfo(it.show, it.ep);
    title = sv.title;
    sub = `${epLabel(it.ep)} · ${ei.title}`;
    image = (S.meta[it.show.key]?.eps?.[`${it.ep.season}x${it.ep.episode}`]?.still && ei.still) || sv.backdrop || ei.still;
  } else {
    const mv = movieView(it.movie);
    title = mv.title;
    sub = p?.dur ? `${Math.max(1, Math.ceil((p.dur - p.pos) / 60))} min restantes` : String(mv.year || '');
    image = mv.backdrop || it.movie.thumb;
  }
  return `
    <a class="wide" href="#/watch/${encodeURIComponent(it.ep.id)}">
      ${fallbackArt(title, 'wide-fallback')}
      ${image ? `<img loading="lazy" src="${esc(image)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : ''}
      <div class="wide-shade"></div>
      <span class="wide-play">${ICON.play}</span>
      <div class="wide-text"><b>${esc(title)}</b><span>${esc(sub)}</span></div>
      ${pc ? `<div class="bar"><i style="width:${pc}%"></i></div>` : ''}
    </a>`;
}

function row(title, cards, cls = '') {
  if (!cards.length) return '';
  return `<section class="row"><h2>${esc(title)}</h2><div class="row-scroll ${cls}">${cards.join('')}</div></section>`;
}

function renderHome() {
  const main = $('#main');
  const shows = Object.values(S.lib.shows), movies = Object.values(S.lib.movies);
  if (!S.settings.libraries.length) {
    main.innerHTML = `
      <div class="empty">
        <div class="empty-icon">🍿</div>
        <h2>Agregá tu primera carpeta</h2>
        <p>Elegí la carpeta de Drive donde tenés tus series o películas. ${esc(APP)} las organiza sola, sin moverlas ni descargarlas.</p>
        <button class="btn primary lg" data-act="add-lib">${ICON.folder} Agregar carpeta de Drive</button>
      </div>`;
    return;
  }
  if (!shows.length && !movies.length) {
    main.innerHTML = `
      <div class="empty">
        <div class="empty-icon">${S.scanning ? '<div class="spinner"></div>' : '🔍'}</div>
        <h2>${S.scanning ? 'Buscando tus videos…' : 'No encontré videos'}</h2>
        <p>${S.scanning ? 'Esto toma unos segundos la primera vez.' : 'Revisá que la carpeta tenga archivos de video (MP4, MKV…).'}</p>
        ${S.scanning ? '' : '<button class="btn" data-act="rescan">Volver a escanear</button>'}
      </div>`;
    return;
  }

  const cont = continueList();
  const contShows = new Set(cont.filter((x) => x.type === 'ep').map((x) => x.show.key));
  const up = upNextList(contShows);
  const recent = [...shows.map((s) => ['show', s]), ...movies.map((m) => ['movie', m])]
    .sort((a, b) => String(b[1].addedAt).localeCompare(String(a[1].addedAt))).slice(0, 20);

  let heroIt = cont[0] || up[0];
  let hero = '';
  if (heroIt) {
    const isEp = heroIt.type === 'ep';
    const v = isEp ? showView(heroIt.show) : movieView(heroIt.movie);
    const p = prog(heroIt.ep.id);
    const resume = p && !p.watched && p.pos > 5;
    const sub = isEp ? `${epLabel(heroIt.ep)} · ${epInfo(heroIt.show, heroIt.ep).title}` : v.year;
    const left = resume && p.dur ? ` · ${Math.max(1, Math.ceil((p.dur - p.pos) / 60))} min restantes` : '';
    const ov = isEp ? (epInfo(heroIt.show, heroIt.ep).overview || v.overview) : v.overview;
    hero = `
      <section class="hero" style="--h:${hashHue(v.title)}">
        ${v.backdrop ? `<img class="hero-bg" src="${esc(v.backdrop)}" alt="">` : ''}
        <div class="hero-shade"></div>
        <div class="hero-inner">
          <div class="kicker">${resume ? 'Continuar viendo' : 'Siguiente'}</div>
          <h1>${esc(v.title)}</h1>
          <div class="hero-sub">${esc(sub)}</div>
          ${ov ? `<p>${esc(ov)}</p>` : ''}
          <div class="actions">
            <a class="btn primary lg" href="#/watch/${encodeURIComponent(heroIt.ep.id)}">${ICON.play} ${resume ? 'Continuar' : 'Reproducir'}${left}</a>
            <a class="btn lg" href="#/${isEp ? 'show' : 'movie'}/${encodeURIComponent(isEp ? heroIt.show.key : heroIt.movie.key)}">Detalles</a>
          </div>
        </div>
      </section>`;
  }

  const byTitle = (a, b) => (a.title || '').localeCompare(b.title || '');
  main.innerHTML = `
    ${hero}
    <div class="${hero ? 'below-hero' : 'page-pad'}">
      ${row('Continuar viendo', cont.map(wideCard), 'wides')}
      ${row('Siguientes episodios', up.map(wideCard), 'wides')}
      ${row('Series', shows.sort(byTitle).map((s) => posterCard(s, 'show')))}
      ${row('Películas', movies.sort(byTitle).map((m) => posterCard(m, 'movie')))}
      ${row('Agregado recientemente', recent.map(([t, x]) => posterCard(x, t)))}
    </div>`;
}

function renderGrid(kind) {
  const isShows = kind === 'shows';
  const items = Object.values(isShows ? S.lib.shows : S.lib.movies)
    .sort((a, b) => (isShows ? showView(a) : movieView(a)).title.localeCompare((isShows ? showView(b) : movieView(b)).title));
  $('#main').innerHTML = `
    <div class="page-pad">
      <h1 class="page-title">${isShows ? 'Series' : 'Películas'} <span class="muted">${items.length}</span></h1>
      ${items.length ? `<div class="grid">${items.map((x) => posterCard(x, isShows ? 'show' : 'movie')).join('')}</div>`
        : `<p class="muted">Todavía no hay ${isShows ? 'series' : 'películas'}. Agregá carpetas en <a href="#/settings">Ajustes</a>.</p>`}
    </div>`;
}

function renderSearch(q) {
  const n = norm(q);
  const shows = Object.values(S.lib.shows).filter((s) => norm(showView(s).title).includes(n) || norm(s.title).includes(n));
  const movies = Object.values(S.lib.movies).filter((m) => norm(movieView(m).title).includes(n) || norm(m.title).includes(n));
  const eps = [];
  if (n.length > 1) {
    for (const s of Object.values(S.lib.shows)) for (const e of s.episodes) if (norm(epInfo(s, e).title).includes(n)) eps.push(INDEX[e.id]);
  }
  $('#main').innerHTML = `
    <div class="page-pad">
      <h1 class="page-title">Resultados para “${esc(q)}”</h1>
      ${shows.length + movies.length ? `<div class="grid">${shows.map((s) => posterCard(s, 'show')).join('')}${movies.map((m) => posterCard(m, 'movie')).join('')}</div>` : ''}
      ${eps.length ? `<h2 class="sec-title">Episodios</h2><div class="row-scroll wides wrap">${eps.slice(0, 30).map(wideCard).join('')}</div>` : ''}
      ${!shows.length && !movies.length && !eps.length ? '<p class="muted">No encontré nada.</p>' : ''}
    </div>`;
}

function detailHero(v, extra, actions) {
  return `
    <section class="detail" style="--h:${hashHue(v.title)}">
      ${v.backdrop ? `<img class="hero-bg" src="${esc(v.backdrop)}" alt="">` : ''}
      <div class="hero-shade"></div>
      <div class="detail-inner">
        <div class="detail-poster">${fallbackArt(v.title)}${v.poster ? `<img src="${esc(v.poster)}" alt="" onerror="this.remove()">` : ''}</div>
        <div class="detail-info">
          <h1>${esc(v.title)}</h1>
          <div class="meta-line">${[v.year, ...extra, ...v.genres.slice(0, 3)].filter(Boolean).map(esc).join(' · ')}</div>
          ${v.overview ? `<p class="overview">${esc(v.overview)}</p>` : ''}
          <div class="actions">${actions}</div>
        </div>
      </div>
    </section>`;
}

function renderShow(key) {
  const show = S.lib.shows[key];
  if (!show) { $('#main').innerHTML = '<div class="page-pad"><p class="muted">No encontré esa serie.</p></div>'; return; }
  const v = showView(show);
  const nu = nextUp(show);
  const seasons = [...new Set(show.episodes.map((e) => e.season))].sort((a, b) => seasonOrder(a) - seasonOrder(b));
  const cur = seasons.includes(SEASON_SEL[key]) ? SEASON_SEL[key] : nu.ep.season;
  const label = nu.resume ? `Continuar ${epLabel(nu.ep)}` : nu.done ? 'Volver a ver' : nu.fresh ? 'Reproducir' : `Ver ${epLabel(nu.ep)}`;
  const pr = S.showPrefs[key] || {};
  const seasonWatched = show.episodes.filter((e) => e.season === cur).every((e) => prog(e.id)?.watched);

  const actions = `
    <a class="btn primary lg" href="#/watch/${encodeURIComponent(nu.ep.id)}">${ICON.play} ${esc(label)}</a>
    <button class="btn" data-act="mark-season" data-season="${cur}" data-val="${seasonWatched ? 0 : 1}">${ICON.check} ${seasonWatched ? 'Desmarcar temporada' : 'Marcar temporada vista'}</button>
    <button class="btn ghost" data-act="fix-meta" data-key="${esc(key)}">Corregir datos</button>
    ${pr.introEnd != null ? `<span class="chip" title="Marcada desde el reproductor">${ICON.flag} Intro ${fmtTime(pr.introStart || 0)}–${fmtTime(pr.introEnd)} <button data-act="clear-intro" data-key="${esc(key)}" title="Borrar">×</button></span>` : ''}`;

  const eps = show.episodes.filter((e) => e.season === cur);
  $('#main').innerHTML = `
    ${detailHero(v, [`${seasons.length} temporada${seasons.length > 1 ? 's' : ''}`, `${show.episodes.length} episodios`], actions)}
    <div class="page-pad">
      <div class="tabs">${seasons.map((s) => `<button class="tab ${s === cur ? 'on' : ''}" data-act="season" data-key="${esc(key)}" data-season="${s}">${s === 0 ? 'Especiales' : 'Temporada ' + s}</button>`).join('')}</div>
      <div class="eps">${eps.map((e) => epRow(show, e)).join('')}</div>
    </div>`;
}

function epRow(show, e) {
  const ei = epInfo(show, e);
  const p = prog(e.id);
  const pc = pct(e.id);
  const w = !!p?.watched;
  const dur = p?.dur || e.dur || (ei.runtime ? ei.runtime * 60 : 0);
  const meta = [dur ? `${Math.round(dur / 60)} min` : '', p && !w && p.pos > 5 && dur ? `quedan ${Math.max(1, Math.ceil((dur - p.pos) / 60))} min` : '', e.subs.length ? 'CC' : ''].filter(Boolean).join(' · ');
  return `
    <div class="ep ${w ? 'watched' : ''}" data-act="play" data-id="${esc(e.id)}">
      <div class="ep-thumb">
        ${fallbackArt(String(e.episode), 'ep-fallback')}
        ${ei.still ? `<img loading="lazy" src="${esc(ei.still)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : ''}
        <span class="ep-play">${ICON.play}</span>
        ${pc ? `<div class="bar"><i style="width:${pc}%"></i></div>` : ''}
      </div>
      <div class="ep-body">
        <div class="ep-title">${e.episode}. ${esc(ei.title)}</div>
        <div class="ep-meta">${esc(meta)}</div>
        ${ei.overview ? `<p>${esc(ei.overview)}</p>` : `<p class="muted file">${esc(e.name)}</p>`}
      </div>
      <button class="ep-check ${w ? 'on' : ''}" data-act="toggle" data-id="${esc(e.id)}" title="${w ? 'Marcar como no visto' : 'Marcar como visto'}">${ICON.check}</button>
    </div>`;
}

function renderMovie(key) {
  const m = S.lib.movies[key];
  if (!m) { $('#main').innerHTML = '<div class="page-pad"><p class="muted">No encontré esa película.</p></div>'; return; }
  const v = movieView(m);
  const p = prog(m.id);
  const resume = p && !p.watched && p.pos > 5;
  const w = !!p?.watched;
  const actions = `
    <a class="btn primary lg" href="#/watch/${encodeURIComponent(m.id)}">${ICON.play} ${resume ? `Continuar · ${fmtTime(p.pos)}` : w ? 'Volver a ver' : 'Reproducir'}</a>
    <button class="btn" data-act="toggle" data-id="${esc(m.id)}">${ICON.check} ${w ? 'Marcar no vista' : 'Marcar vista'}</button>
    <button class="btn ghost" data-act="fix-meta" data-key="${esc(key)}">Corregir datos</button>`;
  $('#main').innerHTML = `
    ${detailHero(v, [v.runtime ? `${v.runtime} min` : '', m.subs.length ? 'Subtítulos' : ''], actions)}
    <div class="page-pad"><p class="muted small file">Archivo: ${esc(m.name)}</p></div>`;
}

function renderSettings() {
  const st = S.settings;
  const nShows = Object.keys(S.lib.shows).length, nMovies = Object.keys(S.lib.movies).length;
  const nEps = Object.values(S.lib.shows).reduce((a, s) => a + s.episodes.length, 0);
  $('#main').innerHTML = `
    <div class="page-pad settings">
      <h1 class="page-title">Ajustes</h1>

      <section class="card">
        <h2>Cuenta</h2>
        <div class="acct">
          ${S.user?.photoLink ? `<img class="avatar lg" src="${esc(S.user.photoLink)}" referrerpolicy="no-referrer" alt="">` : ''}
          <div><b>${esc(S.user?.displayName || 'Google')}</b><div class="muted">${esc(S.user?.emailAddress || '')}</div></div>
          <div class="spacer"></div>
          <button class="btn" data-act="logout">Cerrar sesión</button>
        </div>
      </section>

      <section class="card">
        <h2>Bibliotecas</h2>
        <p class="muted">Carpetas de Drive que ${esc(APP)} revisa. Podés tener una carpeta por serie o una carpeta con todo.</p>
        <div class="libs">
          ${st.libraries.map((l) => `<div class="lib">${ICON.folder}<span>${esc(l.name)}</span><a class="muted small" href="https://drive.google.com/drive/folders/${esc(l.id)}" target="_blank" rel="noopener">Abrir en Drive</a><button class="btn sm ghost" data-act="remove-lib" data-id="${esc(l.id)}">Quitar</button></div>`).join('') || '<p class="muted">Ninguna todavía.</p>'}
        </div>
        <div class="actions">
          <button class="btn primary" data-act="add-lib">${ICON.folder} Agregar carpeta</button>
          <button class="btn" data-act="rescan" ${S.scanning ? 'disabled' : ''}>Volver a escanear</button>
        </div>
        <p class="muted small">${nShows} series · ${nEps} episodios · ${nMovies} películas · Último escaneo: ${timeAgo(S.lib.scannedAt)}</p>
      </section>

      <section class="card">
        <h2>Reproducción</h2>
        <label class="opt"><input type="checkbox" data-setting="autoNext" ${st.autoNext ? 'checked' : ''}> Pasar solo al siguiente episodio</label>
        <label class="opt">Cuenta regresiva antes del siguiente <input type="number" min="0" max="60" data-setting="countdown" value="${st.countdown}"> s</label>
        <label class="opt">Los créditos son los últimos <input type="number" min="0" max="600" data-setting="creditsSec" value="${st.creditsSec}"> s <span class="muted small">(si la serie no tiene créditos marcados)</span></label>
        <label class="opt">Botón “Saltar intro” en los primeros <input type="number" min="0" max="600" data-setting="introDefault" value="${st.introDefault}"> s <span class="muted small">(0 = solo con intro marcada)</span></label>
        <p class="muted small">Tip: mientras ves un episodio, en el menú <b>Intro</b> podés marcar exactamente dónde empieza y termina la intro y los créditos. Se guarda para toda la serie.</p>
      </section>

      <section class="card">
        <h2>Audio</h2>
        <label class="opt">Idioma preferido (si el archivo trae varios)
          <select data-setting="audioLang">${[['', 'El predeterminado del archivo'], ['es', 'Español'], ['en', 'Inglés'], ['ja', 'Japonés']].map(([c, n]) => `<option value="${c}" ${st.audioLang === c ? 'selected' : ''}>${n}</option>`).join('')}</select>
        </label>
      </section>

      <section class="card">
        <h2>Subtítulos</h2>
        <label class="opt"><input type="checkbox" data-setting="subAuto" ${st.subAuto ? 'checked' : ''}> Activarlos automáticamente si hay</label>
        <label class="opt">Idioma preferido
          <select data-setting="subLang">${[['es', 'Español'], ['en', 'Inglés'], ['pt', 'Portugués'], ['fr', 'Francés']].map(([c, n]) => `<option value="${c}" ${st.subLang === c ? 'selected' : ''}>${n}</option>`).join('')}</select>
        </label>
        <label class="opt">Tamaño <input type="range" min="60" max="200" step="10" data-setting="subSize" value="${st.subSize}"> <span id="subSizeVal">${st.subSize}%</span></label>
      </section>

      <section class="card">
        <h2>Portadas y descripciones</h2>
        <p class="muted">${C.TMDB_API_KEY ? 'Conectado a TMDB ✓' : 'Sin clave de TMDB: se usan los nombres de archivo y portadas generadas. Agregá la clave en <code>config.js</code> para portadas reales.'}</p>
        ${C.TMDB_API_KEY ? '<button class="btn" data-act="refresh-meta">Actualizar todos los datos</button>' : ''}
      </section>

      <section class="card">
        <h2>Sincronización</h2>
        <p class="muted">Tu progreso y ajustes se guardan en una carpeta oculta de tu propio Drive, así se sincronizan entre tus dispositivos.</p>
        <p class="small" id="syncState">${S.lastSync ? 'Sincronizado ' + timeAgo(S.lastSync) : 'Todavía no se sincronizó en esta sesión'}</p>
        <div class="actions">
          <button class="btn" data-act="sync-now">Sincronizar ahora</button>
          <button class="btn danger ghost" data-act="clear-progress">Borrar todo el progreso</button>
        </div>
      </section>

      <section class="card">
        <h2>Atajos de teclado</h2>
        <div class="keys">
          <span><kbd>Espacio</kbd> Pausa</span><span><kbd>←</kbd><kbd>→</kbd> 10 s</span><span><kbd>↑</kbd><kbd>↓</kbd> Volumen</span>
          <span><kbd>F</kbd> Pantalla completa</span><span><kbd>M</kbd> Silencio</span><span><kbd>C</kbd> Subtítulos</span>
          <span><kbd>S</kbd> Saltar intro</span><span><kbd>N</kbd> Siguiente</span><span><kbd>&lt;</kbd><kbd>&gt;</kbd> Velocidad</span><span><kbd>Esc</kbd> Volver</span>
        </div>
      </section>
    </div>`;
}

// ---------- Selector de carpetas de Drive ----------
async function openFolderPicker() {
  const w = modal(`
    <div class="picker">
      <div class="picker-head"><h2>Elegí una carpeta</h2><button class="icon-btn" data-x>×</button></div>
      <div class="tabs small">
        <button class="tab on" data-src="root">Mi unidad</button>
        <button class="tab" data-src="shared">Compartido conmigo</button>
        <button class="tab" data-src="drives">Unidades compartidas</button>
        <button class="tab" data-src="link">Pegar enlace</button>
      </div>
      <div class="crumbs"></div>
      <div class="picker-list"></div>
      <div class="picker-foot"><span class="muted small picker-note"></span><button class="btn primary" data-add disabled>Agregar esta carpeta</button></div>
    </div>`, 'wide-modal');
  const list = $('.picker-list', w), crumbs = $('.crumbs', w), addBtn = $('[data-add]', w), note = $('.picker-note', w);
  let stack = [];
  let src = 'root';

  const renderCrumbs = () => {
    crumbs.innerHTML = stack.map((f, i) => `<button data-crumb="${i}">${esc(f.name)}</button>`).join('<span>›</span>');
    const cur = stack[stack.length - 1];
    addBtn.disabled = !cur || cur.virtual;
    addBtn.textContent = cur && !cur.virtual ? `Agregar «${cur.name}»` : 'Elegí una carpeta';
    note.textContent = cur?.id === 'root' ? 'Ojo: agregar toda “Mi unidad” puede tardar en escanear.' : '';
  };
  const load = async () => {
    renderCrumbs();
    list.innerHTML = '<div class="picker-loading"><div class="spinner"></div></div>';
    const cur = stack[stack.length - 1];
    try {
      let folders;
      if (cur.virtual === 'shared') folders = await listFiles(`sharedWithMe and mimeType='${FOLDER}' and trashed=false`, {}, 'id,name');
      else if (cur.virtual === 'drives') folders = ((await drive('drives', { pageSize: 100 })).drives || []).map((d) => ({ id: d.id, name: d.name }));
      else folders = await listFiles(`'${cur.id}' in parents and mimeType='${FOLDER}' and trashed=false`, cur.id === 'root' ? {} : { corpora: 'allDrives' }, 'id,name');
      folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      list.innerHTML = folders.length
        ? folders.map((f) => `<button class="pick" data-id="${esc(f.id)}" data-name="${esc(f.name)}">${ICON.folder}<span>${esc(f.name)}</span><i>›</i></button>`).join('')
        : '<p class="muted pad">No hay carpetas aquí.</p>';
    } catch (e) {
      list.innerHTML = `<p class="pad">Error: ${esc(e.message)}</p>`;
    }
  };
  const setSrc = (s) => {
    src = s;
    $$('[data-src]', w).forEach((b) => b.classList.toggle('on', b.dataset.src === s));
    if (s === 'link') {
      stack = [];
      renderCrumbs();
      addBtn.disabled = true;
      list.innerHTML = `
        <div class="pad">
          <p>Pegá el enlace de una carpeta de Drive (por ejemplo, una que te compartieron):</p>
          <form class="link-form"><input placeholder="https://drive.google.com/drive/folders/…" autofocus><button class="btn primary">Buscar</button></form>
        </div>`;
      $('.link-form', list).onsubmit = async (e) => {
        e.preventDefault();
        const val = $('input', list).value.trim();
        const id = (/folders\/([\w-]{10,})/.exec(val) || /[?&]id=([\w-]{10,})/.exec(val) || /^([\w-]{10,})$/.exec(val) || [])[1];
        if (!id) return toast('No reconozco ese enlace.');
        try {
          const f = await drive(`files/${id}`, { fields: 'id,name,mimeType', supportsAllDrives: true });
          if (f.mimeType !== FOLDER) return toast('Ese enlace no es una carpeta.');
          stack = [{ id: f.id, name: f.name }];
          load();
        } catch (err) { toast('No pude abrir esa carpeta: ' + err.message); }
      };
      return;
    }
    stack = s === 'root' ? [{ id: 'root', name: 'Mi unidad' }] : [{ virtual: s, name: s === 'shared' ? 'Compartido conmigo' : 'Unidades compartidas' }];
    load();
  };

  w.addEventListener('click', (e) => {
    if (e.target.closest('[data-x]')) return w.remove();
    const t = e.target.closest('[data-src]');
    if (t) return setSrc(t.dataset.src);
    const c = e.target.closest('[data-crumb]');
    if (c) { stack = stack.slice(0, Number(c.dataset.crumb) + 1); return load(); }
    const p = e.target.closest('.pick');
    if (p) { stack.push({ id: p.dataset.id, name: p.dataset.name }); return load(); }
    if (e.target.closest('[data-add]')) {
      const cur = stack[stack.length - 1];
      if (!cur || cur.virtual) return;
      if (S.settings.libraries.some((l) => l.id === cur.id)) { toast('Esa carpeta ya está agregada.'); return; }
      S.settings.libraries.push({ id: cur.id, name: cur.name });
      saveSettings();
      w.remove();
      toast(`Agregada «${cur.name}». Escaneando…`);
      route();
      scanLibraries();
    }
  });
  setSrc(src);
}

// ---------- Acciones de la interfaz ----------
const ACTIONS = {
  async login() {
    try {
      await requestToken(isStandalone() ? '' : 'consent');
      await afterLogin();
    } catch (e) {
      toast('No se pudo iniciar sesión: ' + e.message);
    }
  },
  logout() {
    if (!confirm('¿Cerrar sesión en este navegador? Tu progreso queda guardado en Drive.')) return;
    try { if (S.token) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(S.token.access_token), { method: 'POST' }); } catch { /* nada */ }
    S.token = null;
    store.set('token', null);
    store.set('signedIn', false);
    store.set('user', null);
    S.user = null;
    route();
  },
  'add-lib': () => openFolderPicker(),
  rescan: () => scanLibraries(),
  'remove-lib'(el) {
    const lib = S.settings.libraries.find((l) => l.id === el.dataset.id);
    if (!lib || !confirm(`¿Quitar «${lib.name}» de la biblioteca? (No se borra nada de Drive)`)) return;
    S.settings.libraries = S.settings.libraries.filter((l) => l.id !== lib.id);
    saveSettings();
    if (S.settings.libraries.length) scanLibraries();
    else { S.lib = { shows: {}, movies: {}, scannedAt: 0 }; store.set('lib', S.lib); buildIndex(); route(); }
    renderSettings();
  },
  play(el) { location.hash = '#/watch/' + encodeURIComponent(el.dataset.id); },
  toggle(el) { toggleWatched(el.dataset.id); route(); },
  season(el) { SEASON_SEL[el.dataset.key] = Number(el.dataset.season); renderShow(el.dataset.key); },
  'mark-season'(el) {
    const key = decodeURIComponent((location.hash.split('/')[2] || '').split('?')[0]);
    const show = S.lib.shows[key];
    if (!show) return;
    const sn = Number(el.dataset.season), val = el.dataset.val === '1';
    for (const e of show.episodes.filter((x) => x.season === sn)) setProgress(e.id, { watched: val, pos: val ? (prog(e.id)?.dur || e.dur || 0) : 0 }, 3000);
    renderShow(key);
  },
  async 'fix-meta'(el) {
    const key = el.dataset.key;
    const item = S.lib.shows[key] || S.lib.movies[key];
    const isShow = !!S.lib.shows[key];
    const curTitle = (isShow ? showView(item) : movieView(item)).title;
    if (!C.TMDB_API_KEY) {
      const name = prompt('Nuevo nombre para mostrar:', curTitle);
      if (!name) return;
      S.meta[key] = { ...(S.meta[key] || {}), title: name };
      store.set('meta', S.meta);
      return route();
    }
    const q = prompt('¿Con qué nombre la busco en TMDB? (También podés pegar el número de ID de TMDB)', item.title);
    if (!q) return;
    const opts = /^\d+$/.test(q.trim()) ? { force: true, tmdbId: Number(q.trim()) } : { force: true, query: q.trim() };
    try {
      setStatus('Buscando…');
      if (isShow) await fetchShowMeta(item, opts); else await fetchMovieMeta(item, opts);
      store.set('meta', S.meta);
      toast(S.meta[key]?.none ? 'No encontré coincidencias.' : 'Datos actualizados.');
    } catch (e) { toast('Error: ' + e.message); }
    setStatus('');
    route();
  },
  async 'refresh-meta'() { await fetchAllMeta(true); route(); },
  'clear-intro'(el) {
    const pr = { ...(S.showPrefs[el.dataset.key] || {}) };
    delete pr.introStart; delete pr.introEnd;
    pr.updatedAt = Date.now();
    S.showPrefs[el.dataset.key] = pr;
    store.set('showPrefs', S.showPrefs);
    scheduleSync(3000);
    route();
  },
  async 'sync-now'() {
    try { await pushSync(); toast('Sincronizado.'); } catch (e) { toast('Error al sincronizar: ' + e.message); }
  },
  'clear-progress'() {
    if (!confirm('¿Borrar TODO tu progreso (episodios vistos y por dónde ibas)? No se puede deshacer.')) return;
    const now = Date.now();
    for (const id of Object.keys(S.progress)) S.progress[id] = { pos: 0, dur: S.progress[id].dur || 0, watched: false, updatedAt: now };
    store.set('progress', S.progress);
    scheduleSync(1000);
    toast('Progreso borrado.');
  },
};

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]');
  if (!a || a.closest('#player-root') || a.closest('.modal-wrap')) return;
  const fn = ACTIONS[a.dataset.act];
  if (fn) { e.preventDefault(); e.stopPropagation(); fn(a, e); }
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-setting]');
  if (!el) return;
  const k = el.dataset.setting;
  let v = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
  S.settings[k] = v;
  saveSettings();
  toast('Guardado');
});
document.addEventListener('input', (e) => {
  if (e.target.dataset?.setting === 'subSize') { const o = $('#subSizeVal'); if (o) o.textContent = e.target.value + '%'; }
});

// ============================================================
//  Reproductor
// ============================================================
let P = null;

function guessMime(f) {
  const ext = (f.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase();
  if (ext === 'mkv' || ext === 'webm') return 'video/webm';
  if (ext === 'mov' || ext === 'm4v' || ext === 'mp4') return 'video/mp4';
  return f.mime || 'video/mp4';
}
function streamUrl(f) {
  return `stream/${encodeURIComponent(f.id)}?size=${f.size || 0}&mime=${encodeURIComponent(guessMime(f))}`;
}

function openPlayer(id) {
  const it = INDEX[id];
  if (!it) { toast('No encontré ese video. Probá volver a escanear.'); location.hash = '#/'; return; }
  document.body.classList.add('watching');
  $('#topbar').hidden = true;
  const root = $('#player-root');
  root.hidden = false;

  const f = it.ep, isEp = it.type === 'ep', show = it.show;
  const view = isEp ? showView(show) : movieView(it.movie);
  const sub = isEp ? `${epLabel(f)} · ${epInfo(show, f).title}` : String(view.year || '');
  const next = isEp ? show.episodes[it.idx + 1] || null : null;
  const prev = isEp ? show.episodes[it.idx - 1] || null : null;
  document.title = `${isEp ? epLabel(f) + ' · ' : ''}${view.title} — ${APP}`;

  root.innerHTML = `
    <div class="player">
      <video playsinline preload="auto"></video>
      <div class="p-subs"></div>
      <div class="p-loading"><div class="spinner"></div></div>
      <div class="p-flash"></div>
      <div class="p-top">
        <button class="p-btn" data-act="back" title="Volver (Esc)">${ICON.back}</button>
        <div class="p-titles"><div class="p-title">${esc(view.title)}</div><div class="p-sub">${esc(sub)}</div></div>
      </div>
      <button class="p-skip" data-act="skipintro" hidden>Saltar intro ›</button>
      <div class="p-resume" hidden></div>
      <div class="p-next" hidden></div>
      <div class="p-error" hidden></div>
      <div class="p-bottom">
        <div class="p-seek">
          <div class="p-rail"><div class="p-intro"></div><div class="p-buf"></div><div class="p-played"></div></div>
          <div class="p-knob"></div>
          <div class="p-hover" hidden></div>
        </div>
        <div class="p-controls">
          <button class="p-btn" data-act="play" title="Reproducir/Pausa (Espacio)">${ICON.play}</button>
          <button class="p-btn" data-act="back10" title="Atrás 10 s (←)">${ICON.back10}</button>
          <button class="p-btn" data-act="fwd10" title="Adelante 10 s (→)">${ICON.fwd10}</button>
          ${next ? `<button class="p-btn" data-act="next" title="Siguiente episodio (N)">${ICON.next}</button>` : ''}
          <button class="p-btn" data-act="mute" title="Silencio (M)">${ICON.vol}</button>
          <input class="p-vol" type="range" min="0" max="1" step="0.02" title="Volumen">
          <span class="p-time">0:00 / 0:00</span>
          <span class="spacer"></span>
          <button class="p-btn p-txt" data-act="menu-speed" title="Velocidad">1×</button>
          <button class="p-btn" data-act="menu-subs" title="Subtítulos (C)">${ICON.cc}</button>
          <button class="p-btn" data-act="menu-audio" title="Pista de audio" hidden>${ICON.audio}</button>
          ${isEp ? `<button class="p-btn" data-act="menu-intro" title="Marcar intro y créditos">${ICON.flag}</button>
          <button class="p-btn" data-act="menu-eps" title="Episodios">${ICON.list}</button>` : ''}
          ${document.pictureInPictureEnabled ? `<button class="p-btn" data-act="pip" title="Imagen en imagen">${ICON.pip}</button>` : ''}
          ${canFullscreen() ? `<button class="p-btn" data-act="fs" title="Pantalla completa (F)">${ICON.fs}</button>` : ''}
        </div>
      </div>
      <div class="p-menu" hidden></div>
      <input type="file" class="p-file" accept=".srt,.vtt" hidden>
    </div>`;

  const el = $('.player', root);
  const v = $('video', el);
  P = {
    it, f, isEp, show, next, prev, view, el, v,
    subEl: $('.p-subs', el), saveAt: 0, nextShown: false, nextDismissed: false,
    cues: [], subOffset: 0, subIdx: -1, lastCue: null, raf: 0, hideT: 0, countdownT: 0,
    skipTo: 0, dragging: false, dragRatio: 0, menu: null, audioChecked: false,
  };

  v.volume = S.settings.volume ?? 1;
  v.muted = !!S.settings.muted;
  applySubSize();
  wirePlayer();
  setupMediaSession();
  startSource();

  if (S.settings.subAuto && f.subs.length) {
    const i = Math.max(0, f.subs.findIndex((s) => s.lang === S.settings.subLang));
    selectSub(i);
  }
  P.raf = requestAnimationFrame(subLoop);
  showControls();
}

// Elige cómo cargar el video: MKV → lector propio (reempaqueta a MP4 al vuelo); lo demás → directo
async function startSource(audioNum) {
  const { f, v } = P;
  const pid = P;
  const isMkv = /\.(mkv|webm)$/i.test(f.name) || /matroska|webm/.test(f.mime || '');
  const hasMSE = !!(window.MediaSource || window.ManagedMediaSource);
  if (!isMkv || !hasMSE || !window.Mkv) {
    v.src = streamUrl(f);
    v.play().catch(() => {});
    return;
  }
  const url = `stream/${encodeURIComponent(f.id)}?size=${f.size || 0}&mime=application%2Foctet-stream`;
  const mk = new Mkv.MkvSource(v, url, f.size, {
    onError: (e) => { if (P === pid) showPlayerError('Hubo un problema al leer el archivo: ' + e.message); },
    onBuffering: (on) => { if (P === pid) { P.el.classList.toggle('loading', on); P.el.classList.toggle('buffering', on); } },
    onSlow: ({ speed, need }) => {
      if (P !== pid || !need) return;
      if (speed < need * 1.3) toast(`Tu conexión con Drive va a ${speed.toFixed(1)} Mbps y este video necesita unos ${need.toFixed(1)} Mbps. Por eso se detiene a cargar: es un archivo 4K muy pesado.`, 12000);
    },
  });
  P.mkv = mk;
  try {
    await mk.probe();
    if (P !== pid) return mk.destroy();
    await mk.open({ audio: audioNum, langs: LANGS[S.settings.audioLang] || [] });
    if (P !== pid) return mk.destroy();
  } catch (e) {
    mk.destroy();
    if (P !== pid) return;
    P.mkv = null;
    if (e.code === 'video-codec') {
      return showPlayerError(`Este video está en ${e.codec}, y este navegador no lo puede decodificar. En Mac, actualizá Chrome (o probá con Safari) y verificá que tengas macOS 11 o más reciente.`);
    }
    console.warn('MKV → reproducción directa:', e);
    v.src = streamUrl(f);
    v.play().catch(() => {});
    return;
  }
  v.play().catch(() => {});
  if (!mk.aTrack && mk.audioProblems.length) {
    toast(`Este archivo trae audio ${[...new Set(mk.audioProblems)].join(' / ')}, que este navegador no puede reproducir. Se ve sin sonido. En Safari sí suele funcionar.`, 10000);
  }
  if (mk.audioTracks.length > 1) $('[data-act="menu-audio"]', P.el).hidden = false;
  if (S.settings.subAuto && P.subIdx === -1 && !P.f.subs.length && mk.subTracks.length) {
    const s = mk.subTracks.find((x) => subLangMatch(x.lang)) || mk.subTracks.find((x) => x.isDefault) || mk.subTracks[0];
    selectEmbeddedSub(s.num);
  }
}

function switchAudio(num) {
  if (!P?.mkv) return;
  const t = P.v.currentTime;
  P.mkv.destroy();
  P.mkv = null;
  P.pendingSeek = t;
  startSource(num);
}

function selectEmbeddedSub(num) {
  if (!P?.mkv?.subCues?.[num]) return;
  P.cues = P.mkv.subCues[num];
  P.subIdx = 'e' + num;
  P.subOffset = 0;
  P.lastCue = null;
}

function showPlayerError(why) {
  if (!P) return;
  const { f, el } = P;
  el.classList.remove('loading');
  const box = $('.p-error', el);
  box.innerHTML = `
    <h3>No se puede reproducir</h3>
    <p>${esc(why)}</p>
    <div class="actions">
      <button class="btn primary" data-act="retry">Reintentar</button>
      <a class="btn" href="https://drive.google.com/file/d/${esc(f.id)}/view" target="_blank" rel="noopener">Abrir en Drive</a>
      <button class="btn" data-act="back">Volver</button>
    </div>
    <p class="p-hint">Para que funcione siempre: convertí el archivo a MP4 (video H.264 + audio AAC) con HandBrake, que es gratis.</p>`;
  box.hidden = false;
}

function prefs() { return (P?.isEp ? S.showPrefs[P.show.key] : null) || {}; }
function creditsAt() {
  const d = P.v.duration || 0;
  const pr = prefs();
  return Math.max(d - (pr.creditsFromEnd ?? S.settings.creditsSec), d * 0.8);
}

function wirePlayer() {
  const { el, v } = P;
  const seek = $('.p-seek', el);
  const hover = $('.p-hover', el);
  const vol = $('.p-vol', el);
  vol.value = v.muted ? 0 : v.volume;

  v.addEventListener('loadedmetadata', () => {
    if (P.pendingSeek != null) { v.currentTime = P.pendingSeek; P.pendingSeek = null; updateSeekUI(); return; }
    if (P.resumed) return;
    P.resumed = true;
    const p = prog(P.f.id);
    if (p && !p.watched && p.pos > 10 && p.pos < v.duration - 20) {
      v.currentTime = p.pos;
      const r = $('.p-resume', el);
      r.innerHTML = `Continuando desde ${fmtTime(p.pos)} <button data-act="restart">Empezar de cero</button>`;
      r.hidden = false;
      setTimeout(() => { if (r.isConnected) r.hidden = true; }, 7000);
    }
    if ((v.audioTracks && v.audioTracks.length > 1) || (P.mkv?.audioTracks?.length > 1)) $('[data-act="menu-audio"]', el).hidden = false;
    updateSeekUI();
  });
  v.addEventListener('timeupdate', onTime);
  v.addEventListener('progress', updateSeekUI);
  v.addEventListener('waiting', () => el.classList.add('loading'));
  v.addEventListener('loadstart', () => el.classList.add('loading'));
  v.addEventListener('playing', () => { if (!P.mkv?.holding) el.classList.remove('loading', 'buffering'); checkAudio(); });
  v.addEventListener('canplay', () => { if (!P.mkv?.holding) el.classList.remove('loading'); });
  v.addEventListener('play', () => { setPlayIcon(); showControls(); });
  v.addEventListener('pause', () => { if (P.mkv?.holding) return; setPlayIcon(); showControls(); saveProgress(true); });
  v.addEventListener('ended', onEnded);
  v.addEventListener('ratechange', () => { const b = $('[data-act="menu-speed"]', el); if (b) b.textContent = `${v.playbackRate}×`; });
  v.addEventListener('volumechange', () => {
    S.settings.volume = v.volume;
    S.settings.muted = v.muted;
    saveSettings(false);
    vol.value = v.muted ? 0 : v.volume;
    $('[data-act="mute"]', el).innerHTML = v.muted || v.volume === 0 ? ICON.mute : ICON.vol;
  });
  v.addEventListener('error', onVideoError);
  v.addEventListener('dblclick', toggleFS);

  vol.addEventListener('input', () => { v.volume = Number(vol.value); v.muted = v.volume === 0; });

  const ratioAt = (e) => { const r = seek.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); };
  seek.addEventListener('pointerdown', (e) => {
    P.dragging = true;
    seek.setPointerCapture(e.pointerId);
    P.dragRatio = ratioAt(e);
    updateSeekUI();
  });
  seek.addEventListener('pointermove', (e) => {
    const r = ratioAt(e);
    if (v.duration) {
      hover.hidden = false;
      hover.textContent = fmtTime(r * v.duration);
      hover.style.left = r * 100 + '%';
    }
    if (P.dragging) { P.dragRatio = r; updateSeekUI(); }
  });
  seek.addEventListener('pointerup', () => {
    if (!P.dragging) return;
    P.dragging = false;
    if (v.duration) v.currentTime = P.dragRatio * v.duration;
  });
  seek.addEventListener('pointerleave', () => { hover.hidden = true; });

  el.addEventListener('mousemove', (e) => { if (P.lastPointer !== 'touch') showControls(); });
  el.addEventListener('pointerdown', (e) => { P.lastPointer = e.pointerType; });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) {
      const onVideo = e.target === v || e.target === P.subEl;
      if (!e.target.closest('.p-menu')) closeMenu();
      if (onVideo && P.lastPointer === 'touch') {
        if (el.classList.contains('idle')) showControls(); else el.classList.add('idle');
        return;
      }
      if (onVideo) togglePlay();
      showControls();
      return;
    }
    showControls();
    e.stopPropagation();
    playerAct(b.dataset.act, b);
  });
  $('.p-file', el).addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    P.cues = parseSubs(decodeText(await file.arrayBuffer()));
    P.subIdx = 'local';
    P.subOffset = 0;
    toast(`Subtítulos cargados: ${file.name}`);
    closeMenu();
  });
  document.addEventListener('keydown', onKey);
}

function setPlayIcon() {
  const b = $('[data-act="play"]', P.el);
  if (b) b.innerHTML = P.v.paused ? ICON.play : ICON.pause;
  P.el.classList.toggle('paused', P.v.paused);
}

function flash(html) {
  const f = $('.p-flash', P.el);
  f.innerHTML = html;
  f.classList.remove('show');
  void f.offsetWidth;
  f.classList.add('show');
}

function togglePlay() {
  const v = P.v;
  if (P.mkv?.holding) { P.mkv.cancelHold(); setPlayIcon(); flash(ICON.pause); return; }
  if (v.paused) { v.play().catch(() => {}); flash(ICON.play); } else { v.pause(); flash(ICON.pause); }
}
function seekBy(s) {
  const v = P.v;
  if (!v.duration) return;
  v.currentTime = Math.min(v.duration - 0.5, Math.max(0, v.currentTime + s));
  flash(s < 0 ? ICON.back10 : ICON.fwd10);
}
function setVol(x) {
  P.v.volume = Math.min(1, Math.max(0, x));
  P.v.muted = P.v.volume === 0;
  flash(`<span class="flash-txt">${Math.round(P.v.volume * 100)}%</span>`);
}
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const canFullscreen = () => { const r = document.documentElement; return !!(r.requestFullscreen || r.webkitRequestFullscreen); };
function toggleFS() {
  const root = $('#player-root');
  if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  else (root.requestFullscreen || root.webkitRequestFullscreen)?.call(root)?.catch?.(() => {});
}
function setSpeed(r) {
  P.v.playbackRate = r;
  flash(`<span class="flash-txt">${r}×</span>`);
}

function showControls() {
  if (!P) return;
  P.el.classList.remove('idle');
  clearTimeout(P.hideT);
  P.hideT = setTimeout(() => {
    if (P && !P.v.paused && $('.p-menu', P.el).hidden && !P.dragging) P.el.classList.add('idle');
  }, IS_TOUCH ? 4000 : 3000);
}

function updateSeekUI() {
  if (!P) return;
  const { v, el } = P;
  const d = v.duration || 0;
  const r = P.dragging ? P.dragRatio : d ? v.currentTime / d : 0;
  $('.p-played', el).style.width = r * 100 + '%';
  $('.p-knob', el).style.left = r * 100 + '%';
  let bufEnd = 0;
  for (let i = 0; i < v.buffered.length; i++) {
    if (v.buffered.start(i) <= v.currentTime + 1 && v.buffered.end(i) >= v.currentTime) bufEnd = v.buffered.end(i);
  }
  $('.p-buf', el).style.width = d ? (bufEnd / d) * 100 + '%' : '0';
  const pr = prefs();
  const intro = $('.p-intro', el);
  if (d && pr.introEnd != null) {
    intro.style.left = ((pr.introStart || 0) / d) * 100 + '%';
    intro.style.width = ((pr.introEnd - (pr.introStart || 0)) / d) * 100 + '%';
    intro.hidden = false;
  } else intro.hidden = true;
  const t = P.dragging ? P.dragRatio * d : v.currentTime;
  $('.p-time', el).textContent = `${fmtTime(t)} / ${fmtTime(d)}`;
}

function onTime() {
  if (!P) return;
  const { v, el } = P;
  const t = v.currentTime, d = v.duration || 0;
  updateSeekUI();

  const pr = prefs();
  let skipTo = 0;
  if (pr.introEnd != null) {
    if (t >= (pr.introStart || 0) && t < pr.introEnd - 1) skipTo = pr.introEnd;
  } else if (P.isEp && S.settings.introDefault > 0 && t > 1 && t < S.settings.introDefault - 1) {
    skipTo = S.settings.introDefault;
  }
  P.skipTo = skipTo;
  $('.p-skip', el).hidden = !skipTo;

  if (d && t >= creditsAt() && !P.nextDismissed && P.next) showNextCard();

  if (Date.now() - P.saveAt > 5000) saveProgress();
}

function saveProgress(final = false) {
  if (!P) return;
  const v = P.v;
  const d = v.duration;
  if (!d || !isFinite(d)) return;
  const t = v.currentTime;
  if (t < 3 && !final) return;
  const watched = t >= creditsAt() || t / d > 0.93;
  setProgress(P.f.id, { pos: t, dur: d, watched }, final ? 2000 : 15000);
  P.saveAt = Date.now();
}

function showNextCard() {
  if (P.nextShown) return;
  P.nextShown = true;
  const n = P.next, ei = epInfo(P.show, n);
  const card = $('.p-next', P.el);
  card.innerHTML = `
    <div class="pn-img">${ei.still ? `<img src="${esc(ei.still)}" referrerpolicy="no-referrer" alt="" onerror="this.remove()">` : ''}</div>
    <div class="pn-body">
      <small>Siguiente episodio</small>
      <b>${esc(epLabel(n))} · ${esc(ei.title)}</b>
      <div class="pn-actions">
        <button class="btn primary sm" data-act="next">${ICON.play} Reproducir <span class="cd"></span></button>
        <button class="btn sm" data-act="dismiss-next">Ver créditos</button>
      </div>
    </div>`;
  card.hidden = false;
  if (S.settings.autoNext) {
    let left = S.settings.countdown;
    const cd = $('.cd', card);
    const tick = () => {
      if (!P || P.nextDismissed || !cd.isConnected) return;
      if (!P.v.paused) {
        cd.textContent = `en ${left}`;
        if (left-- <= 0) return goNext();
      }
      P.countdownT = setTimeout(tick, 1000);
    };
    tick();
  }
}

function goNext() {
  if (!P?.next) return;
  const d = P.v.duration;
  setProgress(P.f.id, { pos: d || P.v.currentTime, dur: d || 0, watched: true }, 2000);
  location.hash = '#/watch/' + encodeURIComponent(P.next.id);
}

function onEnded() {
  saveProgress(true);
  if (P.next && S.settings.autoNext) return goNext();
  if (P.next) { P.nextDismissed = false; P.nextShown = false; return showNextCard(); }
  const card = $('.p-next', P.el);
  card.innerHTML = `<div class="pn-body"><small>${P.isEp ? 'Terminaste la serie 🎉' : 'Fin'}</small><b>${esc(P.view.title)}</b>
    <div class="pn-actions"><button class="btn primary sm" data-act="back">Volver</button><button class="btn sm" data-act="restart">Ver de nuevo</button></div></div>`;
  card.hidden = false;
}

function leavePlayer() {
  location.hash = P.isEp ? '#/show/' + encodeURIComponent(P.show.key) : '#/movie/' + encodeURIComponent(P.it.movie.key);
}

function playerAct(act, b) {
  const { v } = P;
  switch (act) {
    case 'back': return leavePlayer();
    case 'play': return togglePlay();
    case 'back10': return seekBy(-10);
    case 'fwd10': return seekBy(10);
    case 'mute': v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.5; return;
    case 'next': return goNext();
    case 'dismiss-next': P.nextDismissed = true; clearTimeout(P.countdownT); $('.p-next', P.el).hidden = true; return;
    case 'skipintro': if (P.skipTo) v.currentTime = P.skipTo; return;
    case 'restart': v.currentTime = 0; $('.p-resume', P.el).hidden = true; $('.p-next', P.el).hidden = true; v.play().catch(() => {}); return;
    case 'retry': {
      $('.p-error', P.el).hidden = true;
      P.pendingSeek = v.currentTime || null;
      const aNum = P.mkv?.aTrack?.num;
      if (P.mkv) { P.mkv.destroy(); P.mkv = null; }
      return startSource(aNum);
    }
    case 'fs': return toggleFS();
    case 'pip': return (document.pictureInPictureElement ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => {});
    case 'menu-speed': return openMenu('speed');
    case 'menu-subs': return openMenu('subs');
    case 'menu-audio': return openMenu('audio');
    case 'menu-eps': return openMenu('eps');
    case 'menu-intro': return openMenu('intro');
    case 'speed': setSpeed(Number(b.dataset.v)); return openMenu('speed', true);
    case 'sub': selectSub(Number(b.dataset.v)); return closeMenu();
    case 'sub-file': closeMenu(); return $('.p-file', P.el).click();
    case 'sub-off': P.subOffset = Math.round((P.subOffset + Number(b.dataset.v)) * 10) / 10; P.lastCue = null; return openMenu('subs', true);
    case 'sub-size': S.settings.subSize = Math.min(200, Math.max(60, S.settings.subSize + Number(b.dataset.v))); saveSettings(); applySubSize(); return openMenu('subs', true);
    case 'mkv-audio': { closeMenu(); return switchAudio(Number(b.dataset.v)); }
    case 'esub': selectEmbeddedSub(Number(b.dataset.v)); return closeMenu();
    case 'audio': {
      const i = Number(b.dataset.v);
      for (let k = 0; k < v.audioTracks.length; k++) v.audioTracks[k].enabled = k === i;
      return openMenu('audio', true);
    }
    case 'ep': return (location.hash = '#/watch/' + encodeURIComponent(b.dataset.id));
    case 'mark': return markPref(b.dataset.v);
  }
}

function menuItem(act, val, label, on) {
  return `<button class="p-item ${on ? 'on' : ''}" data-act="${act}" data-v="${esc(val)}">${on ? ICON.check : '<i></i>'}<span>${esc(label)}</span></button>`;
}

function openMenu(kind, refresh = false) {
  const m = $('.p-menu', P.el);
  if (!refresh && P.menu === kind && !m.hidden) return closeMenu();
  P.menu = kind;
  const v = P.v;
  let html = '';
  if (kind === 'speed') {
    html = '<h4>Velocidad</h4>' + [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => menuItem('speed', s, s === 1 ? 'Normal' : `${s}×`, v.playbackRate === s)).join('');
  } else if (kind === 'subs') {
    html = '<h4>Subtítulos</h4>' + menuItem('sub', -1, 'Desactivados', P.subIdx === -1) +
      P.f.subs.map((s, i) => menuItem('sub', i, (s.lang ? s.lang.toUpperCase() + ' · ' : '') + s.name, P.subIdx === i)).join('') +
      (P.mkv?.subTracks || []).map((s) => menuItem('esub', s.num, [langName(s.lang) || 'Integrado', s.name, s.forced ? 'forzados' : ''].filter(Boolean).join(' · '), P.subIdx === 'e' + s.num)).join('') +
      menuItem('sub-file', 0, 'Cargar archivo desde mi Mac…', P.subIdx === 'local') +
      (P.cues.length ? `<h4>Sincronizar</h4><div class="p-row"><button data-act="sub-off" data-v="-0.5" title="Mostrar antes">−0.5 s</button><b>${P.subOffset > 0 ? '+' : ''}${P.subOffset.toFixed(1)} s</b><button data-act="sub-off" data-v="0.5" title="Mostrar después">+0.5 s</button></div>` : '') +
      `<h4>Tamaño</h4><div class="p-row"><button data-act="sub-size" data-v="-10">A−</button><b>${S.settings.subSize}%</b><button data-act="sub-size" data-v="10">A+</button></div>`;
    if (!P.f.subs.length && !P.mkv?.subTracks?.length) html += '<p class="p-hint">No encontré subtítulos dentro del video ni archivos .srt/.vtt junto a él en Drive.</p>';
  } else if (kind === 'audio' && P.mkv) {
    html = '<h4>Audio</h4>' + P.mkv.audioTracks.map((a) => menuItem('mkv-audio', a.num, [langName(a.lang) || `Pista ${a.num}`, a.name, a.codec].filter(Boolean).join(' · '), a.active)).join('');
    if (P.mkv.audioProblems?.length) html += `<p class="p-hint">Si una pista no suena, es porque este navegador no reproduce ${[...new Set(P.mkv.audioProblems)].join(' / ')}.</p>`;
  } else if (kind === 'audio') {
    html = '<h4>Audio</h4>';
    for (let i = 0; i < (v.audioTracks?.length || 0); i++) {
      const t = v.audioTracks[i];
      html += menuItem('audio', i, t.label || t.language || `Pista ${i + 1}`, t.enabled);
    }
  } else if (kind === 'eps') {
    const eps = P.show.episodes.filter((e) => e.season === P.f.season);
    html = `<h4>${P.f.season === 0 ? 'Especiales' : 'Temporada ' + P.f.season}</h4><div class="p-eps">` +
      eps.map((e) => `<button class="p-ep ${e.id === P.f.id ? 'on' : ''}" data-act="ep" data-id="${esc(e.id)}"><span>${e.episode}. ${esc(epInfo(P.show, e).title)}</span>${prog(e.id)?.watched ? ICON.check : ''}</button>`).join('') + '</div>';
  } else if (kind === 'intro') {
    const pr = prefs();
    const t = fmtTime(v.currentTime);
    html = '<h4>Intro y créditos</h4><p class="p-hint">Pausá en el momento exacto y marcá. Se guarda para toda la serie.</p>' +
      menuItem('mark', 'introStart', `La intro empieza aquí (${t})`) +
      menuItem('mark', 'introEnd', `La intro termina aquí (${t})`) +
      menuItem('mark', 'credits', `Los créditos empiezan aquí (${t})`) +
      `<p class="p-hint">Intro: ${pr.introEnd != null ? `${fmtTime(pr.introStart || 0)}–${fmtTime(pr.introEnd)}` : 'sin marcar'} · Créditos: ${pr.creditsFromEnd != null ? `últimos ${Math.round(pr.creditsFromEnd)} s` : `predeterminado (${S.settings.creditsSec} s)`}</p>` +
      menuItem('mark', 'clear', 'Borrar marcas de esta serie');
  }
  m.innerHTML = html;
  m.hidden = false;
  showControls();
}
function closeMenu() {
  if (!P) return;
  const m = $('.p-menu', P.el);
  m.hidden = true;
  P.menu = null;
}

function markPref(kind) {
  const key = P.show.key;
  const pr = { ...(S.showPrefs[key] || {}) };
  const t = P.v.currentTime, d = P.v.duration;
  if (kind === 'introStart') {
    pr.introStart = t;
    if (pr.introEnd != null && pr.introEnd <= t) delete pr.introEnd;
    toast('Inicio marcado. Ahora marcá dónde termina la intro.');
  } else if (kind === 'introEnd') {
    if (pr.introStart == null || pr.introStart >= t) pr.introStart = 0;
    pr.introEnd = t;
    toast('Intro guardada para toda la serie.');
  } else if (kind === 'credits') {
    pr.creditsFromEnd = Math.max(0, d - t);
    P.nextShown = false;
    toast('Créditos guardados para toda la serie.');
  } else if (kind === 'clear') {
    delete pr.introStart; delete pr.introEnd; delete pr.creditsFromEnd;
    toast('Marcas borradas.');
  }
  pr.updatedAt = Date.now();
  S.showPrefs[key] = pr;
  store.set('showPrefs', S.showPrefs);
  scheduleSync(3000);
  updateSeekUI();
  openMenu('intro', true);
}

// ---------- Subtítulos ----------
function decodeText(buf) {
  let t = new TextDecoder('utf-8').decode(buf);
  if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf);
  return t.replace(/^\uFEFF/, '');
}
function parseSubs(text) {
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);
  const re = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/;
  const sec = (h, m, s, ms) => (h ? Number(h) : 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
  const cues = [];
  for (const b of blocks) {
    const lines = b.split('\n');
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) continue;
    const m = re.exec(lines[i]);
    const txt = lines.slice(i + 1).join('\n').trim();
    if (txt) cues.push({ start: sec(m[1], m[2], m[3], m[4]), end: sec(m[5], m[6], m[7], m[8]), text: txt });
  }
  return cues.sort((a, b) => a.start - b.start);
}
async function selectSub(i) {
  if (i < 0) { P.cues = []; P.subIdx = -1; P.lastCue = null; return; }
  const s = P.f.subs[i];
  if (!s) return;
  const fileId = P.f.id;
  try {
    const r = await drive(`files/${s.id}`, { alt: 'media', supportsAllDrives: true }, { raw: true });
    const cues = parseSubs(decodeText(await r.arrayBuffer()));
    if (!P || P.f.id !== fileId) return;
    P.cues = cues;
    P.subIdx = i;
    P.subOffset = 0;
    P.lastCue = null;
  } catch (e) { toast('No pude cargar los subtítulos: ' + e.message); }
}
function fmtCue(line) {
  return esc(line.replace(/\{\\[^}]*\}/g, ''))
    .replace(/&lt;(\/?)(i|b|u)&gt;/gi, '<$1$2>')
    .replace(/&lt;\/?font[^&]*&gt;/gi, '');
}
function subLoop() {
  if (!P) return;
  let txt = '';
  if (P.cues.length) {
    const t = P.v.currentTime - P.subOffset;
    for (const c of P.cues) {
      if (c.start > t) break;
      if (t <= c.end) txt += (txt ? '\n' : '') + c.text;
    }
  }
  if (txt !== P.lastCue) {
    P.lastCue = txt;
    P.subEl.innerHTML = txt ? txt.split('\n').map((l) => `<span>${fmtCue(l)}</span>`).join('<br>') : '';
  }
  P.raf = requestAnimationFrame(subLoop);
}
function applySubSize() {
  if (P) P.subEl.style.setProperty('--sub-scale', S.settings.subSize / 100);
}

// ---------- Errores y audio ----------
function onVideoError() {
  if (!P) return;
  const { v, f } = P;
  const ext = (f.name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  const code = v.error?.code;
  let why = 'El navegador no pudo reproducir este archivo.';
  if (code === 4 || code === 3 || ['avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'm2ts'].includes(ext)) {
    why = `El formato o códec de este archivo (${ext.toUpperCase()}) no es compatible con el navegador${P.mkv ? ` (video ${P.mkv.videoCodecName || '?'}, audio ${P.mkv.audioCodecName || 'ninguno'})` : ''}.`;
  } else if (code === 2) {
    why = 'Hubo un problema de red o de sesión con Google Drive.';
  }
  showPlayerError(why);
}
function checkAudio() {
  if (!P || P.audioChecked) return;
  P.audioChecked = true;
  setTimeout(() => {
    if (!P || P.v.paused) return;
    const v = P.v;
    if (!P.mkv && v.videoWidth === 0 && v.currentTime > 2) {
      showPlayerError('Se escucha el audio pero el navegador no puede mostrar la imagen de este archivo (códec de video no compatible).');
      return;
    }
    if (!v.muted && !P.mkv && typeof v.webkitAudioDecodedByteCount === 'number' && v.currentTime > 2 && v.webkitAudioDecodedByteCount === 0) {
      toast('Este video parece no tener audio compatible (probablemente AC3/DTS). Probá en Safari o convertilo con HandBrake.', 9000);
    }
  }, 4000);
}

// ---------- Teclado y teclas multimedia ----------
function onKey(e) {
  if (!P || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input[type=text], input:not([type]), textarea')) return;
  const v = P.v;
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let handled = true;
  switch (e.key) {
    case ' ': case 'k': case 'K': togglePlay(); break;
    case 'ArrowLeft': case 'j': case 'J': seekBy(-10); break;
    case 'ArrowRight': case 'l': case 'L': seekBy(10); break;
    case 'ArrowUp': setVol(v.volume + 0.05); break;
    case 'ArrowDown': setVol(v.volume - 0.05); break;
    case 'm': case 'M': v.muted = !v.muted; break;
    case 'f': case 'F': toggleFS(); break;
    case 'c': case 'C':
      if (P.subIdx === -1 && P.f.subs.length) selectSub(Math.max(0, P.f.subs.findIndex((s) => s.lang === S.settings.subLang)));
      else if (P.subIdx === -1 && P.mkv?.subTracks?.length) selectEmbeddedSub((P.mkv.subTracks.find((x) => subLangMatch(x.lang)) || P.mkv.subTracks[0]).num);
      else selectSub(-1);
      break;
    case 'n': case 'N': goNext(); break;
    case 's': case 'S': if (P.skipTo) v.currentTime = P.skipTo; break;
    case '>': case '.': setSpeed(speeds[Math.min(speeds.length - 1, speeds.indexOf(v.playbackRate) + 1)] || 1); break;
    case '<': case ',': setSpeed(speeds[Math.max(0, speeds.indexOf(v.playbackRate) - 1)] || 1); break;
    case 'Escape':
      if (!$('.p-menu', P.el).hidden) closeMenu();
      else if (!fsElement()) leavePlayer();
      break;
    default: handled = false;
  }
  if (handled) { e.preventDefault(); showControls(); }
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const { isEp, f, show, view } = P;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: isEp ? `${epLabel(f)} · ${epInfo(show, f).title}` : view.title,
      artist: isEp ? view.title : APP,
      artwork: view.poster ? [{ src: view.poster, sizes: '342x513', type: 'image/jpeg' }] : [],
    });
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => P?.v.play());
    ms.setActionHandler('pause', () => P?.v.pause());
    ms.setActionHandler('seekbackward', () => P && seekBy(-10));
    ms.setActionHandler('seekforward', () => P && seekBy(10));
    ms.setActionHandler('nexttrack', P.next ? () => goNext() : null);
    ms.setActionHandler('previoustrack', P.prev ? () => (location.hash = '#/watch/' + encodeURIComponent(P.prev.id)) : null);
  } catch { /* opcional */ }
}

function closePlayer() {
  if (!P) return;
  saveProgress(true);
  cancelAnimationFrame(P.raf);
  clearTimeout(P.hideT);
  clearTimeout(P.countdownT);
  document.removeEventListener('keydown', onKey);
  try { P.mkv?.destroy(); } catch { /* nada */ }
  try { P.v.pause(); P.v.removeAttribute('src'); P.v.load(); } catch { /* nada */ }
  P = null;
  document.title = APP;
  $('#player-root').innerHTML = '';
  if (!location.hash.startsWith('#/watch/')) {
    $('#player-root').hidden = true;
    document.body.classList.remove('watching');
    if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
  }
}

// ============================================================
//  Arranque
// ============================================================
async function afterLogin() {
  try {
    if (!S.user) {
      const a = await drive('about', { fields: 'user(displayName,emailAddress,photoLink)' });
      S.user = a.user;
      store.set('user', S.user);
    }
    route();
    const r = await pullSync().catch((e) => { console.warn('sync', e); return {}; });
    if (S.settings.libraries.length && (r.libsChanged || !S.lib.scannedAt || Date.now() - S.lib.scannedAt > 6 * 3600e3)) {
      scanLibraries();
    } else {
      if (r.changed && !P) route();
      if (C.TMDB_API_KEY) fetchAllMeta().then(() => { if (!P) route(); });
    }
  } catch (e) {
    console.error(e);
    toast(e.message, 6000);
  }
}

async function init() {
  consumeRedirectToken();
  window.addEventListener('hashchange', route);
  if (location.protocol === 'file:') {
    return renderMessage('Abrilo con el lanzador', '<p>Para funcionar, Butaca necesita abrirse desde <code>http://localhost:8080</code>. Hacé doble clic en <code>Abrir Butaca.command</code>.</p>');
  }
  if (!C.GOOGLE_CLIENT_ID || C.GOOGLE_CLIENT_ID.includes('PEGA_AQUI')) return renderSetupNeeded();
  try {
    await setupSW();
    if (!isStandalone()) await loadGIS();
    else loadGIS().catch(() => {});
  } catch (e) {
    return renderMessage('No se pudo arrancar', `<p>${esc(e.message)}</p>`);
  }
  buildIndex();
  if (!store.get('signedIn')) return renderLogin();
  route();
  if (tokenValid()) afterLogin();
  else showBanner('Para continuar, renová tu sesión de Google.', 'Continuar', () => requestToken('').then(afterLogin).catch(() => {}));

  window.addEventListener('focus', () => {
    if (!P && tokenValid() && Date.now() - S.lastPull > 60000) {
      pullSync().then((r) => { if (r.changed && !P) route(); }).catch(() => {});
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && tokenValid()) { saveProgress(true); pushSync().catch(() => {}); }
  });
}

document.addEventListener('DOMContentLoaded', init);
