// Spelmotorn: vad mobilerna får se, rättning, poängräkning och vägen genom kvällen.
//
// Spelets data i realtidsdatabasen (games/KOD):
//   meta     { title, roster[], quizId, createdAt }
//   state    { step, phase, q, total, startAt, endAt, closedAt, pub, result }
//   players  { pid: { name, joinedAt, score, last } }
//   online   { pid: true }
//   answers  { q0: { pid: { v, t } } }
//   qlog     { q0: { pub, startAt, endAt, closedAt } }   – sparas när frågan ställs, används vid rättningen
//   selfies  { pid: "data:image/jpeg;base64,…" }
//
// Kvällen:
//   lobby → (question → closed) × alla frågor
//         → gradeintro → (review → reveal) × alla frågor
//         → graded → final (vinnaren) → gallery (allas selfies)
// Inga rätta svar och inga poäng visas förrän rättningen.

import { shuffle, norm, fold, lev } from './util.js';

export const INTRO_MS = 3500;          // "Fråga 3"-skylten innan svaren öppnar
export const LATE_GRACE = 1500;        // svar som kommer strax efter tiden räknas
export const DEFAULT_TIME = { vbh: 30, mc: 20, tf: 15, num: 30, order: 40, text: 30 };

export const questionTime = q => Math.max(5, Math.min(300, Number(q.time) || DEFAULT_TIME[q.type] || 20));

const nonEmpty = s => String(s ?? '').trim() !== '';

/** Svarar man genom att skriva? */
export const isTextMode = q => q.type === 'text' || (q.type === 'vbh' && q.answerMode === 'text');

/** Svarsalternativ för Vem bor här: den som bor där + upp till tre andra. */
export function vbhOptions(q, roster = []) {
  const resident = String(q.resident || '').trim();
  let opts = [...new Set((q.options || []).map(s => String(s || '').trim()).filter(Boolean))];
  opts = opts.filter(n => norm(n) !== norm(resident));
  const pool = shuffle(roster.map(s => String(s).trim()).filter(n => n && norm(n) !== norm(resident) && !opts.some(o => norm(o) === norm(n))));
  while (opts.length < 3 && pool.length) opts.push(pool.pop());
  return resident ? [resident, ...opts.slice(0, 3)] : opts.slice(0, 4);
}

function mcList(q) {
  return (q.options || [])
    .map((text, i) => ({ text: String(text ?? '').trim(), ok: i === Number(q.correct) }))
    .filter(o => o.text);
}

function orderItems(q) {
  return (q.items || []).map(s => String(s ?? '').trim()).filter(Boolean);
}

/** Godkända svar för skrivfrågor. */
export function acceptedAnswers(q) {
  if (q.type === 'vbh') return [String(q.resident || '').trim()].filter(Boolean);
  return String(q.answers || '').split(/[\n;]+/).map(s => s.trim()).filter(Boolean);
}

const tol = n => (n >= 9 ? 2 : n >= 4 ? 1 : 0);

/**
 * Automatisk rättning av ett skrivet svar. Tål små stavfel.
 * names: för Vem bor här räcker förnamnet, så länge ingen annan på listan heter likadant.
 */
export function autoJudge(value, accepted, roster = [], { names = false } = {}) {
  const t = fold(value);
  if (!t) return false;
  const tt = t.split(' ');
  for (const acc of accepted) {
    const a = fold(acc);
    if (!a) continue;
    if (t === a) return true;
    if (!names) { if (lev(t, a) <= tol(a.length)) return true; continue; }
    const at = a.split(' ');
    const firstOk = tt[0] === at[0] || lev(tt[0], at[0]) <= tol(at[0].length);
    if (!firstOk) continue;
    if (tt.length > 1 && at.length > 1) {
      if (tt[1][0] === at[1][0]) return true;   // "Cecilia L" / "Cecilia Larsson"
      continue;
    }
    const sameFirst = roster.filter(r => fold(r).split(' ')[0] === at[0]).length;
    if (sameFirst <= 1) return true;            // förnamnet räcker om det är unikt
  }
  return false;
}

