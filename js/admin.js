// Idas läge: bygg quizzet, testa det och starta det på festen.

import { $, h, uid, debounce, gameCode, TYPE_LABEL, parseNumber, norm } from './util.js';
import { listQuizzes, getQuiz, saveQuiz, deleteQuiz, newQuiz, importImageFile, imageURL, exportQuiz, importQuiz, putImage, getImage, blobToDataURL } from './idb.js';
import { DEFAULT_TIME, vbhOptions, questionWarnings, validateQuiz, createGame } from './engine.js';
import { openStore, hasFirebase } from './store.js';
import { houseIcon, renderMosaic, noteLayer, placeImage, applyPlacement } from './visuals.js';

const app = $('#app');
let quiz = null;
let sel = 'settings';

const NEW_Q = {
  vbh: () => ({ id: uid(), type: 'vbh', resident: '', images: [], options: [], text: '', time: DEFAULT_TIME.vbh }),
  mc: () => ({ id: uid(), type: 'mc', text: '', image: null, options: ['', '', '', ''], correct: 0, time: DEFAULT_TIME.mc }),
  tf: () => ({ id: uid(), type: 'tf', text: '', image: null, correct: true, time: DEFAULT_TIME.tf }),
  num: () => ({ id: uid(), type: 'num', text: '', image: null, correct: '', unit: '', time: DEFAULT_TIME.num }),
  order: () => ({ id: uid(), type: 'order', text: '', image: null, items: ['', '', ''], labels: { top: '', bottom: '' }, time: DEFAULT_TIME.order }),
  text: () => ({ id: uid(), type: 'text', text: '', image: null, answers: '', time: DEFAULT_TIME.text }),
};

const TYPE_BADGE = { vbh: '⌂?', mc: 'ABC', tf: '✓✗', num: '123', order: '1-2-3', text: 'Aa' };
const TYPE_HELP = {
  vbh: 'Bilder från ett hem. Alla gissar vem som bor där.',
  mc: 'En fråga med två till fyra svarsalternativ.',
  tf: 'Ett påstående. Sant eller falskt?',
  num: 'Gissa ett tal. Den som kommer närmast vinner.',
  order: 'Sätt saker i rätt ordning.',
  text: 'Alla skriver sitt svar. Du godkänner svaren vid rättningen.',
};

const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);

/* =========================================================== routing */

window.addEventListener('hashchange', route);
route();

async function route() {
  const m = location.hash.match(/^#\/q\/([\w-]+)/);
  if (m) {
    const q = await getQuiz(m[1]);
    if (q) { quiz = q; sel = 'settings'; renderEditor(); return; }
  }
  quiz = null;
  renderList();
}

/* =========================================================== lista */

async function renderList() {
  const quizzes = await listQuizzes();
  app.replaceChildren(
    h('div', { class: 'list-page' },
      h('header', { class: 'list-head' },
        houseIcon(84),
        h('div', {},
          h('h1', { class: 'chalk' }, 'Julquiz'),
          h('p', { class: 'muted' }, 'Bygg quizzet, testa det och kör det på festen. Alla är med via mobilen.')),
      ),
      fbStatus(),
      h('div', { class: 'list-actions' },
        h('button', { class: 'btn primary', onclick: createQuiz }, '+ Nytt quiz'),
        h('label', { class: 'btn ghost' }, 'Importera quizfil',
          h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: onImport })),
      ),
      quizzes.length
        ? h('div', { class: 'quiz-cards' }, quizzes.map(quizCard))
        : h('div', { class: 'empty' }, h('p', {}, 'Inga quiz än. Börja med ”Nytt quiz”.')),
      howTo(),
    ),
  );
}

function fbStatus() {
  return hasFirebase()
    ? h('div', { class: 'status ok' }, '● Firebase är inställt. Mobilerna kan vara med på riktigt.')
    : h('div', { class: 'status warn' }, '● Firebase är inte inställt än, så bara testläget fungerar. Se README, steg 1.');
}

function quizCard(q) {
  const n = q.questions?.length || 0;
  const vbh = (q.questions || []).filter(x => x.type === 'vbh').length;
  const d = new Date(q.updatedAt);
  return h('div', { class: 'quiz-card' },
    h('h3', {}, q.title || 'Namnlöst quiz'),
    h('p', { class: 'muted' }, `${n} frågor (varav ${vbh} Vem bor här) · ${q.roster?.length || 0} deltagare`),
    h('p', { class: 'faint small' }, 'Ändrat ' + d.toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })),
    h('div', { class: 'row' },
      h('a', { class: 'btn small', href: '#/q/' + q.id }, 'Redigera'),
      h('button', { class: 'btn small ghost', onclick: () => startGame(q, true) }, 'Testa'),
      h('button', { class: 'btn small primary', onclick: () => startGame(q, false), disabled: !hasFirebase() }, 'Starta ▶'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn small ghost', onclick: () => doExport(q) }, 'Exportera'),
      h('button', {
        class: 'btn small danger', onclick: async () => {
          if (confirm(`Ta bort ”${q.title}” och alla dess bilder från den här datorn? Det går inte att ångra.`)) { await deleteQuiz(q.id); renderList(); }
        },
      }, 'Ta bort'),
    ),
  );
}

