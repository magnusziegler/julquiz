// Storskärmen (TV:n). Visar QR-koden, frågorna, rättningen, vinnarna och allas selfies.
// Med ?ctl=1 styrs quizzet härifrån med tangentbordet (mellanslag = nästa).

import { $, h, params, rankPlayers, fmtPts, fmtClock, fmtNum, TYPE_LABEL, avatar } from './util.js';
import { openStore, modeFromUrl } from './store.js';
import { getQuiz, imageURL } from './idb.js';
import { Driver } from './engine.js';
import { houseIcon, renderMosaic, confetti } from './visuals.js';
import { unlockAudio, audioReady, drumroll, fanfare } from './sound.js';
import qrcode from '../vendor/qrcode.mjs';

const W = 1920, H = 1080;
const P = params();
const code = (P.get('game') || '').toUpperCase();
const quizId = P.get('quiz');
const ctl = P.get('ctl') === '1';
const mode = modeFromUrl();
const stage = $('#stage');

function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  stage.style.transform = `translate(${(innerWidth - W * s) / 2}px, ${(innerHeight - H * s) / 2}px) scale(${s})`;
}
fit();
addEventListener('resize', fit);

const store = await openStore(mode);
const quiz = quizId ? await getQuiz(quizId).catch(() => null) : null;
const base = 'games/' + code;

let meta, state = null, players = {}, answers = {};
let ansQ = null, ansOff = null;
let viewKey = null, view = null;

let driver = null;
if (ctl && quiz) {
  driver = new Driver(store, code, quiz);
  driver.start();
}

store.on(base + '/meta', v => { meta = v; if (!v) showMessage('Spelet hittades inte', `Koden ${code} finns inte. Starta quizzet från startsidan.`); else render(); });
store.on(base + '/state', v => { state = v; watchAnswers(); render(); });
store.on(base + '/players', v => { players = v || {}; view?.players?.(); view?.counts?.(); });

function watchAnswers() {
  const q = state?.q;
  if (q === ansQ) return;
  ansOff?.();
  ansQ = q;
  answers = {};
  ansOff = q == null || q < 0 ? null : store.on(`${base}/answers/q${q}`, v => { answers = v || {}; view?.counts?.(); });
}

/* ------------------------------------------------------------ ljud */

const soundHint = h('div', { class: 'sound-hint' }, '🔇 Klicka här eller tryck på en tangent för ljud');
document.body.append(soundHint);
function onGesture() { unlockAudio(); setTimeout(() => { soundHint.hidden = audioReady(); }, 120); }
addEventListener('pointerdown', onGesture);
addEventListener('keydown', onGesture);
setInterval(() => { soundHint.hidden = audioReady(); }, 1000);

/* ------------------------------------------------------------ vyväxling */

function keyFor(s) {
  switch (s.phase) {
    case 'lobby': return 'lobby';
    case 'question': return store.now() < s.startAt ? 'intro' + s.q : 'q' + s.q;
    case 'closed': return 'q' + s.q;
    case 'gradeintro': return 'gradeintro';
    case 'review': case 'reveal': return 'g' + s.q;
    case 'graded': return 'graded';
    case 'final': return 'final';
    case 'gallery': return 'gallery';
    default: return 'x';
  }
}

function render() {
  if (!state || !meta) return;
  const key = keyFor(state);
  if (key !== viewKey) {
    const builders = { lobby: lobbyView, intro: introView, q: () => questionView(false), g: () => questionView(true), gradeintro: gradeIntroView, graded: gradedView, final: finalView, gallery: galleryView };
    const kind = key.replace(/\d+$/, '');
    const next = (builders[kind] || (() => ({ el: h('div') })))();
    swap(next);
    viewKey = key;
  }
  view?.phase?.(state.phase);
  view?.counts?.();
}

function swap(next) {
  const old = view;
  view = next;
  next.el.classList.add('view', 'enter');
  stage.append(next.el);
  requestAnimationFrame(() => requestAnimationFrame(() => next.el.classList.remove('enter')));
  if (old) {
    old.el.classList.add('leave');
    old.destroy?.();
    setTimeout(() => old.el.remove(), 600);
  }
}