/** Grupperar skrivna svar (för Idas godkännande och för storskärmen). */
export function groupTextAnswers(q, pub, answers, players, overrides = {}, roster = []) {
  const skip = new Set(pub?.skip || []);
  const accepted = acceptedAnswers(q);
  const groups = new Map();
  for (const [pid, a] of Object.entries(answers || {})) {
    if (!players[pid] || skip.has(pid) || a?.v == null) continue;
    const raw = String(a.v).trim().slice(0, 60);
    const key = fold(raw);
    if (!key) continue;
    if (!groups.has(key)) {
      const auto = autoJudge(raw, accepted, roster, { names: q.type === 'vbh' });
      groups.set(key, { key, a: raw, n: 0, auto, ok: key in overrides ? !!overrides[key] : auto });
    }
    groups.get(key).n++;
  }
  return [...groups.values()].sort((x, y) => y.n - x.n || x.a.localeCompare(y.a, 'sv'));
}

/** Bildinfo som mobilerna behöver i mobilläget (själva bilderna hämtas separat). */
const pickIm = im => (im && im.id ? {
  id: im.id, w: im.w || 1600, h: im.h || 1200, kind: im.kind || 'inne', note: im.note || null,
  fit: im.fit || 'hela', pos: im.pos || null, zoom: im.zoom || 1,
} : null);

/** Alla bild-id:n i ett quiz. */
export function mediaIds(quiz) {
  const ids = new Set();
  for (const q of quiz.questions || []) {
    for (const im of q.images || []) if (im?.id) ids.add(im.id);
    if (q.image?.id) ids.add(q.image.id);
  }
  return [...ids];
}

/** Det som mobilerna och storskärmen får veta när frågan visas (inget facit). */
export function buildPublic(q, roster, players) {
  const pub = buildPublicCore(q, roster, players);
  if (q.type === 'vbh') pub.images = (q.images || []).slice(0, 4).map(pickIm).filter(Boolean);
  else if (q.image?.id) pub.image = pickIm(q.image);
  return pub;
}

function buildPublicCore(q, roster, players) {
  switch (q.type) {
    case 'vbh': {
      const skip = Object.entries(players || {})
        .filter(([, p]) => p && norm(p.name) === norm(q.resident))
        .map(([pid]) => pid);
      const hint = String(q.text || '').trim();
      if (q.answerMode === 'text') return { type: 'vbh', mode: 'text', text: 'Vem bor här?', hint, skip };
      return { type: 'vbh', mode: 'choice', text: 'Vem bor här?', hint, options: shuffle(vbhOptions(q, roster)), skip };
    }
    case 'mc':
      return { type: 'mc', mode: 'choice', text: String(q.text || '').trim(), options: mcList(q).map(o => o.text), skip: [] };
    case 'tf':
      return { type: 'tf', mode: 'choice', text: String(q.text || '').trim(), options: ['Sant', 'Falskt'], skip: [] };
    case 'num':
      return { type: 'num', mode: 'num', text: String(q.text || '').trim(), unit: String(q.unit || '').trim(), skip: [] };
    case 'text':
      return { type: 'text', mode: 'text', text: String(q.text || '').trim(), skip: [] };
    case 'order': {
      const items = orderItems(q).map((text, i) => ({ i, text }));
      let sh = shuffle(items);
      for (let k = 0; k < 12 && items.length > 1 && sh.every((it, idx) => it.i === idx); k++) sh = shuffle(items);
      return {
        type: 'order', mode: 'order', text: String(q.text || '').trim(), items: sh,
        labels: { top: String(q.labels?.top || '').trim(), bottom: String(q.labels?.bottom || '').trim() },
        skip: [],
      };
    }
    default:
      return { type: 'mc', mode: 'choice', text: '?', options: [], skip: [] };
  }
}

/** Rätt svar för valfrågor, uttryckt som index i pub.options. */
export function correctOf(q, pub) {
  switch (q.type) {
    case 'vbh': return (pub.options || []).findIndex(n => norm(n) === norm(q.resident));
    case 'mc': return mcList(q).findIndex(o => o.ok);
    case 'tf': return q.correct === false || q.correct === 'false' ? 1 : 0;
    case 'num': return Number(q.correct);
    default: return null;
  }
}

export function speedPoints(t, startAt, endAt) {
  const T = Math.max(1000, endAt - startAt);
  const f = Math.min(1, Math.max(0, (t - startAt) / T));
  return Math.round(1000 * (1 - f / 2)); // 1000 direkt, 500 i sista sekunden
}

const NUM_RANK_POINTS = [1000, 750, 500, 250];

/**
 * Rättar en fråga.
 * Returnerar { result, per: { pid: { pts, ok, none?, skip? } } }
 */
