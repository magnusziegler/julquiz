// Mobilen: gå med via QR-koden, välj namn, ta en julselfie och svara.
// Rätta svar och poäng visas först vid rättningen i slutet.

import { $, h, params, uid, norm, rankPlayers, fmtPts, fmtClock, fmtNum, ordinal, TYPE_LABEL, avatar, parseNumber, pick } from './util.js';
import { openStore, modeFromUrl } from './store.js';
import { houseIcon, confetti, renderMosaic } from './visuals.js';
import { unlockAudio, audioReady, ding, fanfare, drumroll, reaction, addCustomSound } from './sound.js';
import { getImage, imageURL } from './idb.js';
import { FILTERS, startCamera, stopCamera, snap, drawFilter, drawGuide } from './selfie.js';

const P = params();
const mode = modeFromUrl();
const app = $('#app');
// I testläget är varje flik en egen "mobil", därför sessionStorage där.
const mem = mode === 'local' ? sessionStorage : localStorage;

let code = (P.get('g') || '').toUpperCase().replace(/[^A-Z]/g, '');
let store, base, pid = null;
let meta, state = null, players = {};
let screenKey = null, view = null, presenceOff = null;
let kickedNotice = false;
let selfieState = 'unknown', selfieCheckedFor = null;

if (mode === 'local') document.body.prepend(h('div', { class: 'banner-local' }, 'Testläge – fungerar bara på den här datorn'));

// Varje tryck låser upp ljudet (mobiler kräver det)
document.addEventListener('pointerdown', () => unlockAudio(), { passive: true });

if (!code) codeEntry(); else start();

/* ------------------------------------------------------------ humor */

const LINES = {
  ok: ['Klockrent!', 'Snyggt!', 'Sherlock, är det du?', 'Pang på rödbetan!', 'Ödmjukt men rätt.', 'Tomten är stolt.', 'Hjärnan i julform!'],
  okVbh: ['Du har varit där, va?', 'Inredningsdetektiv!', 'Du känner igen soffan, va?'],
  part: ['Nästan!', 'Varmt, varmt…', 'Nära skjuter ingen hare', 'Halvvägs till himlen'],
  bad: ['Aj aj aj…', 'Inte ens nära.', 'Pinsamt…', 'Det där pratar vi aldrig om igen.', 'Nej. Bara nej.', 'Det var… modigt.', 'Tomten ruskar på huvudet.', 'Granen tappade en kula.'],
  none: ['Du svarade inte. Somnade du?', 'Tystnad är också ett svar. Fel svar.', 'Glögg-paus?'],
  skip: ['Ditt hem! Hoppas pokerfacet höll.', 'Ditt hem! Ingen märkte något… va?'],
};

/* ------------------------------------------------------------ kod */