function showMessage(title, text) {
  swap({ el: h('div', { class: 'msg' }, houseIcon(160), h('h1', { class: 'chalk' }, title), h('p', {}, text)) });
  viewKey = 'msg';
}

(function loop() {
  if (state && state.phase === 'question' && viewKey === 'intro' + state.q && store.now() >= state.startAt) render();
  view?.tick?.();
  requestAnimationFrame(loop);
})();

/* ------------------------------------------------------------ lobby */

function joinURL() {
  const u = new URL('play.html', location.href);
  u.searchParams.set('g', code);
  if (mode === 'local') u.searchParams.set('local', '1');
  return u.href;
}

function lobbyView() {
  const url = joinURL();
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const count = h('div', { class: 'lobby-count' });
  const chips = h('div', { class: 'lobby-chips' });
  const shown = new Map();

  const shortUrl = url.replace(/^https?:\/\//, '').replace(/\?.*$/, '');
  const el = h('div', { class: 'lobby' },
    h('div', { class: 'lobby-left' },
      houseIcon(150, 'lobby-house'),
      h('h1', { class: 'chalk lobby-title' }, meta.title || 'Vem bor här?'),
      h('ol', { class: 'lobby-steps' },
        h('li', {}, h('b', {}, '1'), 'Scanna QR-koden med mobilkameran'),
        h('li', {}, h('b', {}, '2'), 'Välj ditt namn och ta en julselfie'),
        h('li', {}, h('b', {}, '3'), 'Titta hit när quizzet börjar')),
    ),
    h('div', { class: 'lobby-qr' },
      h('div', { class: 'qr', html: qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) }),
      h('div', { class: 'qr-code' }, h('span', {}, 'Kod'), h('b', {}, code)),
      h('div', { class: 'qr-url' }, shortUrl),
    ),
    h('div', { class: 'lobby-bottom' }, count, chips),
    mode === 'local' ? h('div', { class: 'test-tag' }, 'Testläge') : null,
  );

  function update() {
    const list = Object.entries(players).filter(([, p]) => p?.name).sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0));
    const ids = new Set(list.map(([pid]) => pid));
    for (const [pid, chip] of shown) if (!ids.has(pid)) { chip.remove(); shown.delete(pid); }
    for (const [pid, p] of list) {
      if (!shown.has(pid)) {
        const chip = h('div', { class: 'chip' }, avatar(p.name), h('span', {}, p.name));
        chips.append(chip);
        shown.set(pid, chip);
      }
    }
    count.textContent = list.length ? `${list.length} spelare är med` : 'Väntar på spelare…';
  }
  update();
  return { el, players: update };
}

/* ------------------------------------------------------------ intro */

function introView() {
  const s = state, pub = s.pub || {};
  const fill = h('i');
  const el = h('div', { class: 'intro type-' + pub.type },
    pub.type === 'vbh' ? houseIcon(190, 'intro-house') : null,
    h('div', { class: 'chalk intro-big' }, `Fråga ${s.q + 1}`),
    h('div', { class: 'intro-type' }, TYPE_LABEL[pub.type] || ''),
    h('div', { class: 'intro-dots' }, Array.from({ length: s.total }, (_, i) => h('i', { class: i < s.q ? 'done' : i === s.q ? 'now' : '' }))),
    h('div', { class: 'timebar intro-bar' }, fill),
  );
  const t0 = store.now();
  return {
    el,
    tick() {
      const total = Math.max(1, state.startAt - t0);
      const f = Math.min(1, Math.max(0, (store.now() - t0) / total));
      fill.style.transform = `scaleX(${f})`;
    },
  };
}

/* ------------------------------------------------------------ fråga / rättning */

function fitTextClass(text) {
  const n = String(text || '').length;
  return n > 140 ? 'xs' : n > 95 ? 's' : n > 55 ? 'm' : 'l';
}

