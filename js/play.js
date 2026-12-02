// Mobilen: gå med via QR-koden, välj namn och svara.

import { $, h, params, uid, norm, rankPlayers, fmtPts, fmtClock, fmtNum, ordinal, TYPE_LABEL, avatar, parseNumber } from './util.js';
import { openStore, modeFromUrl } from './store.js';
import { houseIcon, confetti } from './visuals.js';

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

if (mode === 'local') document.body.prepend(h('div', { class: 'banner-local' }, 'Testläge – fungerar bara på den här datorn'));

if (!code) codeEntry(); else start();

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
    err ? h('p', { class: 'err' }, err) : h('p', { class: 'muted' }, 'Skriv koden som syns på storskärmen'),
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
    if (pid && players[pid] && !presenceOff) presenceOff = store.presence(`${base}/online/${pid}`);
    render(true);
  });
  setTimeout(() => { if (!metaLoaded) app.querySelector('.muted') && (app.querySelector('.muted').textContent = 'Det tar tid att ansluta… Kolla nätet.'); }, 6000);
  (function loop() { view?.tick?.(); checkIntro(); requestAnimationFrame(loop); })();
}

function me() { return pid ? players[pid] : null; }

function myRank() {
  const r = rankPlayers(players);
  const i = r.findIndex(p => p.pid === pid);
  return i >= 0 ? { rank: r[i].rank, of: r.length, list: r, idx: i } : null;
}

/* ------------------------------------------------------------ vyval */

function keyFor() {
  if (!meta || !state) return 'wait';
  if (!pid || !players[pid]) return 'join';
  const s = state;
  switch (s.phase) {
    case 'lobby': return 'lobby';
    case 'question': return (store.now() < s.startAt ? 'intro' : 'q') + s.q + ':' + s.startAt;
    case 'closed': return 'q' + s.q + ':' + s.startAt;
    case 'reveal': return 'reveal' + s.q;
    case 'scores': return 'scores' + s.q;
    case 'final': return 'final';
  }
  return 'wait';
}

function render(fromPlayers = false) {
  const key = keyFor();
  if (key !== screenKey) {
    screenKey = key;
    view?.destroy?.();
    const k = key.replace(/[\d:]+$/, '');
    const fn = { wait: waitView, join: joinView, lobby: lobbyView, intro: introView, q: questionView, reveal: revealView, scores: scoresView, final: finalView }[k] || waitView;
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

/* ------------------------------------------------------------ gemensamma bitar */

function scoreRow() {
  const val = h('b', {});
  const rk = h('b', {});
  const el = h('div', { class: 'ph-score' },
    h('div', { class: 'ph-score-half' }, h('span', { class: 'you' }, 'Du'), val),
    h('div', { class: 'ph-score-half right' }, rk, h('span', { class: 'you' }, 'plats')));
  const update = () => {
    val.textContent = fmtPts(me()?.score || 0);
    const r = myRank();
    rk.textContent = r ? ordinal(r.rank) : '–';
  };
  update();
  return { el, update };
}

function foot(text) { return h('div', { class: 'ph-foot' }, text); }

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
      return h('button', { class: 'pill name-pill' + (owner ? ' taken' : ''), onclick: () => pick(n, owner) },
        avatar(n), h('span', { class: 'nm' }, n), owner ? h('small', {}, 'med') : null);
    }));
  }
  async function pick(name, owner) {
    if (owner) {
      if (!confirm(`${name} är redan med, kanske på en annan mobil. Är det du? Då fortsätter du som ${name} här.`)) return;
      return join(name, owner);
    }
    return join(name);
  }
  async function joinCustom() {
    const name = custom.value.trim().replace(/\s+/g, ' ');
    if (name.length < 2) { err.textContent = 'Skriv ditt namn.'; err.hidden = false; return; }
    const owner = takenBy(name);
    if (owner) { err.textContent = 'Det namnet är redan taget. Lägg till en bokstav från efternamnet.'; err.hidden = false; return; }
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
  keepAwake();
  render();
}

let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && pid) keepAwake(); });
document.addEventListener('click', () => { if (pid) keepAwake(); }, { once: false, passive: true });

/* ------------------------------------------------------------ lobby */

function lobbyView() {
  const n = h('span');
  const el = h('div', { class: 'ph center' },
    avatar(me().name, 'big-av'),
    h('h1', { class: 'chalk ph-title' }, 'Du är med!'),
    h('p', { class: 'lead' }, me().name),
    h('p', { class: 'muted' }, 'Quizzet börjar snart. Titta på storskärmen.'),
    h('p', { class: 'muted small' }, n),
    h('button', { class: 'linkish', onclick: () => { if (confirm('Byta namn? Du går ur och väljer namn igen.')) leave(); } }, 'Fel namn?'));
  const update = () => { n.textContent = `${Object.keys(players).length} spelare är med`; };
  update();
  return { el, update };
}

