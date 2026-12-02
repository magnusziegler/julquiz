// Realtidslagret. Två varianter med samma gränssnitt:
//  - firebase: riktiga spelet, mobilerna kopplar upp sig via Firebase Realtime Database
//  - local:    testläge i en och samma webbläsare (flikar pratar via localStorage)
//
// Gränssnitt: get, set, update, remove, on, ts, now, presence, onConnection

import { firebaseConfig } from '../config.js';

export function hasFirebase() {
  return !!(firebaseConfig && firebaseConfig.databaseURL);
}

/** Läge från adressen: ?local=1 tvingar testläge, annars Firebase om det är inställt. */
export function modeFromUrl(search = location.search) {
  const p = new URLSearchParams(search);
  if (p.get('local') === '1') return 'local';
  return hasFirebase() ? 'firebase' : 'local';
}

export async function openStore(mode = modeFromUrl()) {
  return mode === 'firebase' ? createFirebaseStore() : createLocalStore();
}

// Firebase tål inte undefined – rensa bort det (null betyder "ta bort").
export function clean(v) {
  if (v === undefined) return undefined;
  if (typeof v === 'number' && !isFinite(v)) return null;
  if (Array.isArray(v)) return v.map(x => (x === undefined ? null : clean(x)));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x);
      if (c !== undefined) o[k] = c;
    }
    return o;
  }
  return v;
}

const join = (a, b) => [a, b].filter(Boolean).join('/').replace(/\/+/g, '/');
const split = p => String(p).split('/').filter(Boolean);

/* ---------------------------------------------------------- Firebase */

async function createFirebaseStore() {
  const fb = await import('../vendor/firebase.js');
  const app = fb.initializeApp(firebaseConfig);
  const db = fb.getDatabase(app);
  const r = p => fb.ref(db, p);

  let offset = 0;
  fb.onValue(r('.info/serverTimeOffset'), s => { offset = Number(s.val()) || 0; });

  let connected = false;
  const connCbs = new Set();
  fb.onValue(r('.info/connected'), s => {
    connected = !!s.val();
    connCbs.forEach(cb => cb(connected));
  });

  return {
    mode: 'firebase',
    get: async p => (await fb.get(r(p))).val(),
    set: (p, v) => fb.set(r(p), clean(v) ?? null),
    update: (p, obj) => fb.update(r(p), clean(obj)),
    remove: p => fb.remove(r(p)),
    on: (p, cb) => fb.onValue(r(p), s => cb(s.val()), err => console.warn('Firebase-läsning nekad:', p, err)),
    ts: () => fb.serverTimestamp(),
    now: () => Date.now() + offset,
    /** Sätter p = true så länge den här enheten är uppkopplad. */
    presence(p) {
      const ref = r(p);
      return fb.onValue(r('.info/connected'), s => {
        if (s.val() === true) {
          fb.onDisconnect(ref).remove().then(() => fb.set(ref, true)).catch(() => {});
        }
      });
    },
    onConnection(cb) {
      connCbs.add(cb);
      cb(connected);
      return () => connCbs.delete(cb);
    },
  };
}

/* ---------------------------------------------------------- Testläge */

const LOCAL_KEY = 'julquiz_localdb';
const TS = '__ts__';

function createLocalStore() {
  const read = () => {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || {}; } catch { return {}; }
  };
  let root = read();
  const subs = new Set();

  const getAt = (obj, path) => {
    let o = obj;
    for (const k of split(path)) {
      if (o == null || typeof o !== 'object') return null;
      o = o[k];
    }
    return o === undefined ? null : o;
  };
  const setAt = (obj, path, val) => {
    const parts = split(path);
    if (!parts.length) return;
    let o = obj;
    const trail = [];
    for (const k of parts.slice(0, -1)) {
      if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
      trail.push([o, k]);
      o = o[k];
    }
    const last = parts[parts.length - 1];
    if (val == null) delete o[last];
    else o[last] = val;
    // rensa tomma föräldrar, som Firebase gör
    for (let i = trail.length - 1; i >= 0; i--) {
      const [parent, key] = trail[i];
      if (parent[key] && typeof parent[key] === 'object' && !Object.keys(parent[key]).length) delete parent[key];
    }
  };
  const resolveTs = v => {
    if (v && typeof v === 'object') {
      if (v[TS]) return Date.now();
      if (Array.isArray(v)) return v.map(resolveTs);
      const o = {};
      for (const [k, x] of Object.entries(v)) o[k] = resolveTs(x);
      return o;
    }
    return v;
  };
  const copy = v => (v == null ? null : JSON.parse(JSON.stringify(v)));

  function notify() {
    for (const s of subs) {
      const v = getAt(root, s.path);
      const j = JSON.stringify(v);
      if (j !== s.last) {
        s.last = j;
        try { s.cb(copy(v)); } catch (e) { console.error(e); }
      }
    }
  }
  function commit() {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(root));
    notify();
  }
  window.addEventListener('storage', e => {
    if (e.key === LOCAL_KEY) { root = read(); notify(); }
  });

  const api = {
    mode: 'local',
    get: async p => { root = read(); return copy(getAt(root, p)); },
    set: async (p, v) => { root = read(); setAt(root, p, resolveTs(clean(v))); commit(); },
    update: async (p, obj) => {
      root = read();
      for (const [k, v] of Object.entries(clean(obj))) setAt(root, join(p, k), resolveTs(v));
      commit();
    },
    remove: async p => { root = read(); setAt(root, p, null); commit(); },
    on(p, cb) {
      const s = { path: p, cb, last: undefined };
      subs.add(s);
      setTimeout(() => {
        if (!subs.has(s)) return;
        const v = getAt(root, p);
        s.last = JSON.stringify(v);
        cb(copy(v));
      }, 0);
      return () => subs.delete(s);
    },
    ts: () => ({ [TS]: true }),
    now: () => Date.now(),
    presence(p) {
      api.set(p, true);
      const off = () => api.remove(p);
      window.addEventListener('pagehide', off);
      return () => window.removeEventListener('pagehide', off);
    },
    onConnection(cb) { cb(true); return () => {}; },
  };
  return api;
}

/** Tömmer testlägets data (används från startsidan). */
export function clearLocalData() {
  localStorage.removeItem(LOCAL_KEY);
}