function howTo() {
  const step = (n, t, d) => h('li', {}, h('span', { class: 'step-n chalk' }, n), h('div', {}, h('strong', {}, t), h('p', { class: 'muted' }, d)));
  return h('section', { class: 'howto' },
    h('h2', {}, 'Så funkar det'),
    h('ol', {},
      step('1', 'Fyll i deltagarna', 'Namnen blir både listan man väljer sig själv i och svarsalternativen i Vem bor här.'),
      step('2', 'Lägg in frågorna', 'Dra in bilderna från hemmen. Saknas en insidebild går en utsidebild bra, till exempel en skärmdump från Street View.'),
      step('3', 'Testa', '”Testa” kör hela quizzet i den här webbläsaren, med låtsasmobiler i egna flikar.'),
      step('4', 'Kör på festen', 'Koppla datorn till TV:n, tryck ”Starta” och öppna storskärmen. Alla scannar QR-koden och tar en julselfie. Frågorna först, rättningen sist.'),
    ),
    h('p', { class: 'faint small' }, 'Bilderna sparas bara i den här webbläsaren och laddas aldrig upp. Ska quizzet köras på en annan dator? Exportera det och importera filen där.'),
  );
}

async function createQuiz() {
  const q = newQuiz();
  await saveQuiz(q);
  location.hash = '#/q/' + q.id;
}

async function onImport(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const q = await importQuiz(data);
    location.hash = '#/q/' + q.id;
  } catch (err) {
    alert(err.message || 'Kunde inte läsa filen.');
  }
}

async function doExport(q) {
  const data = await exportQuiz(q.id);
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: (q.title || 'quiz').replace(/[^\wåäöÅÄÖ -]+/g, '').trim() + '.julquiz.json' });
  document.body.append(a); a.click(); a.remove();
}

/* =========================================================== starta */

async function startGame(q, local) {
  const warns = validateQuiz(q);
  if (warns.length && !confirm('Det här är inte klart än:\n\n• ' + warns.join('\n• ') + '\n\nStarta ändå?')) return;
  if (!local && !hasFirebase()) { alert('Firebase är inte inställt än (se README). Använd ”Testa” så länge.'); return; }
  await saveQuiz(q);
  let code;
  try {
    const store = await openStore(local ? 'local' : 'firebase');
    const sounds = await soundPayload(q, local);
    code = await withTimeout(createGame(store, q, gameCode, sounds), 30000, 'Firebase svarar inte. Kolla databaseURL i config.js.');
  } catch (e) {
    alert('Kunde inte skapa spelet: ' + (e.message || e) + '\n\nKolla att säkerhetsreglerna är inklistrade i Firebase (README, steg 1).');
    return;
  }
  location.href = `host.html?game=${code}&quiz=${q.id}${local ? '&local=1' : ''}`;
}

/** Ljudbankens filer, för att skicka med spelet till mobilerna. I testläget räcker id:n. */
async function soundPayload(q, local) {
  const out = {};
  for (const k of ['ok', 'part', 'bad']) {
    for (const s of q.sounds?.[k] || []) {
      if (local) { out[s.id] = { k, n: s.name }; continue; }
      const rec = await getImage(s.id);
      if (rec?.blob) out[s.id] = { k, n: s.name, d: await blobToDataURL(rec.blob) };
    }
  }
  return Object.keys(out).length ? out : null;
}

/* =========================================================== redigerare */

let saveTimer;
const persist = debounce(async () => {
  await saveQuiz(quiz);
  const s = $('#save-state');
  if (s) { s.textContent = 'Sparat'; s.className = 'save-state saved'; }
}, 350);

function changed({ side = true } = {}) {
  const s = $('#save-state');
  if (s) { s.textContent = 'Sparar…'; s.className = 'save-state'; }
  persist();
  if (side) renderSideSoon();
}
const renderSideSoon = debounce(() => renderSide(), 150);