async function leave() {
  const old = pid;
  presenceOff?.(); presenceOff = null;
  mem.removeItem('julquiz_pid_' + code);
  pid = null;
  await store.update(base, { [`players/${old}`]: null, [`online/${old}`]: null });
  render();
}

/* ------------------------------------------------------------ intro */

function introView() {
  const s = state, pub = s.pub || {};
  navigator.vibrate?.(40);
  return {
    el: h('div', { class: 'ph center intro' },
      pub.type === 'vbh' ? houseIcon(120) : null,
      h('div', { class: 'chalk ph-big' }, `Fråga ${s.q + 1}`),
      h('div', { class: 'label-green big-label' }, TYPE_LABEL[pub.type] || ''),
      h('p', { class: 'muted' }, 'Titta på storskärmen'),
      foot(`Fråga ${s.q + 1} av ${s.total}`)),
  };
}

/* ------------------------------------------------------------ fråga */

const ansKey = () => `julquiz_ans_${code}_${state.q}_${state.startAt}`;

function questionView() {
  const s = state, pub = s.pub || {}, qi = s.q;
  const skip = (pub.skip || []).includes(pid);
  let answered = null;
  try { answered = JSON.parse(mem.getItem(ansKey()) || 'null'); } catch {}

  const sc = scoreRow();
  const bar = h('i');
  const clock = h('span', { class: 'clock' });
  const status = h('p', { class: 'ph-status' });
  const area = h('div', { class: 'ph-answers' });

  const card = h('div', { class: 'ph-card' + (pub.type === 'vbh' ? ' vbh' : '') },
    h('div', { class: 'label-green' }, `Fråga ${qi + 1}`),
    pub.type === 'vbh'
      ? h('div', { class: 'ph-card-vbh' }, h('div', { class: 'chalk vbh-q' }, 'Vem bor här?'), pub.hint ? h('p', { class: 'hint' }, pub.hint) : null)
      : h('div', { class: 'ph-q' }, pub.text));

  const el = h('div', { class: 'ph qphase' },
    card, sc.el,
    h('div', { class: 'ph-time' }, h('span', {}, 'Tid kvar'), h('div', { class: 'timebar' }, bar), clock),
    area, status,
    foot(`Fråga ${qi + 1} av ${s.total}`));

  let pills = [];

  async function submit(v) {
    if (answered != null || skip) return;
    if (state.phase !== 'question' || store.now() > state.endAt + 300) return;
    answered = { v };
    mem.setItem(ansKey(), JSON.stringify(answered));
    navigator.vibrate?.(20);
    paint();
    try {
      await store.set(`${base}/answers/q${qi}/${pid}`, { v, t: store.ts() });
    } catch (e) {
      // Finns redan ett svar (t.ex. från en annan flik) – då räknas det
      console.warn(e);
    }
  }

  function build() {
    if (skip) {
      area.replaceChildren(h('div', { class: 'own-home' },
        h('div', { class: 'big-emoji' }, '🤫'),
        h('h2', {}, 'Det här är ditt hem!'),
        h('p', { class: 'muted' }, 'Håll pokerfacet. Du får inga poäng på den här frågan, men inte heller några minus.')));
      return;
    }
    if (pub.type === 'vbh' || pub.type === 'mc' || pub.type === 'tf') {
      pills = (pub.options || []).map((o, i) => h('button', { class: 'pill ph-opt', onclick: () => submit(i) }, o));
      area.replaceChildren(h('div', { class: 'ph-opts' + (pub.type === 'tf' ? ' tf' : '') }, pills));
    } else if (pub.type === 'num') {
      const input = h('input', { class: 'num-input', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Din gissning' });
      const send = () => {
        const n = parseNumber(input.value);
        if (!isFinite(n)) { input.classList.add('bad'); input.focus(); return; }
        submit(n);
      };
      input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
      input.addEventListener('input', () => input.classList.remove('bad'));
      area.replaceChildren(h('div', { class: 'num-box' },
        h('div', { class: 'num-row' }, input, pub.unit ? h('span', { class: 'unit' }, pub.unit) : null),
        h('button', { class: 'pill primary big-pill', onclick: send }, 'Skicka')));
      setTimeout(() => input.focus(), 50);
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
      else {
        const v = answered.v;
        const shown = Array.isArray(v) ? v.map(i => (pub.items || []).find(it => it.i === i)?.text).join(' → ') : fmtNum(v) + (pub.unit ? ' ' + pub.unit : '');
        area.replaceChildren(h('div', { class: 'sent-box' }, h('span', { class: 'muted small' }, 'Ditt svar'), h('b', {}, shown)));
      }
      status.textContent = 'Svar skickat! Titta på storskärmen.';
    } else if (closed && !skip) {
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
    update() { sc.update(); paint(); },
  };
}

/* ------------------------------------------------------------ rätt svar */

function correctLine(pub, r) {
  switch (pub.type) {
    case 'vbh': return h('p', { class: 'correct-line' }, h('span', { class: 'muted' }, 'Här bor '), h('b', {}, r.resident || r.correctText));
    case 'mc': case 'tf': return h('p', { class: 'correct-line' }, h('span', { class: 'muted' }, 'Rätt svar: '), h('b', {}, r.correctText));
    case 'num': return h('p', { class: 'correct-line' }, h('span', { class: 'muted' }, 'Rätt svar: '), h('b', {}, fmtNum(r.correct) + (r.unit ? ' ' + r.unit : '')));
    case 'order': return h('ol', { class: 'correct-order' }, (r.correctTexts || []).map(t => h('li', {}, t)));
  }
  return null;
}

function revealView() {
  const wrap = h('div', { class: 'ph center reveal' });
  let lastSig = null, vibrated = false;
  function build() {
    const s = state, pub = s.pub || {}, r = s.result || {};
    const last = me()?.last;
    const mine = last && last.q === s.q ? last : null;
    const sig = JSON.stringify([mine, me()?.score, myRank()?.rank]);
    if (sig === lastSig) return;
    lastSig = sig;
    let icon = '–', title = 'Inget svar', cls = 'none';
    if (mine?.skip) { icon = '🤫'; title = 'Ditt hem!'; cls = 'skip'; }
    else if (mine?.ok) { icon = '✓'; title = pub.type === 'num' ? (mine.pts >= 1000 && r.exact ? 'Exakt rätt!' : 'Närmast!') : 'Rätt!'; cls = 'ok'; }
    else if (mine && !mine.none && mine.pts > 0) {
      icon = '≈'; cls = 'part';
      title = pub.type === 'num' ? 'Bra gissat!' : 'Nästan!';
    }
    else if (mine && !mine.none) {
      icon = '✕'; cls = 'bad';
      title = pub.type === 'order' ? 'Fel ordning' : pub.type === 'num' ? 'Inte närmast' : 'Fel svar';
    }
    if (cls === 'ok' && !vibrated) { vibrated = true; navigator.vibrate?.([30, 40, 30]); }
    const sc = scoreRow();
    wrap.className = 'ph center reveal ' + cls;
    wrap.replaceChildren(
      h('div', { class: 'res-icon' }, icon),
      h('h1', { class: 'res-title' }, title),
      mine?.pts ? h('div', { class: 'res-pts' }, '+' + fmtPts(mine.pts) + ' poäng') : h('div', { class: 'res-pts zero' }, '0 poäng'),
      correctLine(pub, r),
      sc.el,
      foot(`Fråga ${s.q + 1} av ${s.total}`));
  }
  build();
  return { el: wrap, update: build };
}

/* ------------------------------------------------------------ ställning */

function scoresView() {
  const box = h('div', { class: 'standing' });
  const update = () => {
    const r = myRank();
    if (!r) return;
    const above = r.idx > 0 ? r.list[r.idx - 1] : null;
    box.replaceChildren(
      h('div', { class: 'chalk ph-big keepcase' }, ordinal(r.rank)),
      h('p', { class: 'lead' }, `plats av ${r.of}`),
      h('div', { class: 'res-pts' }, fmtPts(me().score) + ' poäng'),
      above && above.score > me().score ? h('p', { class: 'muted' }, `${fmtPts(above.score - me().score)} poäng upp till ${above.name}`) : r.rank === 1 ? h('p', { class: 'label-green' }, 'Du leder!') : null,
      h('ol', { class: 'mini-top' }, r.list.slice(0, 5).map(p => h('li', { class: p.pid === pid ? 'me' : '' }, h('span', {}, p.rank + '.'), h('span', { class: 'nm' }, p.name), h('b', {}, fmtPts(p.score))))));
  };
  update();
  return { el: h('div', { class: 'ph center' }, h('p', { class: 'muted' }, 'Ställningen'), box, foot(`Efter fråga ${state.q + 1} av ${state.total}`)), update };
}

/* ------------------------------------------------------------ slut */

function finalView() {
  const r = myRank();
  const canvas = h('canvas', { class: 'ph-confetti', width: 400, height: 800 });
  const won = r?.rank === 1;
  const el = h('div', { class: 'ph center final' },
    won ? canvas : null,
    h('div', { class: 'chalk ph-big keepcase' }, won ? 'DU VANN!' : r ? `DU KOM ${ordinal(r.rank)}!` : 'SLUT!'),
    h('div', { class: 'res-pts' }, fmtPts(me()?.score || 0) + ' poäng'),
    r ? h('ol', { class: 'mini-top' }, r.list.slice(0, 5).map(p => h('li', { class: p.pid === pid ? 'me' : '' }, h('span', {}, p.rank + '.'), h('span', { class: 'nm' }, p.name), h('b', {}, fmtPts(p.score))))) : null,
    h('p', { class: 'muted' }, 'Tack för att du var med. God jul!'));
  let stop = null;
  if (won) setTimeout(() => { stop = confetti(canvas, { count: 70 }); }, 300);
  return { el, destroy: () => stop?.() };
}