function writeHint(pub, grading = false) {
  if (grading) return h('div', { class: 'write-hint' }, h('span', { class: 'pen' }, '🥁'), 'Vad svarade ni?');
  return h('div', { class: 'write-hint' }, h('span', { class: 'pen' }, '✎'),
    pub.type === 'vbh' ? 'Skriv namnet i mobilen' : 'Skriv ditt svar i mobilen');
}

/** grading = true: rättningen (ingen klocka, rätt svar visas på Idas tryck). */
function questionView(grading) {
  const s = state, pub = s.pub || {}, qi = s.q;
  const qq = quiz?.questions?.[qi];
  const isVbh = pub.type === 'vbh';
  const clock = h('span', { class: 'clock' });
  const bar = h('i');
  const answered = h('span', { class: 'answered' });
  let optEls = [];
  const optPill = (text, i) => h('div', { class: 'pill opt', dataset: { i } }, h('span', { class: 'opt-text' }, text));
  const label = grading ? `Rättning · fråga ${qi + 1} av ${s.total}` : `Fråga ${qi + 1} av ${s.total}`;

  const el = h('div', { class: 'qview ' + (isVbh ? 'is-vbh' : 'is-generic') + ' type-' + pub.type + (grading ? ' grading' : '') });
  const layer = h('div', { class: 'reveal-layer' });
  let answersArea, optsWrap;

  if (isVbh) {
    optEls = pub.mode === 'text' ? [] : (pub.options || []).map(optPill);
    el.append(
      h('div', { class: 'vbh-images' }, renderMosaic(qq?.images || [], W, 850, imageURL, { kenburns: !grading, gap: 8, reserveTop: 140, stagger: true })),
      h('div', { class: 'vbh-shade' }),
      h('div', { class: 'vbh-top' },
        h('span', { class: 'qpill' + (grading ? ' grading' : '') }, label),
        h('span', { class: 'chalk vbh-title' }, 'Vem bor här?'),
        h('span', { class: 'vbh-meta' }, answered, grading ? null : clock)),
      grading ? null : h('div', { class: 'timebar vbh-bar' }, bar),
      answersArea = h('div', { class: 'vbh-band' },
        pub.hint ? h('div', { class: 'vbh-hint' }, pub.hint) : null,
        optsWrap = pub.mode === 'text' ? writeHint(pub, grading) : h('div', { class: 'opts row opts-' + optEls.length }, optEls)),
    );
    if (!quiz) el.append(h('div', { class: 'warn-corner' }, 'Bilderna finns bara på datorn där quizzet byggdes'));
  } else {
    const card = h('div', { class: 'qcard' + (qq?.image?.id ? ' has-img' : '') });
    if (qq?.image?.id) {
      const img = h('img', { class: 'qcard-img', alt: '' });
      imageURL(qq.image.id).then(u => { if (u) img.src = u; });
      card.append(img);
    }
    card.append(
      h('div', { class: 'qcard-shade' }),
      h('div', { class: 'qcard-body' },
        h('div', { class: 'qcard-label' }, label, h('span', { class: 'qcard-type' }, TYPE_LABEL[pub.type])),
        h('div', { class: 'qcard-text ' + fitTextClass(pub.text) }, pub.text)));
    answersArea = h('div', { class: 'qanswers' });
    if (pub.type === 'mc' || pub.type === 'tf') {
      optEls = (pub.options || []).map(optPill);
      answersArea.append(h('div', { class: `opts grid opts-${optEls.length}` }, optEls));
    } else if (pub.type === 'num') {
      answersArea.append(h('div', { class: 'num-wait' },
        h('span', { class: 'chalk num-q' }, '?'),
        h('span', {}, grading ? 'Vem kom närmast?' : 'Skriv din gissning i mobilen'),
        pub.unit ? h('span', { class: 'unit-chip' }, pub.unit) : null));
    } else if (pub.type === 'order') {
      answersArea.append(orderBlock((pub.items || []).map(it => it.text), pub.labels, false));
    } else if (pub.type === 'text') {
      answersArea.append(writeHint(pub, grading));
    }
    el.append(card,
      grading
        ? h('div', { class: 'qtime grading' }, h('span', { class: 'qtime-label' }, 'Rättning'), h('span'), h('span'), answered)
        : h('div', { class: 'qtime' }, h('span', { class: 'qtime-label' }, 'Tid kvar'), h('div', { class: 'timebar' }, bar), clock, answered),
      answersArea);
  }
  el.append(layer);

  let lastPhase = null;
  function phase(p) {
    if (p === lastPhase) return;
    lastPhase = p;
    el.dataset.phase = p;
    layer.replaceChildren();
    if (p === 'closed') layer.append(h('div', { class: 'chalk stamp stamp-time', style: { '--rot': '-5deg' } }, 'Tiden är ute!'));
    if (p === 'reveal') reveal();
  }

  function topAnswers(r) {
    return h('div', { class: 'top-answers' }, (r.top || []).slice(0, isVbh ? 5 : 6).map((t, i) =>
      h('div', { class: 'pill top-ans' + (t.ok ? ' is-correct' : ''), style: { animationDelay: 300 + i * 150 + 'ms' } },
        h('span', { class: 'opt-text' }, t.ok ? '✓ ' : '', t.a), h('span', { class: 'count' }, String(t.n)))));
  }

  function reveal() {
    const r = state.result || {};
    if (pub.mode === 'text') {
      if (isVbh) answersArea.replaceChildren(r.top?.length ? topAnswers(r) : writeHint(pub));
      else answersArea.replaceChildren(h('div', { class: 'text-reveal' },
        h('div', { class: 'chalk text-correct keepcase' }, r.correctText),
        r.top?.length ? topAnswers(r) : null));
    } else if (pub.type === 'vbh' || pub.type === 'mc' || pub.type === 'tf') {
      optEls.forEach((o, i) => {
        o.classList.toggle('is-correct', i === r.correct);
        o.classList.toggle('is-dim', i !== r.correct);
        o.append(h('span', { class: 'count' }, String((r.counts || [])[i] || 0)));
      });
    } else if (pub.type === 'num') {
      answersArea.replaceChildren(numberLine(r, pub));
    } else if (pub.type === 'order') {
      answersArea.replaceChildren(orderBlock(r.correctTexts || [], r.labels || pub.labels, true));
    }
    let stat = r.answered ? `${r.nCorrect || 0}/${r.answered} rätt` : 'Ingen svarade!';
    if (pub.type === 'num') stat = !r.answered ? 'Ingen svarade!' : r.exact ? (r.exact === 1 ? 'Någon prickade!' : `${r.exact} prickade!`) : '';
    if (stat) layer.append(h('div', { class: 'chalk stamp stamp-stat', style: { '--rot': '-4deg' } }, stat));
    if (isVbh && r.resident) {
      layer.append(h('div', { class: 'nametag' },
        h('div', { class: 'chalk nametag-name' }, r.resident),
        h('div', { class: 'chalk nametag-sub' }, 'bor här!')));
    }
  }

  function tick() {
    if (grading) return;
    const st = state;
    if (!st || st.q !== qi) return;
    const tot = Math.max(1, st.endAt - st.startAt);
    const rem = st.phase === 'question' ? Math.max(0, st.endAt - store.now()) : 0;
    bar.style.transform = `scaleX(${Math.min(1, rem / tot)})`;
    clock.textContent = fmtClock(rem);
    el.classList.toggle('hurry', st.phase === 'question' && rem < 5500);
  }

  function counts() {
    const total = Object.keys(players).length;
    const n = Object.keys(answers).filter(pid => players[pid]).length;
    answered.textContent = grading ? `${n} svar` : `${n}/${total} har svarat`;
  }

  return { el, phase, tick, counts, players: counts };
}

