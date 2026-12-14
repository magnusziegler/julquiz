// Programledarvyn: Ida styr kvällen härifrån på sin dator.
// Storskärmen öppnas i ett eget fönster som dras till TV:n.

import { $, h, params, rankPlayers, fmtPts, fmtClock, fmtNum, TYPE_LABEL, avatar } from './util.js';
import { openStore, modeFromUrl } from './store.js';
import { getQuiz, imageURL, imageDataURL } from './idb.js';
import { Driver, mediaIds } from './engine.js';
import { houseIcon } from './visuals.js';
import qrcode from '../vendor/qrcode.mjs';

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

const driver = new Driver(store, code, quiz, () => { scheduleRender(); if (driver.state?.view === 'phone') ensureMedia(); });
driver.start();

/* ------------------------------------------------------------ bilder till mobilerna (mobilläget) */

const mediaKey = 'julquiz_media_' + code;
let mediaDone = new Set();
try { mediaDone = new Set(JSON.parse(localStorage.getItem(mediaKey) || '[]')); } catch {}
const allMedia = mediaIds(quiz);
let mediaBusy = false, mediaError = '';
const mediaLeft = () => (mode === 'local' ? 0 : allMedia.filter(id => !mediaDone.has(id)).length);

async function ensureMedia() {
  if (mediaBusy || mode === 'local' || !mediaLeft()) return;
  mediaBusy = true;
  mediaError = '';
  scheduleRender();
  try {
    for (const id of allMedia) {
      if (mediaDone.has(id)) continue;
      const data = await imageDataURL(id);
      if (data) await store.set(`games/${code}/qlog/media/${id}`, data);
      mediaDone.add(id);
      try { localStorage.setItem(mediaKey, JSON.stringify([...mediaDone])); } catch {}
      scheduleRender();
    }
  } catch (e) {
    console.error(e);
    mediaError = 'Bilderna kunde inte skickas: ' + (e.message || e);
  } finally {
    mediaBusy = false;
    scheduleRender();
  }
}

function viewSwitch() {
  const v = driver.state?.view || 'tv';
  const left = mediaLeft();
  return h('div', { class: 'view-switch' },
    h('span', { class: 'vs-label' }, 'Var visas bilderna och frågorna?'),
    h('div', { class: 'seg' },
      h('button', { class: v !== 'phone' ? 'on' : '', onclick: () => driver.setView('tv') }, '📺 Storskärm'),
      h('button', { class: v === 'phone' ? 'on' : '', onclick: () => driver.setView('phone') }, '📱 Alla ser på mobilen')),
    v === 'phone'
      ? h('span', { class: 'vs-status' + (mediaError ? ' bad' : left ? '' : ' ok') },
        mediaError || (left ? `Skickar bilder till mobilerna… ${allMedia.length - left}/${allMedia.length}` : '✓ Bilderna finns i mobilerna'))
      : null);
}

let connected = true;
store.onConnection(c => { connected = c; scheduleRender(); });

/* ------------------------------------------------------------ layout */

const nextBtn = h('button', { class: 'next-btn', onclick: () => driver.next() });
const nowBox = h('section', { class: 'now' });
const playersBox = h('section', { class: 'players' });
const statusEl = h('span', { class: 'conn' });
const viewBox = h('div');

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
    h('div', { class: 'host-left' }, viewBox, nowBox, nextBtn,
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
  gradeintro: 'Dags att rätta',
  review: 'Rättning: frågan visas',
  reveal: 'Rättning: rätt svar visas',
  graded: 'Allt är rättat',
  final: 'Vinnaren visas',
  gallery: 'Allas selfies visas',
};

let showScores = false;