export function scoreQuestion(q, pub, answers, players, st, { overrides = {}, roster = [] } = {}) {
  const skip = new Set(pub.skip || []);
  const deadline = (st.closedAt || st.endAt) + LATE_GRACE;
  const valid = Object.entries(answers || {}).filter(([pid, a]) =>
    players[pid] && !skip.has(pid) && a && a.v != null && a.v !== '' && Number(a.t) <= deadline);
  const per = {};
  const eligible = Object.keys(players).filter(pid => !skip.has(pid)).length;
  let result;

  if (pub.mode === 'text') {
    const groups = groupTextAnswers(q, pub, Object.fromEntries(valid), players, overrides, roster);
    const okKeys = new Set(groups.filter(g => g.ok).map(g => g.key));
    let nCorrect = 0;
    for (const [pid, a] of valid) {
      const ok = okKeys.has(fold(String(a.v).trim().slice(0, 60)));
      if (ok) nCorrect++;
      per[pid] = { pts: ok ? speedPoints(Number(a.t), st.startAt, st.endAt) : 0, ok, v: String(a.v).slice(0, 60) };
    }
    result = {
      correctText: acceptedAnswers(q)[0] || '', answered: valid.length, nCorrect, eligible,
      top: groups.slice(0, 8).map(g => ({ a: g.a, n: g.n, ok: g.ok })),
    };
    if (pub.type === 'vbh') result.resident = String(q.resident || '').trim();
  } else if (pub.type === 'vbh' || pub.type === 'mc' || pub.type === 'tf') {
    const correct = correctOf(q, pub);
    const counts = new Array((pub.options || []).length).fill(0);
    let nCorrect = 0;
    for (const [pid, a] of valid) {
      const v = Number(a.v);
      if (v >= 0 && v < counts.length) counts[v]++;
      const ok = v === correct;
      if (ok) nCorrect++;
      per[pid] = { pts: ok ? speedPoints(Number(a.t), st.startAt, st.endAt) : 0, ok, v: (pub.options || [])[v] ?? '' };
    }
    result = { correct, counts, answered: valid.length, nCorrect, eligible, correctText: (pub.options || [])[correct] ?? '' };
    if (pub.type === 'vbh') result.resident = String(q.resident || '').trim();
  } else if (pub.type === 'num') {
    const correct = Number(q.correct);
    const list = valid
      .map(([pid, a]) => ({ pid, v: Number(a.v), t: Number(a.t) }))
      .filter(x => isFinite(x.v))
      .map(x => ({ ...x, d: Math.abs(x.v - correct) }))
      .sort((a, b) => a.d - b.d || a.t - b.t);
    let rank = 0, prev = null;
    list.forEach((x, i) => {
      if (prev === null || x.d !== prev) rank = i;
      prev = x.d;
      x.rank = rank;
      x.pts = x.d === 0 ? 1000 : (NUM_RANK_POINTS[rank] ?? 0);
      per[x.pid] = { pts: x.pts, ok: rank === 0, v: x.v };
    });
    result = {
      correct, unit: pub.unit || '',
      values: list.slice(0, 300).map(x => x.v),
      best: list.slice(0, 3).map(x => ({ name: players[x.pid]?.name || '?', v: x.v, pts: x.pts })),
      exact: list.filter(x => x.d === 0).length,
      answered: list.length, eligible,
      nCorrect: list.filter(x => x.rank === 0).length,
    };
  } else if (pub.type === 'order') {
    const n = (pub.items || []).length;
    let nCorrect = 0;
    for (const [pid, a] of valid) {
      const seq = Array.isArray(a.v) ? a.v.map(Number) : Object.values(a.v || {}).map(Number);
      const k = seq.filter((v, idx) => v === idx).length;
      const full = n > 0 && k === n && seq.length === n;
      if (full) nCorrect++;
      per[pid] = { pts: full ? speedPoints(Number(a.t), st.startAt, st.endAt) : Math.round(400 * k / Math.max(1, n)), ok: full, k };
    }
    const texts = [...(pub.items || [])].sort((a, b) => a.i - b.i).map(it => it.text);
    result = { correctTexts: texts, labels: pub.labels || {}, nCorrect, answered: valid.length, eligible };
  }

  for (const pid of Object.keys(players)) {
    if (skip.has(pid)) per[pid] = { pts: 0, ok: false, skip: true };
    else if (!per[pid]) per[pid] = { pts: 0, ok: false, none: true };
  }
  return { result, per };
}