function renderEditor() {
  app.replaceChildren(
    h('div', { class: 'editor' },
      h('header', { class: 'ed-top' },
        h('a', { class: 'btn small ghost', href: '#/' }, '← Alla quiz'),
        h('input', {
          class: 'title-input', value: quiz.title, placeholder: 'Quizets namn',
          oninput: e => { quiz.title = e.target.value; changed({ side: false }); },
        }),
        h('span', { id: 'save-state', class: 'save-state saved' }, 'Sparat'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn ghost', onclick: () => startGame(quiz, true), title: 'Kör quizzet i den här webbläsaren med låtsasmobiler' }, 'Testa'),
        h('button', { class: 'btn primary', onclick: () => startGame(quiz, false), disabled: !hasFirebase(), title: hasFirebase() ? '' : 'Firebase är inte inställt' }, 'Starta quizzet ▶'),
      ),
      h('div', { class: 'ed-body' },
        h('aside', { class: 'ed-side', id: 'ed-side' }),
        h('main', { class: 'ed-main', id: 'ed-main' }),
      ),
    ),
  );
  renderSide();
  renderMain();
}

function renderSide() {
  const side = $('#ed-side');
  if (!side) return;
  const roster = quiz.roster || [];
  const items = quiz.questions.map((q, i) => {
    const warns = questionWarnings(q, roster);
    const thumbId = q.type === 'vbh' ? q.images?.[0]?.id : q.image?.id;
    const img = h('span', { class: 'q-thumb' });
    if (thumbId) imageURL(thumbId).then(u => { if (u) img.style.backgroundImage = `url("${u}")`; });
    let title;
    if (q.type === 'vbh') title = q.resident ? q.resident : 'Vem bor här?';
    else title = q.text || '(ingen text än)';
    return h('li', {
      class: 'q-item' + (sel === q.id ? ' active' : ''),
      onclick: () => { sel = q.id; renderSide(); renderMain(); },
    },
      h('span', { class: 'q-num' }, i + 1),
      thumbId ? img : h('span', { class: 'q-badge t-' + q.type }, TYPE_BADGE[q.type]),
      h('span', { class: 'q-title' }, h('small', {}, TYPE_LABEL[q.type]), h('span', {}, title)),
      warns.length ? h('span', { class: 'q-warn', title: warns.join(', ') }, '!') : null,
    );
  });
  side.replaceChildren(
    h('div', {
      class: 'side-settings' + (sel === 'settings' ? ' active' : ''),
      onclick: () => { sel = 'settings'; renderSide(); renderMain(); },
    }, h('strong', {}, 'Deltagare och inställningar'), h('small', {}, `${roster.length} deltagare`)),
    h('div', { class: 'side-label' }, `Frågor (${quiz.questions.length})`),
    h('ol', { class: 'q-list' }, items),
    h('div', { class: 'side-label' }, 'Lägg till fråga'),
    h('div', { class: 'add-grid' },
      Object.keys(NEW_Q).map(t => h('button', { class: 'add-btn t-' + t, onclick: () => addQuestion(t), title: TYPE_HELP[t] },
        h('span', { class: 'q-badge t-' + t }, TYPE_BADGE[t]), TYPE_LABEL[t]))),
  );
}

function addQuestion(type) {
  const q = NEW_Q[type]();
  const idx = quiz.questions.findIndex(x => x.id === sel);
  if (idx >= 0) quiz.questions.splice(idx + 1, 0, q);
  else quiz.questions.push(q);
  sel = q.id;
  changed({ side: false });
  renderSide();
  renderMain();
  $('#ed-main')?.scrollTo({ top: 0 });
}

function currentQ() { return quiz.questions.find(q => q.id === sel); }

function renderMain() {
  const main = $('#ed-main');
  if (!main) return;
  if (sel === 'settings' || !currentQ()) { sel = 'settings'; main.replaceChildren(settingsForm()); return; }
  const q = currentQ();
  const idx = quiz.questions.indexOf(q);
  const forms = { vbh: vbhForm, mc: mcForm, tf: tfForm, num: numForm, order: orderForm, text: textForm };
  main.replaceChildren(
    h('div', { class: 'form-head' },
      h('div', {},
        h('div', { class: 'label-green' }, `Fråga ${idx + 1} av ${quiz.questions.length}`),
        h('h2', {}, TYPE_LABEL[q.type])),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn small ghost', disabled: idx === 0, onclick: () => moveQ(idx, -1), title: 'Flytta upp' }, '↑'),
      h('button', { class: 'btn small ghost', disabled: idx === quiz.questions.length - 1, onclick: () => moveQ(idx, 1), title: 'Flytta ner' }, '↓'),
      h('button', { class: 'btn small ghost', onclick: () => duplicateQ(idx) }, 'Duplicera'),
      h('button', { class: 'btn small danger', onclick: () => removeQ(idx) }, 'Ta bort'),
    ),
    forms[q.type](q),
    warningsBox(q),
  );
}

function warningsBox(q) {
  const w = questionWarnings(q, quiz.roster || []);
  const box = h('div', { class: 'warn-box', id: 'warn-box', hidden: !w.length }, w.length ? 'Kvar att göra: ' + w.join(' · ') : '');
  return box;
}
function refreshWarnings() {
  const q = currentQ();
  const box = $('#warn-box');
  if (!q || !box) return;
  const w = questionWarnings(q, quiz.roster || []);
  box.hidden = !w.length;
  box.textContent = w.length ? 'Kvar att göra: ' + w.join(' · ') : '';
}

function moveQ(i, d) {
  const [q] = quiz.questions.splice(i, 1);
  quiz.questions.splice(i + d, 0, q);
  changed({ side: false }); renderSide(); renderMain();
}
function duplicateQ(i) {
  const c = JSON.parse(JSON.stringify(quiz.questions[i]));
  c.id = uid();
  quiz.questions.splice(i + 1, 0, c);
  sel = c.id;
  changed({ side: false }); renderSide(); renderMain();
}
function removeQ(i) {
  if (!confirm('Ta bort den här frågan?')) return;
  quiz.questions.splice(i, 1);
  sel = quiz.questions[Math.min(i, quiz.questions.length - 1)]?.id || 'settings';
  changed({ side: false }); renderSide(); renderMain();
}

/* ---------- små formulärbyggare ---------- */

const field = (label, control, help) =>
  h('div', { class: 'field' }, h('label', { class: 'field-label' }, label), control, help ? h('p', { class: 'field-help' }, help) : null);

function textInput(obj, key, attrs = {}) {
  return h('input', {
    type: 'text', value: obj[key] ?? '',
    oninput: e => { obj[key] = e.target.value; changed(); refreshWarnings(); },
    ...attrs,
  });
}
function textArea(obj, key, attrs = {}) {
  return h('textarea', {
    rows: 2, ...attrs,
    oninput: e => { obj[key] = e.target.value; changed(); refreshWarnings(); },
  }, obj[key] ?? '');
}
function timeField(q) {
  return field('Tid att svara (sekunder)',
    h('input', {
      type: 'number', min: 5, max: 300, step: 5, value: q.time ?? DEFAULT_TIME[q.type], class: 'short',
      oninput: e => { q.time = Number(e.target.value) || DEFAULT_TIME[q.type]; changed({ side: false }); },
    }));
}

/* ---------- inställningar ---------- */

function settingsForm() {
  const ta = h('textarea', {
    rows: 12, class: 'roster', placeholder: 'Ett namn per rad, t.ex.\nAnna\nBosse\nCecilia L',
    oninput: e => {
      quiz.roster = e.target.value.split('\n').map(s => s.trim()).filter(Boolean);
      count.textContent = quiz.roster.length + ' deltagare';
      changed();
    },
    onblur: e => {
      const seen = new Set();
      quiz.roster = quiz.roster.filter(n => { const k = norm(n); if (seen.has(k)) return false; seen.add(k); return true; });
      e.target.value = quiz.roster.join('\n');
      count.textContent = quiz.roster.length + ' deltagare';
      changed();
    },
  }, (quiz.roster || []).join('\n'));
  const count = h('span', { class: 'muted' }, (quiz.roster || []).length + ' deltagare');
  quiz.settings = quiz.settings || {};
  const vbhs = () => quiz.questions.filter(q => q.type === 'vbh');
  const modeInfo = h('span', { class: 'muted small' });
  const showMode = () => {
    const l = vbhs(), t = l.filter(q => q.answerMode === 'text').length;
    modeInfo.textContent = l.length ? `Just nu: ${l.length - t} med fyra namn, ${t} där man skriver namnet.` : 'Inga Vem bor här-frågor än.';
  };
  showMode();
  const setAll = mode => { vbhs().forEach(q => { q.answerMode = mode; }); changed(); showMode(); };

  return h('div', { class: 'form' },
    h('div', { class: 'form-head' }, h('h2', {}, 'Deltagare och inställningar')),
    field('Quizets namn', textInput(quiz, 'title', { oninput: e => { quiz.title = e.target.value; const t = $('.title-input'); if (t) t.value = quiz.title; changed({ side: false }); } }),
      'Visas stort på storskärmen medan folk går med.'),
    field(h('span', {}, 'Deltagare ', count), ta,
      'Ett namn per rad. Namnen visas när man går med via mobilen, och de används som svarsalternativ i Vem bor här-frågorna. Skriv dem som kollegorna känner igen dem. Den som inte finns på listan kan skriva sitt namn själv.'),
    field('Svarssätt för alla Vem bor här-frågor',
      h('div', { class: 'row' },
        h('button', { class: 'btn small ghost', onclick: () => setAll('choice') }, 'Välj bland fyra namn'),
        h('button', { class: 'btn small ghost', onclick: () => setAll('text') }, 'Skriv namnet själv'),
        modeInfo),
      'Ändrar alla Vem bor här-frågor på en gång. Du kan också välja per fråga.'),
    soundBank(),
    field('Säkerhetskopia',
      h('div', { class: 'row' }, h('button', { class: 'btn small ghost', onclick: () => doExport(quiz) }, 'Exportera quizfil')),
      'Filen innehåller frågorna och bilderna. Importera den på en annan dator om quizzet ska köras där.'),
  );
}

/* ---------- ljudbank ---------- */

const SOUND_GROUPS = [
  ['ok', 'Rätt svar', 'T.ex. airhorn, ”let’s go”, applåd, kassaapparat'],
  ['part', 'Nästan rätt', 'T.ex. ba dum tss, ”oooh”'],
  ['bad', 'Fel svar', 'T.ex. vine boom, bruh, metallrör, sorglig fiol, sorglig trombon'],
];
const MAX_SOUND_BYTES = 400 * 1024;
let previewAudio = null;

function soundBank() {
  quiz.sounds = quiz.sounds || { ok: [], part: [], bad: [] };
  const box = h('div', { class: 'sound-bank' });
  const total = () => ['ok', 'part', 'bad'].reduce((n, k) => n + (quiz.sounds[k] || []).length, 0);

  async function addFiles(kind, files) {
    for (const f of files) {
      if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|wav|ogg)$/i.test(f.name)) { alert(`”${f.name}” är ingen ljudfil.`); continue; }
      if (f.size > MAX_SOUND_BYTES) { alert(`”${f.name}” är för stor (${Math.round(f.size / 1024)} kB). Max 400 kB per ljud – meme-ljud är oftast bara ett par sekunder.`); continue; }
      if (/\.(ogg|webm)$/i.test(f.name)) alert(`”${f.name}” kanske inte spelas på iPhone. MP3 fungerar överallt.`);
      const id = await putImage(quiz.id, f, 0, 0);
      (quiz.sounds[kind] = quiz.sounds[kind] || []).push({ id, name: f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40) });
    }
    changed({ side: false });
    render();
  }

  async function play(id) {
    const rec = await getImage(id);
    if (!rec) return;
    previewAudio?.pause();
    previewAudio = new Audio(URL.createObjectURL(rec.blob));
    previewAudio.play().catch(() => {});
  }

  function render() {
    box.replaceChildren(...SOUND_GROUPS.map(([k, label, ex]) => {
      const list = quiz.sounds[k] || [];
      const input = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav', multiple: true, hidden: true, onchange: e => addFiles(k, [...e.target.files]) });
      const row = h('div', {
        class: 'sound-row',
        ondragover: e => { e.preventDefault(); row.classList.add('over'); },
        ondragleave: () => row.classList.remove('over'),
        ondrop: e => { e.preventDefault(); row.classList.remove('over'); addFiles(k, [...e.dataTransfer.files]); },
      },
        h('div', { class: 'sound-head' }, h('b', {}, label), h('span', { class: 'muted small' }, list.length ? `${list.length} ljud, slumpas` : 'Inbyggt ljud används')),
        h('div', { class: 'sound-chips' },
          list.map((s, i) => h('span', { class: 'sound-chip' },
            h('button', { class: 'icon-btn', title: 'Lyssna', onclick: () => play(s.id) }, '▶'),
            h('span', {}, s.name),
            h('button', { class: 'icon-btn danger', title: 'Ta bort', onclick: () => { list.splice(i, 1); changed({ side: false }); render(); } }, '✕'))),
          h('button', { class: 'btn small ghost', onclick: () => input.click() }, '+ Lägg till ljud'), input),
        h('p', { class: 'field-help' }, ex));
      return row;
    }));
  }
  render();
  return field('Ljud vid rättningen', box,
    'Dra in egna ljudfiler (MP3, max 400 kB styck). Mobilen slumpar bland ljuden i gruppen när rätt svar visas. Gratis och lagliga meme-ljud finns på pixabay.com/sound-effects och freesound.org (filtrera på licensen CC0). Sök till exempel på ”vine boom”, ”bruh”, ”airhorn”, ”metal pipe” eller ”sad violin”. Tomma grupper får de inbyggda ljuden.');
}

