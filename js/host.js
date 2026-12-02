// Programledarvyn: Ida styr kvällen härifrån på sin dator.
// Storskärmen öppnas i ett eget fönster som dras till TV:n.

import { $, h, params, rankPlayers, fmtPts, fmtClock, fmtNum, TYPE_LABEL, avatar } from './util.js';
import { openStore, modeFromUrl } from './store.js';
import { getQuiz, imageURL } from './idb.js';
import { Driver, questionTime } from './engine.js';
import { houseIcon } from './visuals.js';

const P = params();
const code = (P.get('game') || '').toUpperCase();
const quizId = P.get('quiz');
const mode = modeFromUrl();
const app = $('#app');

const store = await openStore(mode);
const quiz = quizId ? await getQuiz(quizId) : null;

if (!quiz || !code) {
  app.replaceChildren(h('div', { class: 'fatal' }, h('h1', {}, 'Quizzet hittades inte'),
    h('p', {}, 'Programledarvyn måste öppnas på datorn där quizzet byggdes.'), h('a', { class: 'btn', href: './' }, 'Till startsidan')));
  throw new Error('no quiz');
}

const extra = mode === 'local' ? '&local=1' : '';
const screenURL = `screen.html?game=${code}&quiz=${quiz.id}${extra}`;
const playURL = new URL(`play.html?g=${code}${extra}`, location.href).href;

let raf = 0;
function scheduleRender() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; renderAll(); }); }

const driver = new Driver(store, code, quiz, () => scheduleRender());
driver.start();

let connected = true;
store.onConnection(c => { connected = c; scheduleRender(); });

/* ------------------------------------------------------------ layout */

const nextBtn = h('button', { class: 'next-btn', onclick: () => driver.next() });
const nowBox = h('section', { class: 'now' });
const playersBox = h('section', { class: 'players' });
const statusEl = h('span', { class: 'conn' });

app.replaceChildren(
  mode === 'local' ? h('div', { class: 'banner-local' }, 'Testläge: allt körs i den här webbläsaren. Öppna testmobiler för att spela själv.') : null,
  h('header', { class: 'host-top' },
    houseIcon(46),
    h('div', { class: 'host-title' }, h('strong', {}, quiz.title), h('span', {}, 'Kod ', h('b', {}, code), ' · ', statusEl)),
    h('span', { class: 'grow' }),
    h('button', { class: 'btn primary', onclick: openScreen }, 'Öppna storskärmen'),
    mode === 'local'
      ? h('button', { class: 'btn', onclick: openTestPlayer }, '+ Testmobil')
      : h('button', { class: 'btn', onclick: copyLink }, 'Kopiera spellänken'),
    h('button', { class: 'btn ghost', onclick: restart }, 'Börja om'),
    h('a', { class: 'btn ghost', href: './#/q/' + quiz.id }, 'Avsluta'),
  ),
  h('main', { class: 'host-main' },
    h('div', { class: 'host-left' }, nowBox, nextBtn,
      h('p', { class: 'tip' }, 'Mellanslag = nästa. Storskärmen: dra fönstret till TV:n och tryck F för helskärm. Ingen andra skärm? Öppna ',
        h('a', { href: screenURL + '&ctl=1', target: '_blank' }, 'storskärmen med tangentbordsstyrning'), ' och styr därifrån i stället.')),
    playersBox,
  ),
);

function openScreen() {
  window.open(screenURL, 'julquiz-screen', 'popup,width=1280,height=720');
}
let testN = 0;
function openTestPlayer() {
  testN++;
  window.open(playURL, 'julquiz-test-' + testN, `popup,width=400,height=820,left=${80 + testN * 40},top=${40 + testN * 30}`);
}
async function copyLink() {
  try { await navigator.clipboard.writeText(playURL); alert('Länken är kopierad:\n' + playURL); } catch { prompt('Spellänk:', playURL); }
}
async function restart() {
  if (!confirm('Börja om från början? Alla poäng nollställs, men spelarna är kvar.')) return;
  await driver.restart();
}