/* ======================================================================
   Driver – styr kvällen. Körs i programledarvyn (eller storskärmen när
   den styrs med tangentbordet). Bara ett fönster ska styra åt gången.
   ====================================================================== */

export class Driver {
  constructor(store, code, quiz, onChange = () => {}) {
    this.store = store;
    this.code = code;
    this.base = 'games/' + code;
    this.quiz = quiz;
    this.onChange = onChange;
    this.state = null;
    this.players = {};
    this.online = {};
    this.answers = {};
    this.busy = false;
    this._ansQ = null;
    this._ansOff = null;
    this._allSince = null;
    try { this.overrides = JSON.parse(localStorage.getItem('julquiz_ovr_' + code) || '{}'); } catch { this.overrides = {}; }
  }

  get questions() { return this.quiz.questions || []; }
  get total() { return this.questions.length; }
  get roster() { return (this.quiz.roster || []).filter(Boolean); }

  start() {
    const s = this.store, b = this.base;
    this._offs = [
      s.on(b + '/state', v => { this.state = v; this._watchAnswers(); this.onChange('state'); }),
      s.on(b + '/players', v => { this.players = v || {}; this.onChange('players'); }),
      s.on(b + '/online', v => { this.online = v || {}; this.onChange('online'); }),
    ];
    this._tick = setInterval(() => this.tick(), 200);
  }

  stop() {
    (this._offs || []).forEach(off => off && off());
    if (this._ansOff) this._ansOff();
    clearInterval(this._tick);
  }

  _watchAnswers() {
    const q = this.state?.q;
    if (q === this._ansQ) return;
    if (this._ansOff) this._ansOff();
    this._ansQ = q;
    this.answers = {};
    if (q == null || q < 0) { this._ansOff = null; return; }
    this._ansOff = this.store.on(`${this.base}/answers/q${q}`, v => { this.answers = v || {}; this.onChange('answers'); });
  }

  /* ---- Idas godkännanden av skrivna svar ---- */
  overridesFor(q) { return this.overrides['q' + q] || {}; }
  setOverride(q, key, ok) {
    const o = this.overrides['q' + q] = this.overridesFor(q);
    o[key] = ok;
    try { localStorage.setItem('julquiz_ovr_' + this.code, JSON.stringify(this.overrides)); } catch {}
    this.onChange('overrides');
  }
  textGroups() {
    const s = this.state;
    const q = this.questions[s?.q];
    if (!q || !s?.pub || s.pub.mode !== 'text') return [];
    return groupTextAnswers(q, s.pub, this.answers, this.players, this.overridesFor(s.q), this.roster);
  }

  skipSet() { return new Set(this.state?.pub?.skip || []); }

  // Den som bor i hemmet ser samma skärm och kan svara som vanligt (svaret räknas inte),
  // så hen räknas med här – annars skulle storskärmen avslöja att någon saknas.
  eligiblePids() {
    return Object.keys(this.players).filter(pid => this.online[pid]);
  }

  answeredPids() {
    return Object.keys(this.answers).filter(pid => this.players[pid]);
  }

  tick() {
    const s = this.state;
    if (!s || this.busy || s.phase !== 'question') return;
    const now = this.store.now();
    if (now >= s.endAt) { this.close(); return; }
    if (now < s.startAt) return;
    const el = this.eligiblePids();
    if (el.length && el.every(pid => this.answers[pid])) {
      if (!this._allSince) this._allSince = now;
      if (now - this._allSince > 900) this.close();
    } else {
      this._allSince = null;
    }
  }

  nextLabel() {
    const s = this.state;
    if (!s) return '…';
    const last = s.q >= this.total - 1;
    switch (s.phase) {
      case 'lobby': return this.total ? 'Starta quizzet' : 'Quizzet har inga frågor';
      case 'question': return this.store.now() < s.startAt ? 'Hoppa över nedräkningen' : 'Stäng frågan nu';
      case 'closed': return last ? 'Dags att rätta!' : `Fråga ${s.q + 2}`;
      case 'gradeintro': return 'Rätta fråga 1';
      case 'review': return 'Visa rätt svar';
      case 'reveal': return last ? 'Avsluta rättningen' : `Rätta fråga ${s.q + 2}`;
      case 'graded': return 'Presentera vinnaren!';
      case 'final': return 'Visa allas selfies';
      case 'gallery': return 'Quizzet är slut';
      default: return 'Nästa';
    }
  }