function answerText(q) {
  if (!q) return '';
  switch (q.type) {
    case 'vbh': return q.resident || '–';
    case 'mc': return (q.options || [])[Number(q.correct)] || '–';
    case 'tf': return q.correct === false ? 'Falskt' : 'Sant';
    case 'num': return fmtNum(Number(q.correct)) + (q.unit ? ' ' + q.unit : '');
    case 'order': return (q.items || []).filter(Boolean).join(' → ');
    case 'text': return String(q.answers || '').split(/[\n;]+/).map(x => x.trim()).filter(Boolean).join(' / ') || '–';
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
      h('div', { class: 'qsum-type' }, TYPE_LABEL[q.type], q.type === 'vbh' && q.answerMode === 'text' ? ' · skriv namnet' : ''),
      h('div', { class: 'qsum-text' }, q.type === 'vbh' ? (q.text ? 'Ledtråd: ' + q.text : 'Vem bor här?') : q.text)));
}

function approvalBox(s) {
  const groups = driver.textGroups();
  if (s.phase === 'reveal') {
    return h('div', { class: 'approve done' }, h('p', { class: 'muted small' }, 'Svaren är rättade.'));
  }
  return h('div', { class: 'approve' },
    h('div', { class: 'approve-head' }, h('b', {}, 'Skrivna svar'), h('span', { class: 'muted small' }, 'Grönt räknas som rätt. Klicka för att ändra innan du visar rätt svar.')),
    groups.length
      ? h('div', { class: 'approve-list' }, groups.map(g => h('button', {
        class: 'ap-row' + (g.ok ? ' ok' : ''),
        onclick: () => driver.setOverride(s.q, g.key, !g.ok),
      }, h('span', { class: 'ap-mark' }, g.ok ? '✓' : '✕'), h('span', { class: 'ap-text' }, g.a),
        h('span', { class: 'ap-n' }, g.n > 1 ? `×${g.n}` : ''), g.ok !== g.auto ? h('span', { class: 'ap-manual' }, 'ändrat') : null)))
      : h('p', { class: 'muted small' }, 'Inga svar kom in på den här frågan.'));
}