addEventListener('keydown', e => {
  if (e.target.closest('input, textarea, select')) return;
  if (e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); driver.next(); }
  if (e.key === '+') driver.addTime(10);
});

/* ------------------------------------------------------------ rendering */


const PHASE_TEXT = {
  lobby: 'Väntar på spelare',
  question: 'Frågan pågår',
  closed: 'Tiden är ute',
  reveal: 'Rätt svar visas',
  scores: 'Ställningen visas',
  final: 'Vinnarna visas',
};

function answerText(q, s) {
  if (!q) return '';
  switch (q.type) {
    case 'vbh': return q.resident || '–';
    case 'mc': return (q.options || [])[Number(q.correct)] || '–';
    case 'tf': return q.correct === false ? 'Falskt' : 'Sant';
    case 'num': return fmtNum(Number(q.correct)) + (q.unit ? ' ' + q.unit : '');
    case 'order': return (q.items || []).filter(Boolean).join(' → ');
  }
  return '';
}

function questionSummary(q) {
  if (!q) return null;
  const thumbs = h('div', { class: 'thumbs' });
  const ids = q.type === 'vbh' ? (q.images || []).map(i => i.id) : q.image?.id ? [q.image.id] : [];
  for (const id of ids) {
    const t = h('span', { class: 'thumb' });
    imageURL(id).then(u => { if (u) t.style.backgroundImage = `url("${u}")`; });
    thumbs.append(t);
  }
  return h('div', { class: 'qsum' },
    ids.length ? thumbs : null,
    h('div', {},
      h('div', { class: 'qsum-type' }, TYPE_LABEL[q.type]),
      h('div', { class: 'qsum-text' }, q.type === 'vbh' ? (q.text ? 'Ledtråd: ' + q.text : 'Vem bor här?') : q.text)));
}