function codeEntry(err) {
  const input = h('input', { class: 'code-input', maxlength: 4, autocapitalize: 'characters', autocomplete: 'off', placeholder: 'ABCD', inputmode: 'text' });
  const go = () => {
    const c = input.value.toUpperCase().replace(/[^A-Z]/g, '');
    if (c.length === 4) { const u = new URL(location.href); u.searchParams.set('g', c); location.href = u.href; }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  app.replaceChildren(h('div', { class: 'ph center' },
    houseIcon(110),
    h('h1', { class: 'chalk ph-title' }, 'Julquiz'),
    err ? h('p', { class: 'err' }, err) : h('p', { class: 'muted' }, 'Skriv koden som Ida visar'),
    input,
    h('button', { class: 'pill big-pill primary', onclick: go }, 'Gå med')));
  input.focus();
}

/* ------------------------------------------------------------ start */

async function start() {
  app.replaceChildren(h('div', { class: 'ph center' }, houseIcon(110), h('p', { class: 'muted' }, 'Ansluter…')));
  try {
    store = await openStore(mode);
  } catch (e) {
    app.replaceChildren(h('div', { class: 'ph center' }, h('p', { class: 'err' }, 'Kunde inte ansluta. Kolla nätet och ladda om sidan.')));
    return;
  }
  base = 'games/' + code;
  pid = mem.getItem('julquiz_pid_' + code);

  let metaLoaded = false;
  store.on(base + '/meta', v => {
    meta = v;
    metaLoaded = true;
    if (!v) { codeEntry(`Hittar inget quiz med koden ${code}.`); return; }
    loadSounds(v.sounds);
    render();
  });
  store.on(base + '/state', v => { state = v; render(); });
  store.on(base + '/players', v => {
    players = v || {};
    if (pid && !players[pid] && Object.keys(players).length && state) {
      // Borttagen av programledaren (eller spelet omstartat)
      mem.removeItem('julquiz_pid_' + code);
      presenceOff?.(); presenceOff = null;
      pid = null;
      kickedNotice = true;
    }
    if (pid && players[pid]) {
      if (!presenceOff) presenceOff = store.presence(`${base}/online/${pid}`);
      checkSelfie();
    }
    render(true);
  });
  setTimeout(() => { if (!metaLoaded) { const m = app.querySelector('.muted'); if (m) m.textContent = 'Det tar tid att ansluta… Kolla nätet.'; } }, 6000);
  (function loop() { view?.tick?.(); checkIntro(); requestAnimationFrame(loop); })();
}

function me() { return pid ? players[pid] : null; }

/* ---------- mobilläget: allt som annars visas på storskärmen ---------- */

const isPhone = () => state?.view === 'phone';
const lookHint = () => (isPhone() ? 'Rätt svar kommer snart…' : 'Titta på storskärmen…');

const mediaCache = new Map();
function mediaURL(id) {
  if (!mediaCache.has(id)) {
    mediaCache.set(id, mode === 'local'
      ? imageURL(id).catch(() => null)
      : store.get(`${base}/qlog/media/${id}`)
        .then(d => {
          const ok = typeof d === 'string' && d.startsWith('data:image/');
          if (!ok) mediaCache.delete(id); // inte uppladdad än – försök igen nästa gång
          return ok ? d : null;
        })
        .catch(() => { mediaCache.delete(id); return null; }));
  }
  return mediaCache.get(id);
}
const mediaList = pub => (pub.type === 'vbh' ? (pub.images || []) : pub.image ? [pub.image] : []);
const prefetch = pub => mediaList(pub || {}).forEach(im => mediaURL(im.id));

/** Bilderna för en fråga, som svepbara bilder i mobilen. */
function mediaBlock(pub, overlay = null) {
  const ims = mediaList(pub);
  if (!ims.length) return null;
  const W = Math.min(window.innerWidth, 480) - 36;
  const H = Math.round(Math.min(W * (pub.type === 'vbh' ? 0.95 : 0.6), window.innerHeight * (pub.type === 'vbh' ? 0.4 : 0.27)));
  const track = h('div', { class: 'ph-media-track' });
  for (const im of ims) {
    track.append(h('div', { class: 'ph-slide', style: { width: W + 'px', height: H + 'px' } },
      renderMosaic([im], W, H, mediaURL, { gap: 0, stagger: false, noteScale: 0.6 })));
  }
  const chip = ims.length > 1 ? h('span', { class: 'ph-count' }, `1/${ims.length} · svep ›`) : null;
  if (chip) {
    track.addEventListener('scroll', () => {
      const i = Math.round(track.scrollLeft / (W + 10));
      chip.textContent = `${i + 1}/${ims.length}` + (i + 1 < ims.length ? ' · svep ›' : '');
    }, { passive: true });
  }
  return h('div', { class: 'ph-media' }, h('div', { class: 'ph-media-frame', style: { height: H + 'px' } }, track, overlay, chip));
}

let selfiesCache = null;
async function loadSelfies() {
  if (!selfiesCache) selfiesCache = (await store.get(`${base}/selfies`).catch(() => null)) || {};
  return selfiesCache;
}
function faceOf(p, sf, cls) {
  const src = sf?.[p.pid];
  if (src && /^data:image\/(jpeg|png|webp);base64,/.test(src)) return h('img', { class: 'face ' + cls, src, alt: '' });
  return avatar(p.name, 'face ' + cls);
}

// Egna ljud från Idas ljudbank. I testläget läses filerna direkt från webbläsarens lagring.
let soundsLoaded = false;
async function loadSounds(list) {
  if (soundsLoaded || !list) return;
  soundsLoaded = true;
  for (const [sid, s] of Object.entries(list)) {
    try {
      let ab = null;
      if (s?.d && /^data:(audio\/|application\/octet-stream)/.test(s.d)) ab = await (await fetch(s.d)).arrayBuffer();
      else if (mode === 'local') { const rec = await getImage(sid); if (rec?.blob) ab = await rec.blob.arrayBuffer(); }
      if (ab) await addCustomSound(s.k, ab);
    } catch (e) { console.warn('Ljud kunde inte laddas', e); }
  }
}

function myRank() {
  const r = rankPlayers(players);
  const i = r.findIndex(p => p.pid === pid);
  return i >= 0 ? { rank: r[i].rank, of: r.length, list: r, idx: i } : null;
}

const selfieKey = () => 'julquiz_selfie_' + code + '_' + pid;
async function checkSelfie() {
  if (selfieCheckedFor === pid) return;
  selfieCheckedFor = pid;
  if (mem.getItem(selfieKey())) { selfieState = 'done'; return; }
  try {
    const v = await store.get(`${base}/selfies/${pid}`);
    selfieState = v ? 'done' : 'need';
    if (v) { try { mem.setItem(selfieKey(), v); } catch {} }
  } catch { selfieState = 'done'; }
  render();
}

/* ------------------------------------------------------------ vyval */

function keyFor() {
  if (!meta || !state) return 'wait';
  if (!pid || !players[pid]) return 'join';
  const s = state;
  const v = '@' + (s.view || 'tv');
  switch (s.phase) {
    case 'lobby': return (selfieState === 'need' ? 'selfie' : 'lobby') + v;
    case 'question': return (store.now() < s.startAt ? 'intro' : 'q') + s.q + ':' + s.startAt + v;
    case 'closed': return 'q' + s.q + ':' + s.startAt + v;
    case 'gradeintro': return 'gradeintro' + v;
    case 'review': return 'review' + s.q + v;
    case 'reveal': return 'reveal' + s.q + v;
    case 'graded': return 'graded' + v;
    case 'final': return 'final' + v;
    case 'gallery': return (s.view === 'phone' ? 'gallery' : 'final') + v;
  }
  return 'wait';
}

function render(fromPlayers = false) {
  const key = keyFor();
  if (key !== screenKey) {
    screenKey = key;
    view?.destroy?.();
    const k = key.split('@')[0].replace(/[\d:]+$/, '');
    const fn = { wait: waitView, join: joinView, selfie: selfieView, lobby: lobbyView, intro: introView, q: questionView, gradeintro: gradeIntroView, review: reviewView, reveal: revealView, graded: gradedView, final: finalView, gallery: galleryView }[k] || waitView;
    view = fn();
    app.replaceChildren(view.el);
    window.scrollTo(0, 0);
  } else {
    view?.update?.(fromPlayers);
  }
}

function checkIntro() {
  if (state?.phase === 'question' && screenKey?.startsWith('intro') && store.now() >= state.startAt) render();
}

function foot(text) { return h('div', { class: 'ph-foot' }, text); }

function soundButton() {
  const b = h('button', { class: 'pill sound-btn', onclick: () => { unlockAudio(); setTimeout(() => { ding(); b.hidden = true; }, 60); } }, '🔊 Slå på ljudet');
  b.hidden = audioReady();
  return b;
}

/* ------------------------------------------------------------ vänta / gå med */

function waitView() {
  return { el: h('div', { class: 'ph center' }, houseIcon(110), h('p', { class: 'muted' }, 'Ansluter…')) };
}

function joinView() {
  const roster = (meta.roster || []).filter(Boolean);
  const list = h('div', { class: 'name-list' });
  const search = roster.length > 10 ? h('input', { class: 'search', type: 'search', placeholder: 'Sök ditt namn', oninput: () => fill() }) : null;
  const custom = h('input', { type: 'text', maxlength: 24, placeholder: 'Ditt namn', class: 'name-input' });
  const err = h('p', { class: 'err', hidden: true });

  function takenBy(name) {
    return Object.entries(players).find(([, p]) => p && norm(p.name) === norm(name))?.[0] || null;
  }
  function fill() {
    const f = norm(search?.value || '');
    list.replaceChildren(...roster.filter(n => !f || norm(n).includes(f)).map(n => {
      const owner = takenBy(n);
      return h('button', { class: 'pill name-pill' + (owner ? ' taken' : ''), onclick: () => pickName(n, owner) },
        avatar(n), h('span', { class: 'nm' }, n), owner ? h('small', {}, 'med') : null);
    }));
  }
  async function pickName(name, owner) {
    if (owner) {
      if (!confirm(`${name} är redan med, kanske på en annan mobil. Är det du? Då fortsätter du som ${name} här.`)) return;
      return join(name, owner);
    }
    return join(name);
  }
  async function joinCustom() {
    const name = custom.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { err.textContent = 'Skriv ditt namn.'; err.hidden = false; return; }
    if (takenBy(name)) { err.textContent = 'Det namnet är redan taget. Lägg till en bokstav från efternamnet.'; err.hidden = false; return; }
    return join(name);
  }
  custom.addEventListener('keydown', e => { if (e.key === 'Enter') joinCustom(); });
  fill();

  const el = h('div', { class: 'ph' },
    h('div', { class: 'join-head' }, houseIcon(76), h('div', {}, h('div', { class: 'muted small' }, meta.title || 'Julquiz'), h('h1', {}, 'Vem är du?'))),
    kickedNotice ? h('p', { class: 'err' }, 'Du är inte med i spelet längre. Välj ditt namn igen.') : null,
    search, list,
    h('details', { class: 'not-listed', open: !roster.length },
      h('summary', {}, roster.length ? 'Jag finns inte med på listan' : 'Skriv ditt namn'),
      h('div', { class: 'row' }, custom, h('button', { class: 'pill primary small-pill', onclick: joinCustom }, 'Gå med')), err),
  );
  return { el, update: () => fill() };
}

async function join(name, existingPid) {
  const id = existingPid || uid();
  try {
    if (!existingPid) await store.set(`${base}/players/${id}`, { name, joinedAt: store.ts(), score: 0 });
  } catch (e) {
    alert('Kunde inte gå med: ' + (e.message || e));
    return;
  }
  mem.setItem('julquiz_pid_' + code, id);
  pid = id;
  kickedNotice = false;
  presenceOff?.();
  presenceOff = store.presence(`${base}/online/${id}`);
  selfieCheckedFor = null;
  selfieState = existingPid ? 'unknown' : 'need';
  if (existingPid) checkSelfie(); else selfieCheckedFor = id;
  keepAwake();
  render();
}

let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && pid) keepAwake(); });
document.addEventListener('click', () => { if (pid) keepAwake(); }, { passive: true });

