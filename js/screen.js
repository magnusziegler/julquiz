// Storskärmen (TV:n). Visar QR-koden, frågorna, rätt svar, ställningen och vinnarna.
// Med ?ctl=1 styrs quizzet härifrån med tangentbordet (mellanslag = nästa).

import { $, h, params, rankPlayers, fmtPts, fmtClock, fmtNum, TYPE_LABEL, avatar } from './util.js';
import { openStore, modeFromUrl } from './store.js';
import { getQuiz, imageURL } from './idb.js';
import { Driver } from './engine.js';
import { houseIcon, renderMosaic, confetti } from './visuals.js';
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

let meta, state = null, players = {}, online = {}, answers = {};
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
store.on(base + '/online', v => { online = v || {}; view?.counts?.(); });

function watchAnswers() {
  const q = state?.q;
  if (q === ansQ) return;
  ansOff?.();
  ansQ = q;
  answers = {};
  ansOff = q == null || q < 0 ? null : store.on(`${base}/answers/q${q}`, v => { answers = v || {}; view?.counts?.(); });
}

/* ------------------------------------------------------------ vyväxling */

function keyFor(s) {
  switch (s.phase) {
    case 'lobby': return 'lobby';
    case 'question': return store.now() < s.startAt ? 'intro' + s.q : 'q' + s.q;
    case 'closed': case 'reveal': return 'q' + s.q;
    case 'scores': return 'scores' + s.q;
    case 'final': return 'final';
    default: return 'x';
  }
}