function renderAll() {
  const s = driver.state;
  statusEl.textContent = connected ? (mode === 'local' ? 'testläge' : 'uppkopplad') : 'ingen anslutning!';
  statusEl.className = 'conn' + (connected ? '' : ' bad');
  if (!s) { nowBox.replaceChildren(h('p', {}, 'Ansluter…')); return; }

  const qi = s.q;
  const q = quiz.questions[qi];
  const nextQ = s.phase === 'lobby' ? quiz.questions[0] : quiz.questions[qi + 1];
  const onlineCount = Object.keys(driver.players).filter(pid => driver.online[pid]).length;
  const totalPlayers = Object.keys(driver.players).length;

  const parts = [];
  parts.push(h('div', { class: 'now-head' },
    h('span', { class: 'phase-pill phase-' + s.phase }, PHASE_TEXT[s.phase] || s.phase),
    qi >= 0 && s.phase !== 'lobby' ? h('span', { class: 'qnum' }, `Fråga ${qi + 1} av ${quiz.questions.length}`) : null,
    h('span', { class: 'grow' }),
    h('span', { class: 'muted' }, `${totalPlayers} spelare (${onlineCount} uppkopplade)`)));

  if (s.phase === 'lobby') {
    parts.push(h('div', { class: 'lobby-info' },
      h('p', {}, 'Storskärmen visar QR-koden. När alla är med trycker du på knappen.'),
      h('p', { class: 'muted small' }, 'Spellänk: ', h('code', {}, playURL))));
  }

  if (q && s.phase !== 'lobby' && s.phase !== 'final') {
    parts.push(questionSummary(q));
    parts.push(h('div', { class: 'answer-key' }, h('span', {}, 'Rätt svar'), h('b', {}, answerText(q, s))));
  }

  if (s.phase === 'question' || s.phase === 'closed') {
    const answered = driver.answeredPids();
    const skip = driver.skipSet();
    const eligible = Object.keys(driver.players).filter(pid => !skip.has(pid));
    const now = store.now();
    const live = now >= s.startAt;
    const rem = s.phase === 'question' ? Math.max(0, (live ? s.endAt : s.startAt) - now) : 0;
    const missing = eligible.filter(pid => !driver.answers[pid]).map(pid => driver.players[pid]?.name).filter(Boolean);
    parts.push(h('div', { class: 'progress' },
      h('div', { class: 'progress-row' },
        h('b', { class: 'big' }, `${answered.length}/${eligible.length}`), h('span', {}, 'har svarat'),
        h('span', { class: 'grow' }),
        s.phase === 'question' ? h('span', { class: 'timer js-timer' }, live ? fmtClock(rem) : 'Startar…') : h('span', { class: 'timer' }, 'Stängd'),
        s.phase === 'question' ? h('button', { class: 'btn small', onclick: () => driver.addTime(10) }, '+10 s') : null),
      h('div', { class: 'timebar' }, h('i', { style: { transform: `scaleX(${eligible.length ? answered.length / eligible.length : 0})` } })),
      missing.length && missing.length <= 40 ? h('p', { class: 'missing' }, h('span', { class: 'muted' }, 'Inte svarat: '), missing.join(', ')) : null,
      skip.size ? h('p', { class: 'muted small' }, 'Bor här och svarar inte: ', [...skip].map(pid => driver.players[pid]?.name).filter(Boolean).join(', ')) : null,
    ));
  }

  if (s.phase === 'reveal' && s.result) {
    const r = s.result;
    parts.push(h('div', { class: 'result-line' },
      r.answered ? `${r.nCorrect}/${r.answered} ${s.pub?.type === 'num' ? 'närmast' : 'rätt'}` : 'Ingen svarade',
      s.pub?.type === 'num' && r.best?.length ? h('span', { class: 'muted' }, ' · Närmast: ' + r.best.map(b => `${b.name} (${fmtNum(b.v)})`).join(', ')) : null));
  }

  if (nextQ && s.phase !== 'final' && s.phase !== 'question' && s.phase !== 'closed') {
    parts.push(h('div', { class: 'upnext' }, h('span', { class: 'muted' }, 'Nästa fråga: '),
      `${TYPE_LABEL[nextQ.type]} `, h('span', { class: 'muted' }, nextQ.type === 'vbh' ? `(${nextQ.resident || '?'})` : `(${(nextQ.text || '').slice(0, 60)})`),
      h('span', { class: 'muted' }, ` · ${questionTime(nextQ)} s`)));
  }
  if (s.phase === 'final') parts.push(h('p', { class: 'lobby-info' }, 'Quizzet är slut. Grattis till vinnarna!'));

  nowBox.replaceChildren(...parts.filter(Boolean));

  const label = driver.nextLabel();
  nextBtn.replaceChildren(h('span', {}, label), h('small', {}, 'mellanslag'));
  nextBtn.disabled = s.phase === 'final' || (s.phase === 'lobby' && !quiz.questions.length);

  // ställning
  const ranking = rankPlayers(driver.players);
  playersBox.replaceChildren(
    h('h2', {}, 'Ställning'),
    ranking.length ? h('ol', { class: 'rank-list' }, ranking.map(p => h('li', {},
      h('span', { class: 'rk' }, p.rank),
      h('span', { class: 'dot' + (driver.online[p.pid] ? ' on' : '') }),
      avatar(p.name),
      h('span', { class: 'nm' }, p.name),
      p.last && p.last.q === s.q && s.phase !== 'question' && s.phase !== 'closed' && p.last.pts ? h('span', { class: 'plus' }, '+' + fmtPts(p.last.pts)) : null,
      h('span', { class: 'sc' }, fmtPts(p.score)),
      h('button', { class: 'kick', title: 'Ta bort spelaren', onclick: () => { if (confirm(`Ta bort ${p.name} från spelet?`)) driver.kick(p.pid); } }, '✕'),
    ))) : h('p', { class: 'muted' }, 'Ingen har gått med än.'),
  );
}

// Uppdatera timern utan att rita om allt
setInterval(() => {
  const s = driver.state;
  if (!s || s.phase !== 'question') return;
  const t = $('.js-timer');
  const now = store.now();
  if (t) t.textContent = now >= s.startAt ? fmtClock(s.endAt - now) : 'Startar…';
  if (now >= s.startAt && t?.textContent === 'Startar…') scheduleRender();
}, 250);
setInterval(scheduleRender, 1000);