/* ------------------------------------------------------------ selfie */

function selfieView() {
  const video = h('video', { class: 'cam-video', autoplay: true, muted: true, playsinline: true });
  const overlay = h('canvas', { class: 'cam-overlay' });
  const countdown = h('div', { class: 'cam-count chalk' });
  const flash = h('div', { class: 'cam-flash' });
  const shot = h('img', { class: 'cam-shot', alt: '', hidden: true });
  const cam = h('div', { class: 'cam' }, video, overlay, shot, countdown, flash);
  let filter = mem.getItem('julquiz_filter') || 'tomte';
  let stream = null, dataUrl = null, busy = false;

  const chips = h('div', { class: 'filter-chips' });
  const icons = { tomte: '🎅', alv: '🧝', ren: '🦌', gran: '🎄', lucia: '🕯️', ingen: '🙂' };
  function drawChips() {
    chips.replaceChildren(...FILTERS.map(f => h('button', {
      class: 'filter-chip' + (f.id === filter ? ' on' : ''),
      onclick: () => { filter = f.id; mem.setItem('julquiz_filter', filter); drawChips(); drawOverlay(); },
    }, h('span', { class: 'fi' }, icons[f.id] || ''), f.label)));
  }
  function drawOverlay() {
    const r = overlay.getBoundingClientRect();
    const S = Math.round((r.width || 300) * (window.devicePixelRatio || 1));
    overlay.width = overlay.height = S;
    const g = overlay.getContext('2d');
    g.clearRect(0, 0, S, S);
    drawGuide(g, S);
    drawFilter(g, filter, S);
  }

  const actions = h('div', { class: 'cam-actions' });
  const msg = h('p', { class: 'muted small center-t' }, 'Placera ansiktet i ovalen och välj filter.');

  function showLive() {
    shot.hidden = true;
    video.hidden = false;
    overlay.hidden = false;
    chips.hidden = false;
    actions.replaceChildren(h('button', { class: 'pill primary big-pill', onclick: takeShot }, '📸 Ta bilden'));
  }
  async function takeShot() {
    if (busy || !stream) return;
    busy = true;
    for (const n of [3, 2, 1]) { countdown.textContent = n; countdown.classList.remove('go'); void countdown.offsetWidth; countdown.classList.add('go'); await new Promise(r => setTimeout(r, 700)); }
    countdown.textContent = '';
    dataUrl = snap(video, filter, 360);
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    shot.src = dataUrl;
    shot.hidden = false;
    video.hidden = true;
    overlay.hidden = true;
    chips.hidden = true;
    busy = false;
    actions.replaceChildren(
      h('button', { class: 'pill primary big-pill', onclick: useShot }, 'Använd bilden'),
      h('button', { class: 'pill big-pill', onclick: showLive }, 'Ta om'));
  }
  async function useShot() {
    if (!dataUrl) return;
    actions.replaceChildren(h('p', { class: 'muted' }, 'Sparar…'));
    try {
      await store.set(`${base}/selfies/${pid}`, dataUrl);
      try { mem.setItem(selfieKey(), dataUrl); } catch {}
      selfieState = 'done';
      render();
    } catch (e) {
      actions.replaceChildren(h('p', { class: 'err' }, 'Bilden kunde inte sparas. Försök igen.'), h('button', { class: 'pill primary big-pill', onclick: useShot }, 'Försök igen'));
    }
  }
  function skip() {
    try { mem.setItem(selfieKey(), 'skip'); } catch {}
    selfieState = 'done';
    render();
  }
  async function begin() {
    try {
      stream = await startCamera(video);
      drawOverlay();
      showLive();
    } catch (e) {
      cam.classList.add('failed');
      msg.className = 'err center-t';
      msg.textContent = 'Kameran gick inte att starta. Tillåt kameran för den här sidan i webbläsaren och försök igen.';
      actions.replaceChildren(h('button', { class: 'pill primary big-pill', onclick: () => { cam.classList.remove('failed'); msg.className = 'muted small center-t'; msg.textContent = 'Placera ansiktet i ovalen och välj filter.'; begin(); } }, 'Försök igen'));
    }
  }
  drawChips();
  const onResize = () => drawOverlay();
  addEventListener('resize', onResize);
  setTimeout(begin, 50);

  const el = h('div', { class: 'ph selfie' },
    h('h1', { class: 'chalk ph-title small-title' }, 'Ta en julselfie!'),
    msg, cam, chips, actions,
    h('button', { class: 'linkish', onclick: skip }, 'Hoppa över'));
  return { el, destroy: () => { stopCamera(stream); removeEventListener('resize', onResize); } };
}