/* ---------- Vem bor här ---------- */

function vbhForm(q) {
  const roster = quiz.roster || [];
  const inRoster = roster.some(n => norm(n) === norm(q.resident));
  const other = !!q.resident && !inRoster;

  const otherInput = h('input', {
    type: 'text', value: other ? q.resident : '', placeholder: 'Skriv namnet', hidden: !other,
    oninput: e => { q.resident = e.target.value; fixVbhOptions(q, true); changed(); refreshWarnings(); renderOpts(); },
  });
  const select = h('select', {
    onchange: e => {
      if (e.target.value === '__other') { otherInput.hidden = false; q.resident = otherInput.value; otherInput.focus(); }
      else { otherInput.hidden = true; q.resident = e.target.value; }
      fixVbhOptions(q, true);
      changed(); refreshWarnings(); renderOpts(); renderPreview();
    },
  },
    h('option', { value: '' }, '– Välj vem som bor här –'),
    roster.map(n => h('option', { value: n, selected: norm(n) === norm(q.resident) }, n)),
    h('option', { value: '__other', selected: other }, 'Någon annan (skriv namnet)…'),
  );

  const modeSeg = h('div', { class: 'seg big' });
  const optsField = h('div');
  function renderMode() {
    const text = q.answerMode === 'text';
    modeSeg.replaceChildren(
      h('button', { class: !text ? 'on' : '', onclick: () => { q.answerMode = 'choice'; changed({ side: false }); refreshWarnings(); renderMode(); } }, 'Välj bland fyra namn'),
      h('button', { class: text ? 'on' : '', onclick: () => { q.answerMode = 'text'; changed({ side: false }); refreshWarnings(); renderMode(); } }, 'Skriv namnet'));
    optsField.hidden = text;
    modeHelp.textContent = text
      ? 'Alla skriver namnet i mobilen. Stavfel och bara förnamn godkänns automatiskt, och vid rättningen kan du godkänna fler svar, t.ex. smeknamn.'
      : 'Alla väljer bland fyra namn i mobilen.';
  }
  const modeHelp = h('p', { class: 'field-help' });

  const optsBox = h('div', { class: 'vbh-opts' });
  function renderOpts() {
    fixVbhOptions(q, false);
    const opts = q.options || [];
    const res = String(q.resident || '').trim();
    if (!res) { optsBox.replaceChildren(h('p', { class: 'field-help' }, 'Välj först vem som bor här.')); return; }
    const used = new Set(opts.map(norm));
    const pills = [h('span', { class: 'opt-chip correct' }, '✓ ', res)];
    for (let i = 1; i < 4; i++) {
      const cur = opts[i] || '';
      const choices = roster.filter(n => norm(n) !== norm(res) && (!used.has(norm(n)) || norm(n) === norm(cur)));
      if (!choices.length && !cur) continue;
      pills.push(h('select', {
        class: 'opt-select',
        onchange: e => { q.options[i] = e.target.value; q.options = q.options.filter(Boolean); changed({ side: false }); renderOpts(); },
      },
        h('option', { value: '' }, '– inget –'),
        choices.map(n => h('option', { value: n, selected: norm(n) === norm(cur) }, n))));
    }
    optsBox.replaceChildren(...pills,
      h('button', { class: 'btn small ghost', onclick: () => { q.options = vbhOptions({ ...q, options: [] }, roster); changed({ side: false }); renderOpts(); } }, '↻ Slumpa nya'));
  }
  renderOpts();

  const preview = h('div', { class: 'stage-preview' });
  function renderPreview() {
    const W = 1920, H = 850;
    const scale = preview.clientWidth ? preview.clientWidth / W : 0.4;
    const inner = h('div', { class: 'stage-preview-inner', style: { width: W + 'px', height: H + 'px', transform: `scale(${scale})` } });
    if (q.images?.length) {
      const m = renderMosaic(q.images, W, H, imageURL, { stagger: false, reserveTop: 140 });
      m.querySelectorAll('.tile').forEach(tile => makeAdjustable(tile, scale, () => { changed({ side: false }); renderPreview(); imgs._render(); }));
      inner.append(m);
    } else inner.append(h('div', { class: 'preview-empty' }, 'Här visas bilderna som på storskärmen'));
    preview.style.height = H * scale + 'px';
    preview.replaceChildren(inner);
  }

  const imgs = imagesEditor(q, () => { renderPreview(); renderSideSoon(); refreshWarnings(); });
  requestAnimationFrame(renderPreview);
  new ResizeObserver(debounce(renderPreview, 100)).observe(preview);
  renderMode();
  optsField.append(field('Svarsalternativ', optsBox, 'Den som bor här och upp till tre andra från deltagarlistan. Ordningen blandas i spelet.'));

  return h('div', { class: 'form' },
    field('Vem bor här?', h('div', { class: 'row' }, select, otherInput)),
    field('Bilder (1–4)', imgs,
      'Dra in bilder, klistra in med Ctrl+V eller klicka för att välja. Saknar någon en insidebild? Ta en skärmdump från Google Street View och markera den som ”Ute”. Med ”Kritpil” skriver du till exempel ”OVÄNTAD!” med en pil mot en detalj.'),
    field('Så här ser det ut på storskärmen', preview,
      '”Hela bilden” visar allt, med en suddig kopia av bilden runt om. Välj ”Fyll rutan” på en bild om den ska täcka hela rutan. Dra sedan i bilden här ovanför för att välja utsnitt och zooma med zoomreglaget eller scrollhjulet.'),
    field('Svarssätt', h('div', {}, modeSeg, modeHelp)),
    optsField,
    field('Extra ledtråd (valfritt)', textInput(q, 'text', { placeholder: 'T.ex. ”Här bor en hemlig samlare”' })),
    timeField(q),
  );
}