function renderAll() {
  const s = driver.state;
  statusEl.textContent = connected ? (mode === 'local' ? 'testläge' : 'uppkopplad') : 'ingen anslutning!';
  statusEl.className = 'conn' + (connected ? '' : ' bad');
  if (!s) { nowBox.replaceChildren(h('p', {}, 'Ansluter…')); return; }

  const qi = s.q;
  const q = quiz.questions[qi];
  const onlineCount = Object.keys(driver.players).filter(pid => driver.online[pid]).length;
  const totalPlayers = Object.keys(driver.players).length;
  const grading = s.phase === 'review' || s.phase === 'reveal';

  const parts = [];
  parts.push(h('div', { class: 'now-head' },
    h('span', { class: 'phase-pill phase-' + s.phase }, PHASE_TEXT[s.phase] || s.phase),
    qi >= 0 ? h('span', { class: 'qnum' }, `${grading ? 'Rättning · ' : ''}Fråga ${qi + 1} av ${quiz.questions.length}`) : null,
    h('span', { class: 'grow' }),
    h('span', { class: 'muted' }, `${totalPlayers} spelare (${onlineCount} uppkopplade)`)));

  if (s.phase === 'lobby') {
    const qr = qrcode(0, 'M');
    qr.addData(playURL);
    qr.make();
    parts.push(h('div', { class: 'lobby-info lobby-qr-row' },
      h('div', { class: 'host-qr', html: qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) }),
      h('div', {},
        h('p', {}, (s.view === 'phone'
          ? 'Mobilläget: alla ser bilder, frågor och rättning i sin egen mobil. Visa QR-koden här från datorn, eller dela länken.'
          : 'Storskärmen visar QR-koden. Finns ingen storskärm? Välj ”Alla ser på mobilen” uppe till höger.')),
        h('p', {}, 'Alla väljer namn och tar en julselfie. När alla är med trycker du på knappen.'),
        h('p', { class: 'muted small' }, 'Kod ', h('b', {}, code), ' · ', h('code', {}, playURL)))));
  }

  if (q && qi >= 0) {
    parts.push(questionSummary(q));
    parts.push(h('div', { class: 'answer-key' }, h('span', {}, 'Rätt svar'), h('b', {}, answerText(q))));
  }

  if (s.phase === 'question' || s.phase === 'closed') {
    const answered = driver.answeredPids();
    const skip = driver.skipSet();
    const eligible = Object.keys(driver.players);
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
      skip.size ? h('p', { class: 'muted small' }, 'Bor här (svarar som alla andra, men svaret räknas inte): ', [...skip].map(pid => driver.players[pid]?.name).filter(Boolean).join(', ')) : null,
    ));
  }

  if (grading && s.pub?.mode === 'text') parts.push(approvalBox(s));

  if (s.phase === 'reveal' && s.result) {
    const r = s.result;
    parts.push(h('div', { class: 'result-line' },
      r.answered ? `${r.nCorrect}/${r.answered} ${s.pub?.type === 'num' ? 'närmast' : 'rätt'}` : 'Ingen svarade',
      s.pub?.type === 'num' && r.best?.length ? h('span', { class: 'muted' }, ' · Närmast: ' + r.best.map(b => `${b.name} (${fmtNum(b.v)})`).join(', ')) : null));
  }

  if (s.phase === 'closed' && qi >= quiz.questions.length - 1) {
    parts.push(h('p', { class: 'lobby-info' }, 'Det var sista frågan! Nu rättar ni tillsammans, en fråga i taget.'));
  }
  if (s.phase === 'graded') {
    parts.push(h('p', { class: 'lobby-info' }, 'Allt är rättat. Tryck på knappen när det är dags. Storskärmen kör trumvirvel, trean, tvåan och sist vinnaren med sin selfie.'));
  }
  if (s.phase === 'final' || s.phase === 'gallery') {
    parts.push(h('div', { class: 'lobby-info' },
      h('p', {}, 'Grattis till vinnarna!'),
      h('button', {
        class: 'btn small danger', onclick: async () => {
          if (!confirm('Radera allas selfies och hemmens bilder från Firebase? Gör det när quizzet är helt klart. Det går inte att ångra.')) return;
          const n = await driver.deleteSelfies();
          await driver.deleteMedia();
          mediaDone = new Set();
          alert(`Klart! ${n} selfies och bilderna i mobilerna är raderade.`);
        },
      }, 'Radera selfies och bilder')));
  }

  nowBox.replaceChildren(...parts.filter(Boolean));
  viewBox.replaceChildren(viewSwitch());

  const label = driver.nextLabel();
  nextBtn.replaceChildren(h('span', {}, label), h('small', {}, 'mellanslag'));
  nextBtn.disabled = s.phase === 'gallery' || (s.phase === 'lobby' && !quiz.questions.length);
  nextBtn.classList.toggle('winner', s.phase === 'graded');

  // ställning (dold som standard, så att ingen råkar se den)
  const ranking = rankPlayers(driver.players);
  playersBox.replaceChildren(
    h('div', { class: 'players-head' },
      h('h2', {}, 'Spelare'),
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: showScores, onchange: e => { showScores = e.target.checked; scheduleRender(); } }), 'Visa poäng')),
    ranking.length ? h('ol', { class: 'rank-list' }, (showScores ? ranking : [...ranking].sort((a, b) => a.name.localeCompare(b.name, 'sv'))).map(p => h('li', {},
      showScores ? h('span', { class: 'rk' }, p.rank) : null,
      h('span', { class: 'dot' + (driver.online[p.pid] ? ' on' : '') }),
      avatar(p.name),
      h('span', { class: 'nm' }, p.name),
      showScores && p.last && p.last.q === s.q && s.phase === 'reveal' && p.last.pts ? h('span', { class: 'plus' }, '+' + fmtPts(p.last.pts)) : null,
      showScores ? h('span', { class: 'sc' }, fmtPts(p.score)) : null,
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
setInterval(() => { const ph = driver.state?.phase; if (ph === 'question' || ph === 'closed' || ph === 'lobby') scheduleRender(); }, 1000);