function orderBlock(texts, labels = {}, numbered) {
  const n = texts.length;
  const cols = n <= 3 ? n : n === 4 ? 4 : 3;
  return h('div', { class: 'order-block' + (numbered ? ' is-answer' : '') },
    (labels?.top || labels?.bottom) ? h('div', { class: 'order-labels' },
      labels.top ? h('span', {}, '↑ ', labels.top, ' först') : h('span'),
      labels.bottom ? h('span', {}, labels.bottom, ' sist ↓') : h('span')) : null,
    h('div', { class: 'order-items', style: { gridTemplateColumns: `repeat(${cols}, 1fr)` } },
      texts.map((t, i) => h('div', { class: 'pill order-pill' + (numbered ? ' is-correct' : ''), style: numbered ? { animationDelay: i * 160 + 'ms' } : null },
        numbered ? h('span', { class: 'order-num' }, i + 1) : null, h('span', {}, t)))));
}

function numberLine(r, pub) {
  const vals = (r.values || []).filter(v => isFinite(v));
  const c = Number(r.correct);
  const sorted = [...vals].sort((a, b) => a - b);
  const pct = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))] : c;
  let lo = Math.min(c, sorted.length >= 8 ? pct(0.08) : (sorted[0] ?? c));
  let hi = Math.max(c, sorted.length >= 8 ? pct(0.92) : (sorted[sorted.length - 1] ?? c));
  const span = hi - lo || Math.abs(c) || 1;
  lo -= span * 0.08; hi += span * 0.08;
  const LW = 1500, X0 = 60;
  const x = v => X0 + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * LW;

  const line = h('div', { class: 'nl' });
  line.append(h('div', { class: 'nl-axis' }));
  const bins = new Map();
  for (const v of vals) {
    const px = Math.round(x(v) / 22);
    const k = bins.get(px) || 0;
    bins.set(px, k + 1);
    line.append(h('span', { class: 'nl-dot' + (v < lo || v > hi ? ' out' : ''), style: { left: x(v) + 'px', bottom: 34 + k * 20 + 'px', animationDelay: Math.random() * 500 + 'ms' } }));
  }
  line.append(h('div', { class: 'nl-correct', style: { left: x(c) + 'px' } },
    h('div', { class: 'chalk nl-value keepcase' }, fmtNum(c) + (pub.unit ? ' ' + pub.unit : ''))));
  line.append(h('span', { class: 'nl-end l' }, fmtNum(Math.round(lo))), h('span', { class: 'nl-end r' }, fmtNum(Math.round(hi))));

  const best = (r.best || []).map((b, i) => h('span', { class: 'nl-best' }, h('b', {}, `${i + 1}.`), ` ${b.name} `, h('span', { class: 'muted' }, fmtNum(b.v))));
  return h('div', { class: 'nl-wrap' }, line, best.length ? h('div', { class: 'nl-bests' }, h('span', { class: 'muted' }, 'Närmast:'), best) : null);
}