/** Ser till att alternativen börjar med den som bor där och inte har dubletter. */
function fixVbhOptions(q, regenerate) {
  const roster = quiz.roster || [];
  const res = String(q.resident || '').trim();
  let opts = (q.options || []).map(s => String(s || '').trim()).filter(Boolean);
  opts = opts.filter((n, i) => opts.findIndex(m => norm(m) === norm(n)) === i && norm(n) !== norm(res));
  if (!res) { q.options = opts; return; }
  if (regenerate && opts.length < 3) q.options = vbhOptions({ resident: res, options: opts }, roster);
  else q.options = [res, ...opts.slice(0, 3)];
}

/* ---------- bildredigering ---------- */

function imagesEditor(q, onChange) {
  const box = h('div', { class: 'images-ed' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: e => addFiles([...e.target.files]) });

  async function addFiles(files) {
    files = files.filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name));
    for (const f of files) {
      if (q.images.length >= 4) { alert('Max fyra bilder per hem, annars blir de för små på storskärmen.'); break; }
      try {
        const im = await importImageFile(quiz.id, f);
        q.images.push({ id: im.id, w: im.w, h: im.h, kind: 'inne', note: null });
      } catch (e) { alert(e.message); }
    }
    changed(); render(); onChange();
  }
  box._addFiles = addFiles;

  function render() {
    const cards = q.images.map((im, i) => {
      const thumb = h('div', { class: 'img-thumb' });
      imageURL(im.id).then(u => { if (u) thumb.style.backgroundImage = `url("${u}")`; });
      if (im.note?.text) thumb.append(h('span', { class: 'img-note chalk' }, im.note.text));
      return h('div', { class: 'img-card' },
        thumb,
        h('div', { class: 'seg' },
          h('button', { class: im.kind !== 'ute' ? 'on' : '', onclick: () => { im.kind = 'inne'; changed({ side: false }); render(); onChange(); } }, 'Inne'),
          h('button', { class: im.kind === 'ute' ? 'on' : '', onclick: () => { im.kind = 'ute'; changed({ side: false }); render(); onChange(); } }, 'Ute')),
        h('div', { class: 'seg' },
          h('button', { class: im.fit !== 'fyll' ? 'on' : '', onclick: () => { im.fit = 'hela'; changed({ side: false }); render(); onChange(); } }, 'Hela bilden'),
          h('button', { class: im.fit === 'fyll' ? 'on' : '', onclick: () => { im.fit = 'fyll'; im.pos = im.pos || { x: 50, y: 50 }; im.zoom = im.zoom || 1; changed({ side: false }); render(); onChange(); } }, 'Fyll rutan')),
        im.fit === 'fyll' ? h('label', { class: 'zoom' }, 'Zoom',
          h('input', {
            type: 'range', min: 1, max: 3, step: 0.05, value: im.zoom || 1,
            oninput: e => { im.zoom = Number(e.target.value); onChange(); },
            onchange: () => changed({ side: false }),
          })) : null,
        h('div', { class: 'img-tools' },
          h('button', { class: 'btn small ghost', onclick: () => openNoteEditor(im, () => { changed({ side: false }); render(); onChange(); }) }, im.note?.text ? 'Ändra pil' : 'Kritpil'),
          h('button', { class: 'icon-btn', disabled: i === 0, title: 'Flytta vänster', onclick: () => { q.images.splice(i - 1, 0, q.images.splice(i, 1)[0]); changed(); render(); onChange(); } }, '←'),
          h('button', { class: 'icon-btn', disabled: i === q.images.length - 1, title: 'Flytta höger', onclick: () => { q.images.splice(i + 1, 0, q.images.splice(i, 1)[0]); changed(); render(); onChange(); } }, '→'),
          h('button', { class: 'icon-btn danger', title: 'Ta bort bilden', onclick: () => { q.images.splice(i, 1); changed(); render(); onChange(); } }, '✕')),
      );
    });
    const drop = q.images.length < 4 ? dropZone(addFiles, () => fileInput.click(), q.images.length ? 'Lägg till fler bilder' : 'Dra in bilder hit') : null;
    box.replaceChildren(...cards, drop, fileInput);
  }
  box._render = render;
  render();
  return box;
}