/* ------------------------------------------------------------ lobby */

function myFace(cls) {
  const sf = pid ? mem.getItem(selfieKey()) : null;
  if (sf && sf.startsWith('data:image/')) return h('img', { class: 'my-face ' + cls, src: sf, alt: '' });
  return avatar(me()?.name || '?', 'big-av ' + cls);
}

function lobbyView() {
  const n = h('span');
  const el = h('div', { class: 'ph center' },
    myFace(''),
    h('h1', { class: 'chalk ph-title' }, 'Du är med!'),
    h('p', { class: 'lead' }, me().name),
    h('p', { class: 'muted' }, isPhone() ? 'Quizzet börjar snart. Allt syns här i mobilen.' : 'Quizzet börjar snart. Titta på storskärmen.'),
    h('p', { class: 'muted small' }, n),
    h('div', { class: 'row' },
      h('button', { class: 'linkish', onclick: () => { selfieState = 'need'; render(); } }, 'Ta om selfien'),
      h('button', { class: 'linkish', onclick: () => { if (confirm('Byta namn? Du går ur och väljer namn igen.')) leave(); } }, 'Fel namn?')));
  const update = () => { n.textContent = `${Object.keys(players).length} spelare är med`; };
  update();
  return { el, update };
}

async function leave() {
  const old = pid;
  presenceOff?.(); presenceOff = null;
  mem.removeItem('julquiz_pid_' + code);
  pid = null;
  await store.update(base, { [`players/${old}`]: null, [`online/${old}`]: null, [`selfies/${old}`]: null });
  render();
}