function render() {
  if (!state || !meta) return;
  const key = keyFor(state);
  if (key !== viewKey) {
    const builders = { lobby: lobbyView, intro: introView, q: questionView, scores: scoresView, final: finalView };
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
        h('li', {}, h('b', {}, '2'), 'Välj ditt namn'),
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
    count.textContent = list.length ? `${list.length} ${list.length === 1 ? 'spelare är' : 'spelare är'} med` : 'Väntar på spelare…';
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

/* ------------------------------------------------------------ fråga + svar */

function fitTextClass(text) {
  const n = String(text || '').length;
  return n > 140 ? 'xs' : n > 95 ? 's' : n > 55 ? 'm' : 'l';
}

function questionView() {
  const s = state, pub = s.pub || {}, qi = s.q;
  const qq = quiz?.questions?.[qi];
  const isVbh = pub.type === 'vbh';
  const clock = h('span', { class: 'clock' });
  const bar = h('i');
  const answered = h('span', { class: 'answered' });
  let optEls = [];
  const optPill = (text, i) => h('div', { class: 'pill opt', dataset: { i } }, h('span', { class: 'opt-text' }, text));

  const el = h('div', { class: 'qview ' + (isVbh ? 'is-vbh' : 'is-generic') + ' type-' + pub.type });
  const layer = h('div', { class: 'reveal-layer' });
  let answersArea;

  if (isVbh) {
    optEls = (pub.options || []).map(optPill);
    el.append(
      h('div', { class: 'vbh-images' }, renderMosaic(qq?.images || [], W, 850, imageURL, { kenburns: true, gap: 8, reserveTop: 140 })),
      h('div', { class: 'vbh-shade' }),
      h('div', { class: 'vbh-top' },
        h('span', { class: 'qpill' }, `Fråga ${qi + 1} av ${s.total}`),
        h('span', { class: 'chalk vbh-title' }, 'Vem bor här?'),
        h('span', { class: 'vbh-meta' }, answered, clock)),
      h('div', { class: 'timebar vbh-bar' }, bar),
      answersArea = h('div', { class: 'vbh-band' },
        pub.hint ? h('div', { class: 'vbh-hint' }, pub.hint) : null,
        h('div', { class: 'opts row opts-' + optEls.length }, optEls)),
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
        h('div', { class: 'qcard-label' }, `Fråga ${qi + 1} av ${s.total}`, h('span', { class: 'qcard-type' }, TYPE_LABEL[pub.type])),
        h('div', { class: 'qcard-text ' + fitTextClass(pub.text) }, pub.text)));
    answersArea = h('div', { class: 'qanswers' });
    if (pub.type === 'mc' || pub.type === 'tf') {
      optEls = (pub.options || []).map(optPill);
      answersArea.append(h('div', { class: `opts grid opts-${optEls.length}` }, optEls));
    } else if (pub.type === 'num') {
      answersArea.append(h('div', { class: 'num-wait' },
        h('span', { class: 'chalk num-q' }, '?'),
        h('span', {}, 'Skriv din gissning i mobilen'),
        pub.unit ? h('span', { class: 'unit-chip' }, pub.unit) : null));
    } else if (pub.type === 'order') {
      answersArea.append(orderBlock((pub.items || []).map(it => it.text), pub.labels, false));
    }
    el.append(card,
      h('div', { class: 'qtime' }, h('span', { class: 'qtime-label' }, 'Tid kvar'), h('div', { class: 'timebar' }, bar), clock, answered),
      answersArea);
  }
  el.append(layer);

  let lastPhase = null;
  function phase(p) {
    if (p === lastPhase) return;
    lastPhase = p;
    el.dataset.phase = p;
    layer.replaceChildren();
    if (p === 'closed') {
      layer.append(h('div', { class: 'chalk stamp stamp-time', style: { '--rot': '-5deg' } }, 'Tiden är ute!'));
    }
    if (p === 'reveal') reveal();
  }

  function reveal() {
    const r = state.result || {};
    if (pub.type === 'vbh' || pub.type === 'mc' || pub.type === 'tf') {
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
    const st = state;
    if (!st || st.q !== qi) return;
    const tot = Math.max(1, st.endAt - st.startAt);
    const rem = st.phase === 'question' ? Math.max(0, st.endAt - store.now()) : 0;
    bar.style.transform = `scaleX(${Math.min(1, rem / tot)})`;
    clock.textContent = fmtClock(rem);
    el.classList.toggle('hurry', st.phase === 'question' && rem < 5500);
  }

  function counts() {
    const skip = new Set(pub.skip || []);
    const total = Object.keys(players).filter(pid => !skip.has(pid)).length;
    const n = Object.keys(answers).filter(pid => players[pid] && !skip.has(pid)).length;
    answered.textContent = `${n}/${total} har svarat`;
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

/* ------------------------------------------------------------ ställning */

function scoresView() {
  const q = state.q;
  const ranking = rankPlayers(players);
  const gained = p => (p.last && p.last.q === q ? Number(p.last.pts) || 0 : 0);
  const prevOrder = [...ranking].sort((a, b) => (b.score - gained(b)) - (a.score - gained(a)) || a.name.localeCompare(b.name, 'sv'));
  const prevIdx = new Map(prevOrder.map((p, i) => [p.pid, i]));
  const MAX = 8, ROW = 86, GAP = 12, TOP = 0;
  const y = i => TOP + Math.min(i, MAX) * (ROW + GAP);

  const rows = h('div', { class: 'score-rows', style: { height: MAX * (ROW + GAP) + 'px' } });
  const shown = ranking.slice(0, MAX);
  const items = shown.map(p => {
    const scoreEl = h('span', { class: 'sr-score' }, fmtPts(p.score - gained(p)));
    const row = h('div', { class: 'score-row', style: { top: y(prevIdx.get(p.pid)) + 'px', opacity: prevIdx.get(p.pid) >= MAX ? 0 : 1 } },
      h('span', { class: 'chalk sr-rank' }, String(p.rank)),
      avatar(p.name, 'sr-av'),
      h('span', { class: 'sr-name' }, p.name),
      gained(p) ? h('span', { class: 'sr-plus' }, '+' + fmtPts(gained(p))) : h('span', { class: 'sr-plus zero' }),
      scoreEl);
    return { p, row, scoreEl };
  });
  rows.append(...items.map(i => i.row));

  const el = h('div', { class: 'scores' },
    h('div', { class: 'scores-head' },
      h('h1', { class: 'chalk' }, 'Ställningen'),
      h('span', { class: 'muted' }, `efter fråga ${q + 1} av ${state.total}`)),
    rows,
    ranking.length > MAX ? h('div', { class: 'scores-more' }, `+ ${ranking.length - MAX} till. Kolla din placering i mobilen.`) : null,
  );

  const timers = [];
  timers.push(setTimeout(() => {
    items.forEach(({ p, row, scoreEl }, i) => {
      row.style.top = y(i) + 'px';
      row.style.opacity = 1;
      const from = p.score - gained(p), to = p.score, t0 = performance.now();
      const anim = now => {
        const f = Math.min(1, (now - t0) / 900);
        scoreEl.textContent = fmtPts(from + (to - from) * (1 - Math.pow(1 - f, 3)));
        if (f < 1) requestAnimationFrame(anim);
      };
      requestAnimationFrame(anim);
    });
  }, 900));
  return { el, destroy: () => timers.forEach(clearTimeout) };
}

/* ------------------------------------------------------------ vinnare */

function finalView() {
  const ranking = rankPlayers(players);
  const canvas = h('canvas', { class: 'confetti', width: W, height: H });
  const spot = (p, place) => p ? h('div', { class: `podium-spot place-${place}` },
    avatar(p.name, 'pod-av'),
    h('div', { class: 'pod-name' }, p.name),
    h('div', { class: 'pod-score' }, fmtPts(p.score) + ' p'),
    h('div', { class: 'pod-block' }, h('span', { class: 'chalk' }, String(p.rank)))) : h('div', { class: `podium-spot place-${place} empty` });

  const rest = ranking.slice(3, 10);
  const el = h('div', { class: 'final' },
    canvas,
    h('h1', { class: 'chalk final-title' }, 'Vinnare!'),
    h('div', { class: 'podium' }, spot(ranking[1], 2), spot(ranking[0], 1), spot(ranking[2], 3)),
    rest.length ? h('div', { class: 'final-rest' }, rest.map(p => h('span', {}, h('b', {}, p.rank + '.'), ' ', p.name, ' ', h('span', { class: 'muted' }, fmtPts(p.score))))) : null,
  );
  let stop = null;
  const t = setTimeout(() => { stop = confetti(canvas); }, 3000);
  return { el, destroy: () => { clearTimeout(t); stop?.(); } };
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