/* ------------------------------------------------------------ rättning: början och slut */

function gradeIntroView() {
  return {
    el: h('div', { class: 'big-msg' },
      houseIcon(170, 'intro-house'),
      h('h1', { class: 'chalk big-title', style: { '--rot': '-3deg' } }, 'Dags att rätta!'),
      h('p', { class: 'big-sub' }, `Vi går igenom alla ${state.total} frågor, en i taget. Ha mobilen redo, med ljudet på 🔊`)),
  };
}

function gradedView() {
  return {
    el: h('div', { class: 'big-msg graded' },
      h('h1', { class: 'chalk big-title', style: { '--rot': '-2deg' } }, 'Alla svar är rättade!'),
      h('p', { class: 'big-sub pulse' }, 'Vem vann? 🥁')),
  };
}

/* ------------------------------------------------------------ vinnare */

let selfiesCache = null;
async function loadSelfies() {
  if (!selfiesCache) selfiesCache = (await store.get(base + '/selfies')) || {};
  return selfiesCache;
}

function face(p, sf, cls) {
  const src = sf?.[p.pid];
  if (src && /^data:image\/(jpeg|png|webp);base64,/.test(src)) return h('img', { class: 'face ' + cls, src, alt: '' });
  return avatar(p.name, 'face ' + cls);
}

