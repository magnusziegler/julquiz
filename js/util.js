// Små hjälpfunktioner som delas av alla vyer.

// Låt replaceChildren/append/prepend hoppa över null och false (annars blir det texten "null").
for (const m of ['replaceChildren', 'append', 'prepend']) {
  const orig = Element.prototype[m];
  if (orig && !orig.__jq) {
    const fn = function (...a) { return orig.apply(this, a.filter(x => x != null && x !== false)); };
    fn.__jq = true;
    Element.prototype[m] = fn;
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * Skapar ett element. Text från spelare/Firebase läggs alltid in som textnoder,
 * aldrig som HTML. `html` används bara för egna, statiska ikoner.
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function uid(n = 12) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map(x => 'abcdefghijkmnopqrstuvwxyz23456789'[x % 33]).join('');
}

export function gameCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const a = new Uint8Array(4);
  crypto.getRandomValues(a);
  return [...a].map(x => A[x % A.length]).join('');
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const params = () => new URLSearchParams(location.search);

export const norm = s => String(s || '').trim().toLocaleLowerCase('sv-SE').replace(/\s+/g, ' ');

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || '');
  return (first + last).toUpperCase();
}

const AVATAR_COLORS = ['#9fcbe3', '#8fd47e', '#f28b82', '#f6b44b', '#c7a4e0', '#7fd6c2', '#f7a6c9', '#d9d2a6', '#a9b8c9', '#ffd166'];
export function avatarColor(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function avatar(name, cls = '') {
  return h('span', { class: 'avatar ' + cls, style: { background: avatarColor(name) } }, initials(name));
}

export const fmtPts = n => Math.round(Number(n) || 0).toLocaleString('sv-SE');

export function fmtNum(n) {
  if (n == null || !isFinite(n)) return '–';
  return Number(n).toLocaleString('sv-SE', { maximumFractionDigits: 2 });
}

/** Svenska ordningstal: 1:a, 2:a, 3:e … 21:a, 22:a */
export function ordinal(n) {
  const t = n % 100;
  return n + ((n % 10 === 1 || n % 10 === 2) && t !== 11 && t !== 12 ? ':a' : ':e');
}

export function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/** Sorterar spelare på poäng (högst först) och ger placering med delade platser. */
export function rankPlayers(players) {
  const list = Object.entries(players || {})
    .filter(([, p]) => p && p.name)
    .map(([pid, p]) => ({ pid, name: p.name, score: Number(p.score) || 0, last: p.last || null }));
  list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'sv'));
  let rank = 0, prev = null;
  list.forEach((p, i) => { if (p.score !== prev) rank = i + 1; prev = p.score; p.rank = rank; });
  return list;
}

export const TYPE_LABEL = {
  vbh: 'Vem bor här?',
  mc: 'Flerval',
  tf: 'Sant eller falskt?',
  num: 'Gissa siffran',
  order: 'Rätt ordning',
  text: 'Skriv svaret',
};

/** Förenklar text för jämförelse: små bokstäver, utan accenter/prickar och skiljetecken. */
export const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Levenshtein-avstånd (antal stavfel) mellan två strängar. */
export function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export const pick = arr => arr[Math.floor(Math.random() * arr.length)];

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Läser ett tal skrivet på svenska ("1 974,5") */
export function parseNumber(s) {
  const clean = String(s ?? '').replace(/\s/g, '').replace(/−/g, '-').replace(',', '.');
  if (clean === '' || clean === '-' || clean === '.') return NaN;
  return Number(clean);
}