/** Gör en ruta i förhandsvisningen dragbar (utsnitt) och zoombar (scrollhjul) när bilden fyller rutan. */
function makeAdjustable(tile, scale, done) {
  const im = tile._im, r = tile._rect, img = tile._img;
  if (im.fit !== 'fyll') return;
  tile.classList.add('adjustable');
  tile.title = 'Dra för att flytta utsnittet, scrolla för att zooma';
  let start = null;
  tile.addEventListener('pointerdown', e => {
    e.preventDefault();
    tile.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY, pos: { ...(im.pos || { x: 50, y: 50 }) } };
  });
  tile.addEventListener('pointermove', e => {
    if (!start) return;
    const p = placeImage({ w: r.w, h: r.h }, im);
    const slackX = r.w - p.w, slackY = r.h - p.h;
    const dx = (e.clientX - start.x) / scale, dy = (e.clientY - start.y) / scale;
    im.pos = {
      x: slackX < 0 ? Math.max(0, Math.min(100, start.pos.x + dx * 100 / slackX)) : 50,
      y: slackY < 0 ? Math.max(0, Math.min(100, start.pos.y + dy * 100 / slackY)) : 50,
    };
    applyPlacement(img, placeImage({ w: r.w, h: r.h }, im));
  });
  const end = () => { if (start) { start = null; done(); } };
  tile.addEventListener('pointerup', end);
  tile.addEventListener('pointercancel', end);
  tile.addEventListener('wheel', e => {
    e.preventDefault();
    im.zoom = Math.max(1, Math.min(3, (im.zoom || 1) * (e.deltaY < 0 ? 1.06 : 1 / 1.06)));
    applyPlacement(img, placeImage({ w: r.w, h: r.h }, im));
    clearTimeout(tile._zt);
    tile._zt = setTimeout(done, 350);
  }, { passive: false });
}