function finalView() {
  const ranking = rankPlayers(players);
  const canvas = h('canvas', { class: 'confetti', width: W, height: H });
  const podium = h('div', { class: 'podium' });
  const rest = h('div', { class: 'final-rest' });
  const title = h('h1', { class: 'chalk final-title' }, 'Och vinnaren är…');
  const el = h('div', { class: 'final' }, canvas, title, podium, rest);

  const timers = [];
  let stop = null;
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));

  loadSelfies().then(sf => {
    const spot = (p, place) => p
      ? h('div', { class: `podium-spot place-${place}` },
        face(p, sf, 'pod-face'),
        h('div', { class: 'pod-name' }, p.name),
        h('div', { class: 'pod-score' }, fmtPts(p.score) + ' poäng'),
        h('div', { class: 'pod-block' }, h('span', { class: 'chalk' }, String(p.rank))))
      : h('div', { class: `podium-spot place-${place} empty` });
    const s1 = spot(ranking[0], 1), s2 = spot(ranking[1], 2), s3 = spot(ranking[2], 3);
    [s1, s2, s3].forEach(x => x.classList.add('waiting'));
    podium.append(s2, s1, s3);
    rest.append(...ranking.slice(3, 10).map(p => h('span', {}, h('b', {}, p.rank + '.'), ' ', p.name, ' ', h('span', { class: 'muted' }, fmtPts(p.score)))));

    drumroll(3.4);
    later(1200, () => s3.classList.remove('waiting'));
    later(2300, () => s2.classList.remove('waiting'));
    later(3400, () => {
      title.textContent = ranking[0] ? `Grattis ${ranking[0].name}!` : 'Grattis!';
      title.classList.add('winner');
      s1.classList.remove('waiting');
      fanfare();
      stop = confetti(canvas);
    });
    later(4600, () => rest.classList.add('show'));
  });
  return { el, destroy: () => { timers.forEach(clearTimeout); stop?.(); } };
}

function galleryView() {
  const ranking = rankPlayers(players);
  const wall = h('div', { class: 'gallery-wall' });
  const n = ranking.length;
  const cols = n <= 4 ? Math.max(1, n) : n <= 8 ? 4 : n <= 12 ? 6 : n <= 20 ? 7 : n <= 30 ? 8 : 10;
  wall.style.gridTemplateColumns = `repeat(${cols}, auto)`;
  wall.classList.toggle('dense', n > 20);
  loadSelfies().then(sf => {
    ranking.forEach((p, i) => {
      const rot = ((i * 37) % 9) - 4;
      wall.append(h('div', { class: 'polaroid', style: { '--rot': rot + 'deg', animationDelay: i * 90 + 'ms' } },
        face(p, sf, 'pol-face'),
        h('div', { class: 'pol-name' }, p.name)));
    });
  });
  return {
    el: h('div', { class: 'gallery' },
      h('h1', { class: 'chalk gallery-title' }, 'God jul, alla tomtar!'),
      wall),
  };
}

/* ------------------------------------------------------------ tangentbord */

const hud = $('#hud');
let hudTimer;
function flashHud(text, ms = 2200) {
  hud.textContent = text;
  hud.hidden = false;
  clearTimeout(hudTimer);
  hudTimer = setTimeout(() => { hud.hidden = true; }, ms);
}
if (ctl) flashHud(quiz ? 'Mellanslag = nästa · + = 10 s extra · F = helskärm' : 'Quizzet finns inte på den här datorn, så härifrån går det inte att styra', 6000);

addEventListener('keydown', e => {
  if (e.key === 'f' || e.key === 'F') {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.();
    return;
  }
  if (!driver) return;
  if ([' ', 'ArrowRight', 'Enter', 'PageDown'].includes(e.key)) {
    e.preventDefault();
    const label = driver.nextLabel();
    driver.next();
    flashHud('▶ ' + label, 1500);
  } else if (e.key === '+') {
    driver.addTime(10);
    flashHud('+10 sekunder', 1200);
  }
});

// Göm muspekaren när den inte används
let idleT;
addEventListener('mousemove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idleT);
  idleT = setTimeout(() => document.body.classList.add('idle'), 2500);
});
document.body.classList.add('idle');