/* ------------------------------------------------------------ intro */

function introView() {
  const s = state, pub = s.pub || {};
  navigator.vibrate?.(40);
  if (isPhone()) prefetch(pub);
  return {
    el: h('div', { class: 'ph center intro' },
      pub.type === 'vbh' ? houseIcon(120) : null,
      h('div', { class: 'chalk ph-big' }, `Fråga ${s.q + 1}`),
      h('div', { class: 'label-green big-label' }, TYPE_LABEL[pub.type] || ''),
      h('p', { class: 'muted' }, isPhone() ? 'Gör dig redo!' : 'Titta på storskärmen'),
      foot(`Fråga ${s.q + 1} av ${s.total}`)),
  };
}

/* ------------------------------------------------------------ fråga */

const ansKey = () => `julquiz_ans_${code}_${state.q}_${state.startAt}`;

function questionView() {
  const s = state, pub = s.pub || {}, qi = s.q;
  let answered = null;
  try { answered = JSON.parse(mem.getItem(ansKey()) || 'null'); } catch {}

  const bar = h('i');
  const clock = h('span', { class: 'clock' });
  const status = h('p', { class: 'ph-status' });
  const area = h('div', { class: 'ph-answers' });

  // Alla ser exakt samma skärm, även den som bor i hemmet (ingen ska kunna tjuvkika).
  const card = h('div', { class: 'ph-card' + (pub.type === 'vbh' ? ' vbh' : '') },
    h('div', { class: 'label-green' }, `Fråga ${qi + 1}`),
    pub.type === 'vbh'
      ? h('div', { class: 'ph-card-vbh' }, h('div', { class: 'chalk vbh-q' }, 'Vem bor här?'), pub.hint ? h('p', { class: 'hint' }, pub.hint) : null)
      : h('div', { class: 'ph-q' }, pub.text));

  if (isPhone()) card.classList.add('compact');
  const el = h('div', { class: 'ph qphase' + (isPhone() ? ' phone-view' : '') },
    isPhone() ? mediaBlock(pub) : null,
    card,
    h('div', { class: 'ph-time' }, h('span', {}, 'Tid kvar'), h('div', { class: 'timebar' }, bar), clock),
    area, status,
    foot(`Fråga ${qi + 1} av ${s.total}`));

  let pills = [];

  async function submit(v) {
    if (answered != null) return;
    if (state.phase !== 'question' || store.now() > state.endAt + 300) return;
    answered = { v };
    mem.setItem(ansKey(), JSON.stringify(answered));
    navigator.vibrate?.(20);
    paint();
    try {
      await store.set(`${base}/answers/q${qi}/${pid}`, { v, t: store.ts() });
    } catch (e) {
      console.warn(e); // finns redan ett svar (t.ex. från en annan flik) – då gäller det
    }
  }

  function inputBox({ type, placeholder, unit, parse }) {
    const input = h('input', { class: type === 'num' ? 'num-input' : 'text-input', type: 'text', inputmode: type === 'num' ? 'decimal' : 'text', autocomplete: 'off', autocapitalize: 'words', spellcheck: false, maxlength: 60, placeholder });
    const send = () => {
      const v = parse(input.value);
      if (v == null) { input.classList.add('bad'); input.focus(); return; }
      input.blur();
      submit(v);
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
    input.addEventListener('input', () => input.classList.remove('bad'));
    setTimeout(() => input.focus(), 50);
    return h('div', { class: 'num-box' },
      h('div', { class: 'num-row' }, input, unit ? h('span', { class: 'unit' }, unit) : null),
      h('button', { class: 'pill primary big-pill', onclick: send }, 'Skicka'));
  }

  function build() {
    if (pub.mode === 'text') {
      area.replaceChildren(inputBox({
        type: 'text', placeholder: pub.type === 'vbh' ? 'Skriv namnet' : 'Skriv ditt svar',
        parse: v => { const t = String(v).trim().replace(/\s+/g, ' ').slice(0, 60); return t ? t : null; },
      }));
    } else if (pub.type === 'vbh' || pub.type === 'mc' || pub.type === 'tf') {
      pills = (pub.options || []).map((o, i) => h('button', { class: 'pill ph-opt', onclick: () => submit(i) }, o));
      area.replaceChildren(h('div', { class: 'ph-opts' + (pub.type === 'tf' ? ' tf' : '') }, pills));
    } else if (pub.type === 'num') {
      area.replaceChildren(inputBox({ type: 'num', placeholder: 'Din gissning', unit: pub.unit, parse: v => { const n = parseNumber(v); return isFinite(n) ? n : null; } }));
    } else if (pub.type === 'order') {
      buildOrder();
    }
  }

  function buildOrder() {
    const items = pub.items || [];
    const chosen = [];
    const slots = h('div', { class: 'order-slots' });
    const pool = h('div', { class: 'order-pool' });
    const sendBtn = h('button', { class: 'pill primary big-pill', disabled: true, onclick: () => submit(chosen.map(it => it.i)) }, 'Skicka');
    const draw = () => {
      slots.replaceChildren(
        pub.labels?.top ? h('div', { class: 'order-lab' }, '↑ ', pub.labels.top) : null,
        ...items.map((_, k) => {
          const it = chosen[k];
          return h('button', {
            class: 'pill order-slot' + (it ? ' filled' : ''),
            onclick: () => { if (it) { chosen.splice(k); draw(); } },
          }, h('span', { class: 'slot-n' }, k + 1), it ? h('span', {}, it.text) : h('span', { class: 'muted' }, ''));
        }),
        pub.labels?.bottom ? h('div', { class: 'order-lab' }, '↓ ', pub.labels.bottom) : null);
      pool.replaceChildren(...items.filter(it => !chosen.includes(it)).map(it =>
        h('button', { class: 'pill ph-opt', onclick: () => { chosen.push(it); draw(); } }, it.text)));
      sendBtn.disabled = chosen.length !== items.length;
    };
    draw();
    area.replaceChildren(h('p', { class: 'muted small center-t' }, 'Tryck på sakerna i rätt ordning. Tryck på en siffra för att ångra.'), slots, pool, sendBtn);
  }

  function paint() {
    const st = state;
    const closed = st.phase !== 'question' || store.now() > st.endAt;
    if (answered != null) {
      el.classList.add('done');
      if (pills.length) pills.forEach((p, i) => { p.classList.toggle('is-picked', i === answered.v); p.classList.toggle('is-dim', i !== answered.v); p.disabled = true; });
      else area.replaceChildren(h('div', { class: 'sent-box' }, h('span', { class: 'muted small' }, 'Ditt svar'), h('b', {}, answerText(pub, answered.v))));
      status.textContent = 'Svar skickat! Rätt svar kommer vid rättningen.';
    } else if (closed) {
      el.classList.add('done');
      pills.forEach(p => { p.disabled = true; p.classList.add('is-dim'); });
      area.querySelectorAll('input, button').forEach(b => { b.disabled = true; });
      status.textContent = 'Tiden är ute!';
    } else {
      status.textContent = '';
    }
  }

  build();
  paint();

  return {
    el,
    tick() {
      const st = state;
      if (!st || st.q !== qi) return;
      const tot = Math.max(1, st.endAt - st.startAt);
      const rem = st.phase === 'question' ? Math.max(0, st.endAt - store.now()) : 0;
      bar.style.transform = `scaleX(${Math.min(1, rem / tot)})`;
      clock.textContent = fmtClock(rem);
      el.classList.toggle('hurry', st.phase === 'question' && rem < 5500 && rem > 0);
      if (rem === 0 && !el.classList.contains('done')) paint();
    },
    update() { paint(); },
  };
}

/** Ett svar som text, för visning. */
function answerText(pub, v) {
  if (v == null || v === '') return '–';
  if (pub.mode === 'text') return String(v);
  if (pub.type === 'num') return fmtNum(v) + (pub.unit ? ' ' + pub.unit : '');
  if (pub.type === 'order') return (Array.isArray(v) ? v : Object.values(v)).map(i => (pub.items || []).find(it => it.i === Number(i))?.text).join(' → ');
  return (pub.options || [])[Number(v)] ?? '–';
}

/* ------------------------------------------------------------ rättningen */

function gradeIntroView() {
  return {
    el: h('div', { class: 'ph center' },
      houseIcon(110),
      h('h1', { class: 'chalk ph-big' }, 'Dags att rätta!'),
      h('p', { class: 'muted' }, 'Vi går igenom svaren ett i taget. Mobilen plingar när du har rätt och buar när du har fel.'),
      soundButton()),
  };
}

function myAnswerLine(qi, pub) {
  const out = h('p', { class: 'my-answer' }, h('span', { class: 'muted' }, 'Ditt svar: '), h('b', {}, '…'));
  store.get(`${base}/answers/q${qi}/${pid}`).then(a => {
    out.lastChild.textContent = a?.v != null ? answerText(pub, a.v) : 'Du svarade inte';
  }).catch(() => { out.lastChild.textContent = '–'; });
  return out;
}

function optionsRecap(pub) {
  if (pub.mode === 'choice' && pub.options?.length) return h('div', { class: 'recap' }, pub.options.map(o => h('span', { class: 'pill recap-pill' }, String(o))));
  return null;
}

function reviewView() {
  const s = state, pub = s.pub || {};
  const phone = isPhone();
  return {
    el: h('div', { class: 'ph center review' + (phone ? ' phone-view' : '') },
      h('div', { class: 'label-green' }, `Rättning · fråga ${s.q + 1} av ${s.total}`),
      phone ? mediaBlock(pub) : null,
      pub.type === 'vbh' ? h('div', { class: 'chalk ' + (phone ? 'vbh-q' : 'ph-big') }, 'Vem bor här?') : h('h2', { class: 'review-q' }, pub.text),
      phone ? optionsRecap(pub) : null,
      myAnswerLine(s.q, pub),
      h('div', { class: 'drum' }, '🥁'),
      h('p', { class: 'muted' }, lookHint()),
      soundButton()),
  };
}

function correctLine(pub, r) {
  if (pub.type === 'vbh') return h('p', { class: 'correct-line' }, h('span', { class: 'muted' }, 'Här bor '), h('b', {}, r.resident || r.correctText));
  if (pub.type === 'order') return h('ol', { class: 'correct-order' }, (r.correctTexts || []).map(t => h('li', {}, t)));
  if (pub.type === 'num') return h('p', { class: 'correct-line' }, h('span', { class: 'muted' }, 'Rätt svar: '), h('b', {}, fmtNum(r.correct) + (r.unit ? ' ' + r.unit : '')));
  return h('p', { class: 'correct-line' }, h('span', { class: 'muted' }, 'Rätt svar: '), h('b', {}, r.correctText));
}

function revealView() {
  const wrap = h('div', { class: 'ph center reveal' });
  let played = false, lastSig = null;
  function build() {
    const s = state, pub = s.pub || {}, r = s.result || {};
    const last = me()?.last;
    const mine = last && last.q === s.q ? last : null;
    const sig = JSON.stringify(mine);
    if (sig === lastSig) return;
    lastSig = sig;
    let icon = '…', cls = 'wait', kind = null;
    if (mine?.skip) { icon = '🤫'; cls = 'skip'; kind = 'skip'; }
    else if (mine?.ok) { icon = '✓'; cls = 'ok'; kind = 'ok'; }
    else if (mine && !mine.none && mine.pts > 0) { icon = '≈'; cls = 'part'; kind = 'part'; }
    else if (mine?.none) { icon = '💤'; cls = 'bad'; kind = 'none'; }
    else if (mine) { icon = '✕'; cls = 'bad'; kind = 'bad'; }
    const title = kind ? pick(kind === 'ok' && pub.type === 'vbh' ? [...LINES.ok, ...LINES.okVbh] : LINES[kind]) : 'Rättar…';
    if (kind && !played) {
      played = true;
      reaction(kind);
      navigator.vibrate?.(kind === 'ok' ? [30, 40, 30] : kind === 'bad' || kind === 'none' ? [200] : 30);
    }
    const phone = isPhone();
    wrap.className = 'ph center reveal ' + cls + (phone ? ' phone-view' : '');
    const nametag = phone && pub.type === 'vbh' && r.resident
      ? h('div', { class: 'ph-nametag' }, h('div', { class: 'chalk keepcase' }, r.resident), h('div', { class: 'chalk sub' }, 'bor här!'))
      : null;
    wrap.replaceChildren(
      phone ? mediaBlock(pub, nametag) : null,
      h('div', { class: 'res-icon' }, icon),
      h('h1', { class: 'res-title' }, title),
      correctLine(pub, r),
      phone ? statLine(s.q) : null,
      mine && !mine.none && !mine.skip && mine.v != null && pub.type !== 'order'
        ? h('p', { class: 'my-answer' }, h('span', { class: 'muted' }, 'Du svarade: '), h('b', {}, pub.type === 'num' ? fmtNum(mine.v) + (pub.unit ? ' ' + pub.unit : '') : String(mine.v)))
        : null,
      soundButton(),
      foot(`Rättning · fråga ${s.q + 1} av ${s.total}`));
  }
  build();
  return { el: wrap, update: build };
}

function gradedView() {
  return {
    el: h('div', { class: 'ph center' },
      h('h1', { class: 'chalk ph-big' }, 'Allt är rättat!'),
      h('p', { class: 'lead' }, 'Vem vann?'),
      h('div', { class: 'drum' }, '🥁'),
      h('p', { class: 'muted' }, isPhone() ? 'Vinnaren presenteras snart här i mobilen.' : 'Titta på storskärmen.')),
  };
}

/* ------------------------------------------------------------ slut */

function finalView() {
  if (isPhone()) return finalPhoneView();
  const wrap = h('div', { class: 'ph center final' });
  let stop = null, celebrated = false;
  function build() {
    const r = myRank();
    const won = r?.rank === 1;
    const canvas = h('canvas', { class: 'ph-confetti', width: 400, height: 800 });
    wrap.replaceChildren(
      won ? canvas : null,
      myFace('final-face'),
      h('div', { class: 'chalk ph-big keepcase' }, won ? 'DU VANN!' : r ? `DU KOM ${ordinal(r.rank)}!` : 'SLUT!'),
      h('div', { class: 'res-pts' }, fmtPts(me()?.score || 0) + ' poäng'),
      r ? h('ol', { class: 'mini-top' }, r.list.slice(0, 5).map(p => h('li', { class: p.pid === pid ? 'me' : '' }, h('span', {}, p.rank + '.'), h('span', { class: 'nm' }, p.name), h('b', {}, fmtPts(p.score))))) : null,
      h('p', { class: 'muted' }, 'Tack för att du var med. God jul!'));
    stop?.();
    if (won) setTimeout(() => { stop = confetti(canvas, { count: 70 }); }, 300);
    if (!celebrated && r) { celebrated = true; if (won) fanfare(); else ding(); }
  }
  // Vänta lite så att storskärmens trumvirvel hinner först
  wrap.append(h('div', { class: 'drum' }, '🥁'), h('p', { class: 'muted' }, 'Titta på storskärmen…'));
  const t = setTimeout(build, state.phase === 'gallery' ? 0 : 3400);
  return { el: wrap, update: () => { if (wrap.querySelector('.mini-top')) build(); }, destroy: () => { clearTimeout(t); stop?.(); } };
}

/** "3 av 7 hade rätt" – räknas från allas senaste resultat (de som bor i hemmet räknas inte). */
function statLine(qi) {
  const lasts = Object.values(players).map(p => p.last).filter(l => l && l.q === qi && !l.skip);
  if (!lasts.length) return null;
  const ok = lasts.filter(l => l.ok).length;
  return h('p', { class: 'stat-line' }, ok === 0 ? 'Ingen hade rätt!' : ok === lasts.length ? 'Alla hade rätt!' : `${ok} av ${lasts.length} hade rätt`);
}

/* ------------------------------------------------------------ vinnare och galleri i mobilläget */

function myPlacement() {
  const r = myRank();
  const won = r?.rank === 1;
  return h('div', { class: 'my-place' },
    h('div', { class: 'chalk ph-big keepcase' }, won ? 'DU VANN!' : r ? `DU KOM ${ordinal(r.rank)}!` : 'SLUT!'),
    h('div', { class: 'res-pts' }, fmtPts(me()?.score || 0) + ' poäng'),
    r && r.list.length > 3 ? h('ol', { class: 'mini-top', start: 4 }, r.list.slice(3, 10).map(p => h('li', { class: p.pid === pid ? 'me' : '' }, h('span', {}, p.rank + '.'), h('span', { class: 'nm' }, p.name), h('b', {}, fmtPts(p.score))))) : null,
    h('p', { class: 'muted' }, 'Tack för att du var med. God jul!'));
}

function finalPhoneView() {
  const ranking = rankPlayers(players);
  const won = myRank()?.rank === 1;
  const canvas = h('canvas', { class: 'ph-confetti', width: 400, height: 800 });
  const title = h('h1', { class: 'chalk ph-big final-title-ph' }, 'Och vinnaren är…');
  const podium = h('div', { class: 'ph-podium' });
  const after = h('div', { class: 'after' });
  const wrap = h('div', { class: 'ph center final phone-view' }, canvas, title, podium, after);
  const timers = [];
  let stop = null, dead = false;
  const instant = state.phase === 'gallery';
  loadSelfies().then(sf => {
    if (dead) return;
    const spot = (p, place) => p
      ? h('div', { class: `pp-spot place-${place}` + (instant ? '' : ' waiting') },
        faceOf(p, sf, 'pp-face'),
        h('div', { class: 'pp-name' }, p.name),
        h('div', { class: 'pp-score' }, fmtPts(p.score)),
        h('div', { class: 'pp-block' }, h('span', { class: 'chalk' }, String(p.rank))))
      : h('div', { class: `pp-spot place-${place} empty` });
    const s1 = spot(ranking[0], 1), s2 = spot(ranking[1], 2), s3 = spot(ranking[2], 3);
    podium.append(s2, s1, s3);
    const finish = () => {
      title.textContent = ranking[0] ? `Grattis ${ranking[0].name}!` : 'Grattis!';
      title.classList.add('winner');
      [s1, s2, s3].forEach(x => x.classList.remove('waiting'));
      after.replaceChildren(myPlacement());
      stop = confetti(canvas, { count: won ? 90 : 45 });
    };
    if (instant) { finish(); return; }
    drumroll(3.4);
    timers.push(setTimeout(() => s3.classList.remove('waiting'), 1100));
    timers.push(setTimeout(() => s2.classList.remove('waiting'), 2200));
    timers.push(setTimeout(() => { fanfare(); finish(); }, 3400));
  });
  return { el: wrap, destroy: () => { dead = true; timers.forEach(clearTimeout); stop?.(); } };
}

function galleryView() {
  const ranking = rankPlayers(players);
  const grid = h('div', { class: 'ph-gallery' });
  loadSelfies().then(sf => {
    ranking.forEach((p, i) => grid.append(h('div', { class: 'ph-polaroid', style: { '--rot': (((i * 37) % 7) - 3) + 'deg', animationDelay: i * 70 + 'ms' } },
      faceOf(p, sf, 'pol-face'), h('div', { class: 'pol-name' }, p.name))));
  });
  return {
    el: h('div', { class: 'ph center gallery-ph' },
      h('h1', { class: 'chalk ph-title' }, 'God jul, alla tomtar!'),
      grid, myPlacement()),
  };
}
