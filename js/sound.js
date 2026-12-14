// Ljud, syntetiserade direkt i webbläsaren (inga ljudfiler).
// Mobiler kräver ett tryck innan ljud får spelas: anropa unlockAudio() vid ett tryck.

let ctx = null;
let master = null;

function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
  }
  return ctx;
}

export function unlockAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}  // iPhone: spela även i tyst läge
  try {
    if (!ensureCtx()) return;
    if (ctx.state !== 'running') ctx.resume();
    // tom buffert "låser upp" ljudet på äldre iPhones
    const b = ctx.createBuffer(1, 1, 22050);
    const s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);
  } catch {}
}

export const audioReady = () => !!ctx && ctx.state === 'running';

function now() { return ctx.currentTime + 0.02; }

function tone({ f, t, dur, type = 'sine', vol = 0.3, attack = 0.005, glideTo = null, dest = master }) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function bell(f, t, dur = 1.1, vol = 0.32) {
  [[1, 1], [2.76, 0.32], [5.4, 0.12]].forEach(([m, v], i) =>
    tone({ f: f * m, t, dur: dur / (i + 1), vol: vol * v }));
}

/** Rätt svar: ett glatt pling i två toner. */
export function pling() {
  if (!audioReady()) return;
  const t = now();
  bell(1318.5, t);
  bell(1975.5, t + 0.12, 1.3);
}

/** Ett snällare plingtöse för "nästan rätt". */
export function plong() {
  if (!audioReady()) return;
  const t = now();
  bell(880, t, 0.9, 0.28);
  bell(1108.7, t + 0.14, 1.0, 0.24);
}

/** Neutralt "ding" (ditt eget hem). */
export function ding() {
  if (!audioReady()) return;
  bell(1046.5, now(), 1.4, 0.3);
}

function wah(f, t, d, vibrato) {
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(f * 1.03, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
  if (vibrato) {
    const lfo = ctx.createOscillator();
    const lg = ctx.createGain();
    lfo.frequency.value = 5.5;
    lg.gain.value = f * 0.035;
    lfo.connect(lg).connect(o.frequency);
    lfo.start(t); lfo.stop(t + d);
    o.frequency.exponentialRampToValueAtTime(f * 0.82, t + d);
  }
  const flt = ctx.createBiquadFilter();
  flt.type = 'lowpass';
  flt.Q.value = 7;
  flt.frequency.setValueAtTime(350, t);
  flt.frequency.linearRampToValueAtTime(1500, t + 0.13);
  flt.frequency.linearRampToValueAtTime(600, t + d);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + 0.04);
  g.gain.setValueAtTime(0.32, t + Math.max(0.05, d - 0.1));
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(flt).connect(g).connect(master);
  o.start(t);
  o.stop(t + d + 0.05);
}

/** Fel svar: en sorglig trombon, wah wah wah waaaah. */
export function buu() {
  if (!audioReady()) return;
  const t = now();
  wah(293.7, t, 0.36);
  wah(277.2, t + 0.42, 0.36);
  wah(261.6, t + 0.84, 0.36);
  wah(246.9, t + 1.26, 1.4, true);
}

function noiseBuffer(sec = 1) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

/** Trumvirvel (sek) som växer, avslutas med en cymbal. */
export function drumroll(sec = 3) {
  if (!audioReady()) return;
  const t0 = now();
  const buf = noiseBuffer(0.2);
  const hits = Math.floor(sec * 22);
  for (let i = 0; i < hits; i++) {
    const t = t0 + i / 22 + (Math.random() - 0.5) * 0.006;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8;
    const g = ctx.createGain();
    const v = 0.05 + 0.35 * (i / hits) ** 1.6;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    s.connect(bp).connect(g).connect(master);
    s.start(t); s.stop(t + 0.1);
  }
  // cymbal
  const tc = t0 + sec;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(2.5);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 5000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.5, tc);
  g.gain.exponentialRampToValueAtTime(0.0001, tc + 2.2);
  s.connect(hp).connect(g).connect(master);
  s.start(tc); s.stop(tc + 2.5);
}

/** Fanfar för vinnaren. */
export function fanfare() {
  if (!audioReady()) return;
  const t = now();
  const brass = (f, at, d) => {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass'; flt.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.16, at + 0.03);
    g.gain.setValueAtTime(0.16, at + d - 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, at + d);
    o.connect(flt).connect(g).connect(master);
    o.start(at); o.stop(at + d + 0.05);
  };
  const C = 523.25, E = 659.25, G = 783.99, C2 = 1046.5;
  brass(G, t, 0.16); brass(G, t + 0.18, 0.16); brass(G, t + 0.36, 0.16);
  brass(C2, t + 0.56, 0.5);
  brass(G, t + 1.1, 0.2); brass(C2, t + 1.32, 1.4);
  [C, E, G].forEach(f => brass(f, t + 1.32, 1.4));
}

/* ------------------------------------------------------------ egna ljud (ljudbanken) */

const pools = { ok: [], part: [], bad: [] };
const lastPick = {};

/** Lägger till en ljudfil (ArrayBuffer) i en grupp: ok, part eller bad. */
export async function addCustomSound(kind, arrayBuffer) {
  if (!pools[kind] || !ensureCtx()) return false;
  try {
    const buf = await ctx.decodeAudioData(arrayBuffer);
    pools[kind].push(buf);
    return true;
  } catch (e) {
    console.warn('Kunde inte läsa en ljudfil', e);
    return false;
  }
}

export const customCount = kind => pools[kind]?.length || 0;

function playBuffer(b) {
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.connect(master);
  s.start(now());
}

/**
 * Reaktionsljud vid rättningen. kind: ok, part, bad, none, skip.
 * Slumpar bland egna ljud i gruppen (aldrig samma två gånger i rad), annars inbyggda ljud.
 */
export function reaction(kind) {
  if (!audioReady()) return;
  const k = kind === 'none' ? 'bad' : kind;
  const pool = pools[k];
  if (pool && pool.length) {
    let i = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && i === lastPick[k]) i = (i + 1) % pool.length;
    lastPick[k] = i;
    playBuffer(pool[i]);
    return;
  }
  ({ ok: pling, part: plong, bad: buu, skip: ding })[k]?.();
}