  async next() {
    const s = this.state;
    if (!s || this.busy) return;
    this.busy = true;
    try {
      const last = s.q >= this.total - 1;
      switch (s.phase) {
        case 'lobby': if (this.total) await this.goQuestion(0); break;
        case 'question':
          if (this.store.now() < s.startAt) await this.skipIntro();
          else await this.close();
          break;
        case 'closed':
          if (last) await this.writeState({ phase: 'gradeintro', q: -1, pub: null, result: null });
          else await this.goQuestion(s.q + 1);
          break;
        case 'gradeintro': await this.review(0); break;
        case 'review': await this.reveal(); break;
        case 'reveal':
          if (last) await this.writeState({ phase: 'graded', q: -1, pub: null, result: null });
          else await this.review(s.q + 1);
          break;
        case 'graded': await this.writeState({ phase: 'final' }); break;
        case 'final': await this.writeState({ phase: 'gallery' }); break;
      }
    } catch (e) {
      console.error(e);
      alert('Något gick fel: ' + (e.message || e));
    } finally {
      this.busy = false;
    }
  }

  makeState(patch) {
    const s = this.state || {};
    return { ...s, ...patch, step: (s.step || 0) + 1, total: this.total, title: this.quiz.title || '' };
  }

  async writeState(patch, extra = null) {
    const st = this.makeState(patch);
    this.state = st; // direkt lokalt, så att dubbelklick inte hinner före
    if (extra) await this.store.update(this.base, { state: st, ...extra });
    else await this.store.set(this.base + '/state', st);
  }

  async goQuestion(i) {
    const q = this.questions[i];
    if (!q) return;
    const pub = buildPublic(q, this.roster, this.players);
    const now = this.store.now();
    const startAt = now + INTRO_MS;
    const endAt = startAt + questionTime(q) * 1000;
    await this.writeState({ phase: 'question', q: i, startAt, endAt, closedAt: null, pub, result: null },
      { [`qlog/q${i}`]: { pub, startAt, endAt } });
  }

  async skipIntro() {
    const s = this.state;
    const now = this.store.now();
    const endAt = now + (s.endAt - s.startAt);
    await this.writeState({ startAt: now, endAt }, { [`qlog/q${s.q}/startAt`]: now, [`qlog/q${s.q}/endAt`]: endAt });
  }

  async close() {
    if (this.state?.phase !== 'question') return;
    const wasBusy = this.busy;
    this.busy = true;
    try {
      const closedAt = Math.min(this.store.now(), this.state.endAt);
      await this.writeState({ phase: 'closed', closedAt }, { [`qlog/q${this.state.q}/closedAt`]: closedAt });
    } finally {
      this.busy = wasBusy;
    }
  }

  async addTime(sec = 10) {
    const s = this.state;
    if (!s || s.phase !== 'question') return;
    const endAt = s.endAt + sec * 1000;
    await this.writeState({ endAt }, { [`qlog/q${s.q}/endAt`]: endAt });
  }

  /** Rättningen: visa frågan igen (utan svar). */
  async review(i) {
    const q = this.questions[i];
    let log = await this.store.get(`${this.base}/qlog/q${i}`);
    if (!log || !log.pub) {
      // Frågan ställdes aldrig – visa den ändå, utan svar
      const pub = buildPublic(q, this.roster, this.players);
      log = { pub, startAt: 0, endAt: 1, closedAt: 1 };
    }
    await this.writeState({ phase: 'review', q: i, pub: log.pub, startAt: log.startAt, endAt: log.endAt, closedAt: log.closedAt || log.endAt, result: null });
  }

  /** Rättningen: visa rätt svar och räkna poäng. */
  async reveal() {
    const s = this.state;
    const q = this.questions[s.q];
    const [answers, players] = await Promise.all([
      this.store.get(`${this.base}/answers/q${s.q}`),
      this.store.get(`${this.base}/players`),
    ]);
    const pl = players || {};
    const { result, per } = scoreQuestion(q, s.pub, answers || {}, pl, s, { overrides: this.overridesFor(s.q), roster: this.roster });
    const st = this.makeState({ phase: 'reveal', result });
    const updates = { state: st };
    for (const [pid, r] of Object.entries(per)) {
      updates[`players/${pid}/score`] = (Number(pl[pid]?.score) || 0) + r.pts;
      updates[`players/${pid}/last`] = { q: s.q, ...r };
    }
    this.state = st;
    await this.store.update(this.base, updates);
  }