function dropZone(onFiles, onClick, text) {
  const z = h('div', {
    class: 'drop', tabindex: 0, onclick: onClick,
    ondragover: e => { e.preventDefault(); z.classList.add('over'); },
    ondragleave: () => z.classList.remove('over'),
    ondrop: e => { e.preventDefault(); z.classList.remove('over'); onFiles([...e.dataTransfer.files]); },
  }, h('span', { class: 'drop-plus' }, '+'), h('span', {}, text), h('small', {}, 'eller klistra in (Ctrl+V)'));
  return z;
}

// Klistra in bilder i den fråga som är öppen
document.addEventListener('paste', async e => {
  if (!quiz) return;
  const q = currentQ();
  if (!q) return;
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  e.preventDefault();
  if (q.type === 'vbh') {
    const ed = $('.images-ed');
    if (ed && ed._addFiles) ed._addFiles(files);
  } else {
    const ed = $('.single-img');
    if (ed && ed._setFile) ed._setFile(files[0]);
  }
});

/* ---------- kritpil-redigerare ---------- */

function openNoteEditor(im, onDone) {
  const note = im.note ? { ...im.note } : { text: 'OVÄNTAD!', x: null, y: null };
  const stage = h('div', { class: 'note-stage' });
  const imgEl = h('img', { alt: '' });
  const hint = h('p', { class: 'field-help' }, 'Klicka på det i bilden som pilen ska peka på.');
  imageURL(im.id).then(u => { imgEl.src = u; });

  function draw() {
    stage.querySelectorAll('.note-layer, .note-dot').forEach(n => n.remove());
    if (note.x == null) return;
    const w = imgEl.clientWidth, hgt = imgEl.clientHeight;
    if (!w) return;
    stage.append(h('span', { class: 'note-dot', style: { left: note.x * w + 'px', top: note.y * hgt + 'px' } }));
    if (note.text) {
      const l = noteLayer({ w, h: hgt }, { ox: 0, oy: 0, w, h: hgt }, note, Math.max(0.5, hgt / 850));
      if (l) stage.append(l);
    }
  }
  imgEl.onload = draw;
  stage.append(imgEl);
  stage.addEventListener('click', e => {
    const r = imgEl.getBoundingClientRect();
    note.x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    note.y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    draw();
  });
  const text = h('input', { type: 'text', value: note.text, maxlength: 28, placeholder: 'T.ex. OVÄNTAD!', oninput: e => { note.text = e.target.value; draw(); } });

  const close = () => { overlay.remove(); onDone(); };
  const overlay = h('div', { class: 'modal-bg', onclick: e => { if (e.target === overlay) close(); } },
    h('div', { class: 'modal' },
      h('div', { class: 'form-head' }, h('h2', {}, 'Kritpil'), h('span', { class: 'grow' }),
        h('button', { class: 'btn small danger', onclick: () => { im.note = null; close(); } }, 'Ta bort pilen'),
        h('button', { class: 'btn small primary', onclick: () => { im.note = note.text && note.x != null ? note : null; close(); } }, 'Klar')),
      field('Text', text, 'Kort och gärna med versaler, till exempel OVÄNTAD!, SNYGGT! eller VEMS ÄR DEN?'),
      hint, stage,
      h('p', { class: 'field-help' }, 'Tips: håll punkten en bit in från kanten. Bilden kan beskäras lite på storskärmen.'),
    ));
  document.body.append(overlay);
  text.focus();
  text.select();
}

/* ---------- en bild till vanliga frågor ---------- */

function singleImage(q) {
  const box = h('div', { class: 'single-img' });
  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: e => e.target.files[0] && setFile(e.target.files[0]) });
  async function setFile(f) {
    try {
      const im = await importImageFile(quiz.id, f);
      q.image = { id: im.id, w: im.w, h: im.h };
      changed(); render();
    } catch (e) { alert(e.message); }
  }
  box._setFile = setFile;
  function render() {
    if (q.image?.id) {
      const t = h('div', { class: 'img-thumb wide' });
      imageURL(q.image.id).then(u => { if (u) t.style.backgroundImage = `url("${u}")`; });
      box.replaceChildren(t, h('div', { class: 'row' },
        h('button', { class: 'btn small ghost', onclick: () => fileInput.click() }, 'Byt bild'),
        h('button', { class: 'btn small danger', onclick: () => { q.image = null; changed(); render(); } }, 'Ta bort bilden')), fileInput);
    } else {
      box.replaceChildren(dropZone(fs => fs[0] && setFile(fs[0]), () => fileInput.click(), 'Lägg till en bild (valfritt)'), fileInput);
    }
  }
  render();
  return box;
}

/* ---------- flerval ---------- */

function mcForm(q) {
  const list = h('div', { class: 'mc-opts' });
  function render() {
    q.options = q.options || [];
    list.replaceChildren(
      ...q.options.map((o, i) => h('div', { class: 'mc-row' + (Number(q.correct) === i ? ' is-correct' : '') },
        h('label', { class: 'radio', title: 'Rätt svar' },
          h('input', { type: 'radio', name: 'correct-' + q.id, checked: Number(q.correct) === i, onchange: () => { q.correct = i; changed(); refreshWarnings(); render(); } }),
          h('span', {}, Number(q.correct) === i ? 'Rätt' : '')),
        h('input', { type: 'text', value: o, placeholder: `Alternativ ${i + 1}`, oninput: e => { q.options[i] = e.target.value; changed(); refreshWarnings(); } }),
        q.options.length > 2 ? h('button', {
          class: 'icon-btn danger', title: 'Ta bort', onclick: () => {
            q.options.splice(i, 1);
            if (Number(q.correct) === i) q.correct = 0; else if (Number(q.correct) > i) q.correct--;
            changed(); refreshWarnings(); render();
          },
        }, '✕') : null,
      )),
      q.options.length < 4 ? h('button', { class: 'btn small ghost', onclick: () => { q.options.push(''); changed(); render(); } }, '+ Alternativ') : null,
    );
  }
  render();
  return h('div', { class: 'form' },
    field('Fråga', textArea(q, 'text', { placeholder: 'T.ex. Vilket år började Aktuellt sändas?' })),
    field('Bild (valfritt)', singleImage(q), 'Visas bakom frågan, som i Duo-appen.'),
    field('Svarsalternativ (markera rätt svar)', list),
    timeField(q));
}