  /** Var visas quizzet: 'tv' (storskärm) eller 'phone' (alla ser allt i mobilen). */
  async setView(view) {
    if (!this.state) return;
    await this.writeState({ view });
  }

  async deleteMedia() {
    await this.store.set(this.base + '/qlog/media', null);
    try { localStorage.removeItem('julquiz_media_' + this.code); } catch {}
  }

  async kick(pid) {
    await this.store.update(this.base, { [`players/${pid}`]: null, [`online/${pid}`]: null, [`selfies/${pid}`]: null });
  }

  async deleteSelfies() {
    const sf = (await this.store.get(this.base + '/selfies')) || {};
    const upd = {};
    for (const pid of Object.keys(sf)) upd[`selfies/${pid}`] = null;
    if (Object.keys(upd).length) await this.store.update(this.base, upd);
    return Object.keys(upd).length;
  }

  async restart() {
    const upd = { answers: null, state: this.makeState({ phase: 'lobby', q: -1, pub: null, result: null }) };
    // Frågeloggen nollställs, men bilderna till mobilerna (qlog/media) ligger kvar
    const n = Math.max(this.state?.total || 0, (this.quiz.questions || []).length);
    for (let i = 0; i < n; i++) upd[`qlog/q${i}`] = null;
    for (const pid of Object.keys(this.players)) {
      upd[`players/${pid}/score`] = 0;
      upd[`players/${pid}/last`] = null;
    }
    this.overrides = {};
    try { localStorage.removeItem('julquiz_ovr_' + this.code); } catch {}
    await this.store.update(this.base, upd);
  }
}

/** Skapar ett nytt spel och returnerar spelkoden. */
export async function createGame(store, quiz, codeFn, sounds = null) {
  let code;
  for (let i = 0; i < 12; i++) {
    code = codeFn();
    const exists = await store.get(`games/${code}/meta`);
    if (!exists) break;
  }
  await store.update(`games/${code}`, {
    meta: { title: quiz.title || '', roster: quiz.roster || [], quizId: quiz.id, createdAt: store.ts(), sounds: sounds || null },
    state: { step: 0, phase: 'lobby', q: -1, view: 'tv', total: (quiz.questions || []).length, title: quiz.title || '' },
  });
  return code;
}

/** Kontrollerar ett quiz och returnerar en lista med varningar. */
export function validateQuiz(quiz) {
  const warn = [];
  const roster = (quiz.roster || []).filter(nonEmpty);
  if (!quiz.questions?.length) warn.push('Quizzet har inga frågor än.');
  (quiz.questions || []).forEach((q, i) => {
    for (const w of questionWarnings(q, roster)) warn.push(`Fråga ${i + 1}: ${w}`);
  });
  return warn;
}

export function questionWarnings(q, roster = []) {
  const w = [];
  if (q.type === 'vbh') {
    if (!nonEmpty(q.resident)) w.push('välj vem som bor här');
    if (!(q.images || []).length) w.push('lägg till minst en bild');
    if (q.answerMode !== 'text' && vbhOptions(q, roster).length < 2) w.push('behöver fler namn att välja mellan (fyll i deltagarlistan)');
  } else if (q.type === 'mc') {
    if (!nonEmpty(q.text)) w.push('skriv frågan');
    const l = mcList(q);
    if (l.length < 2) w.push('behöver minst två svarsalternativ');
    if (!l.some(o => o.ok)) w.push('markera rätt svar');
  } else if (q.type === 'tf') {
    if (!nonEmpty(q.text)) w.push('skriv påståendet');
  } else if (q.type === 'num') {
    if (!nonEmpty(q.text)) w.push('skriv frågan');
    if (!isFinite(Number(q.correct)) || !nonEmpty(q.correct)) w.push('fyll i rätt svar (ett tal)');
  } else if (q.type === 'order') {
    if (!nonEmpty(q.text)) w.push('skriv frågan');
    if (orderItems(q).length < 3) w.push('behöver minst tre saker att ordna');
  } else if (q.type === 'text') {
    if (!nonEmpty(q.text)) w.push('skriv frågan');
    if (!acceptedAnswers(q).length) w.push('skriv minst ett godkänt svar');
  }
  return w;
}