/* ---------- sant/falskt ---------- */

function tfForm(q) {
  const seg = h('div', { class: 'seg big' });
  const render = () => seg.replaceChildren(
    h('button', { class: q.correct !== false ? 'on' : '', onclick: () => { q.correct = true; changed(); render(); } }, 'Sant'),
    h('button', { class: q.correct === false ? 'on' : '', onclick: () => { q.correct = false; changed(); render(); } }, 'Falskt'));
  render();
  return h('div', { class: 'form' },
    field('Påstående', textArea(q, 'text', { placeholder: 'T.ex. Ida har sett alla avsnitt av Vem bor här.' })),
    field('Bild (valfritt)', singleImage(q)),
    field('Rätt svar', seg),
    timeField(q));
}

/* ---------- gissa siffran ---------- */

function numForm(q) {
  const out = h('span', { class: 'muted' });
  const show = () => { const n = parseNumber(q.correct); out.textContent = isFinite(n) ? '= ' + n.toLocaleString('sv-SE') : (String(q.correct || '').trim() ? 'Inte ett tal' : ''); };
  show();
  return h('div', { class: 'form' },
    field('Fråga', textArea(q, 'text', { placeholder: 'T.ex. Hur många kvadratmeter är Gunnars trädgård?' })),
    field('Bild (valfritt)', singleImage(q)),
    field('Rätt svar', h('div', { class: 'row' },
      h('input', {
        type: 'text', inputmode: 'decimal', class: 'short', value: q.correct ?? '', placeholder: 'T.ex. 1974',
        oninput: e => { const n = parseNumber(e.target.value); q.correct = isFinite(n) ? n : e.target.value; show(); changed(); refreshWarnings(); },
      }), out)),
    field('Enhet (valfritt)', textInput(q, 'unit', { class: 'short', placeholder: 'T.ex. kr, år, m²' })),
    h('p', { class: 'field-help' }, 'Poäng: exakt rätt ger 1 000 poäng. Annars får den som är närmast 1 000, tvåan 750, trean 500 och fyran 250.'),
    timeField(q));
}

/* ---------- skriv svaret ---------- */

function textForm(q) {
  return h('div', { class: 'form' },
    field('Fråga', textArea(q, 'text', { placeholder: 'T.ex. I vilken stad är Ida född?' })),
    field('Bild (valfritt)', singleImage(q)),
    field('Godkända svar', textArea(q, 'answers', { rows: 4, placeholder: 'Ett svar per rad, t.ex.\nGöteborg\nGbg' }),
      'Ett godkänt svar per rad. Små stavfel godkänns automatiskt. Vid rättningen ser du alla svar som kommit in och kan godkänna fler med ett klick.'),
    h('p', { class: 'field-help' }, 'Poäng: rätt svar ger 500–1 000 beroende på hur snabbt man svarar.'),
    timeField(q));
}

/* ---------- rätt ordning ---------- */

function orderForm(q) {
  const list = h('div', { class: 'order-list' });
  function render() {
    q.items = q.items || [];
    list.replaceChildren(
      ...q.items.map((it, i) => h('div', { class: 'order-row' },
        h('span', { class: 'order-n' }, i + 1),
        h('input', { type: 'text', value: it, placeholder: `Sak ${i + 1}`, oninput: e => { q.items[i] = e.target.value; changed(); refreshWarnings(); } }),
        h('button', { class: 'icon-btn', disabled: i === 0, onclick: () => { q.items.splice(i - 1, 0, q.items.splice(i, 1)[0]); changed(); render(); } }, '↑'),
        h('button', { class: 'icon-btn', disabled: i === q.items.length - 1, onclick: () => { q.items.splice(i + 1, 0, q.items.splice(i, 1)[0]); changed(); render(); } }, '↓'),
        q.items.length > 3 ? h('button', { class: 'icon-btn danger', onclick: () => { q.items.splice(i, 1); changed(); refreshWarnings(); render(); } }, '✕') : null,
      )),
      q.items.length < 6 ? h('button', { class: 'btn small ghost', onclick: () => { q.items.push(''); changed(); render(); } }, '+ Lägg till') : null,
    );
  }
  render();
  q.labels = q.labels || { top: '', bottom: '' };
  return h('div', { class: 'form' },
    field('Fråga', textArea(q, 'text', { placeholder: 'T.ex. Sortera efter hur länge de jobbat på SVT' })),
    field('Bild (valfritt)', singleImage(q)),
    field('Sakerna i RÄTT ordning', list, 'Skriv dem i rätt ordning. De blandas automatiskt för spelarna.'),
    field('Etiketter (valfritt)', h('div', { class: 'row' },
      textInput(q.labels, 'top', { placeholder: 'Först, t.ex. ”Längst”' }),
      textInput(q.labels, 'bottom', { placeholder: 'Sist, t.ex. ”Kortast”' }))),
    h('p', { class: 'field-help' }, 'Poäng: helt rätt ger 500–1 000 beroende på hur snabbt man svarar. Delvis rätt ger lite poäng för varje sak på rätt plats.'),
    timeField(q));
}
