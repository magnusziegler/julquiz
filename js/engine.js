// Spelmotorn: vad mobilerna får se, poängräkning och vägen genom kvällen.
//
// Spelets data i realtidsdatabasen (games/KOD):
//   meta     { title, roster[], quizId, createdAt }
//   state    { step, phase, q, total, startAt, endAt, closedAt, pub, result }
//   players  { pid: { name, joinedAt, score, last } }
//   online   { pid: true }
//   answers  { q0: { pid: { v, t } } }
//
// Faser: lobby → question → closed → reveal → (scores) → question … → final

import { shuffle, norm } from './util.js';

export const INTRO_MS = 3500;          // "Fråga 3"-skylten innan svaren öppnar
export const LATE_GRACE = 1500;        // svar som kommer strax efter tiden räknas
export const DEFAULT_TIME = { vbh: 30, mc: 20, tf: 15, num: 30, order: 40 };

export const questionTime = q => Math.max(5, Math.min(300, Number(q.time) || DEFAULT_TIME[q.type] || 20));

const nonEmpty = s => String(s ?? '').trim() !== '';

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

/** Det som mobilerna och storskärmen får veta när frågan visas (inget facit). */
export function buildPublic(q, roster, players) {
  switch (q.type) {
    case 'vbh': {
      const options = shuffle(vbhOptions(q, roster));
      const skip = Object.entries(players || {})
        .filter(([, p]) => p && norm(p.name) === norm(q.resident))
        .map(([pid]) => pid);
      return { type: 'vbh', text: 'Vem bor här?', hint: String(q.text || '').trim(), options, skip };
    }
    case 'mc':
      return { type: 'mc', text: String(q.text || '').trim(), options: mcList(q).map(o => o.text), skip: [] };
    case 'tf':
      return { type: 'tf', text: String(q.text || '').trim(), options: ['Sant', 'Falskt'], skip: [] };
    case 'num':
      return { type: 'num', text: String(q.text || '').trim(), unit: String(q.unit || '').trim(), skip: [] };
    case 'order': {
      const items = orderItems(q).map((text, i) => ({ i, text }));
      let sh = shuffle(items);
      for (let k = 0; k < 12 && items.length > 1 && sh.every((it, idx) => it.i === idx); k++) sh = shuffle(items);
      return {
        type: 'order', text: String(q.text || '').trim(), items: sh,
        labels: { top: String(q.labels?.top || '').trim(), bottom: String(q.labels?.bottom || '').trim() },
        skip: [],
      };
    }
    default:
      return { type: 'mc', text: '?', options: [], skip: [] };
  }
}

/** Rätt svar för en fråga, uttryckt på samma sätt som mobilernas svar. */
export function correctOf(q, pub) {
  switch (q.type) {
    case 'vbh': return (pub.options || []).findIndex(n => norm(n) === norm(q.resident));
    case 'mc': return mcList(q).findIndex(o => o.ok);
    case 'tf': return q.correct === false || q.correct === 'false' ? 1 : 0;
    case 'num': return Number(q.correct);
    case 'order': return (pub.items || []).map((_, i) => i);
  }
}

export function speedPoints(t, startAt, endAt) {
  const T = Math.max(1000, endAt - startAt);
  const f = Math.min(1, Math.max(0, (t - startAt) / T));
  return Math.round(1000 * (1 - f / 2)); // 1000 direkt, 500 i sista sekunden
}

const NUM_RANK_POINTS = [1000, 750, 500, 250];

/**
 * Räknar poäng för en fråga.
 * Returnerar { result, per: { pid: { pts, ok, none?, skip? } } }
 */
export function scoreQuestion(q, pub, answers, players, st) {
  const skip = new Set(pub.skip || []);
  const deadline = (st.closedAt || st.endAt) + LATE_GRACE;
  const valid = Object.entries(answers || {}).filter(([pid, a]) =>
    players[pid] && !skip.has(pid) && a && a.v != null && Number(a.t) <= deadline);
  const per = {};
  const correct = correctOf(q, pub);
  const eligible = Object.keys(players).filter(pid => !skip.has(pid)).length;
  let result;

  if (pub.type === 'vbh' || pub.type === 'mc' || pub.type === 'tf') {
    const counts = new Array((pub.options || []).length).fill(0);
    let nCorrect = 0;
    for (const [pid, a] of valid) {
      const v = Number(a.v);
      if (v >= 0 && v < counts.length) counts[v]++;
      const ok = v === correct;
      if (ok) nCorrect++;
      per[pid] = { pts: ok ? speedPoints(Number(a.t), st.startAt, st.endAt) : 0, ok };
    }
    result = { correct, counts, answered: valid.length, nCorrect, eligible, correctText: (pub.options || [])[correct] ?? '' };
    if (pub.type === 'vbh') result.resident = String(q.resident || '').trim();
  } else if (pub.type === 'num') {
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
      per[x.pid] = { pts: x.pts, ok: rank === 0 };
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
      // seq innehåller ursprungsindex i den ordning spelaren valde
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
  }

  get questions() { return this.quiz.questions || []; }
  get total() { return this.questions.length; }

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

  skipSet() { return new Set(this.state?.pub?.skip || []); }

  eligiblePids() {
    const skip = this.skipSet();
    return Object.keys(this.players).filter(pid => this.online[pid] && !skip.has(pid));
  }

  answeredPids() {
    const skip = this.skipSet();
    return Object.keys(this.answers).filter(pid => this.players[pid] && !skip.has(pid));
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
    const showScores = this.quiz.settings?.showScores !== false;
    switch (s.phase) {
      case 'lobby': return this.total ? 'Starta quizzet' : 'Quizzet har inga frågor';
      case 'question': return this.store.now() < s.startAt ? 'Hoppa över nedräkningen' : 'Stäng frågan nu';
      case 'closed': return 'Visa rätt svar';
      case 'reveal':
        if (s.q >= this.total - 1) return 'Visa vinnarna';
        return showScores ? 'Visa ställningen' : `Fråga ${s.q + 2}`;
      case 'scores': return `Fråga ${s.q + 2}`;
      case 'final': return 'Quizzet är slut';
      default: return 'Nästa';
    }
  }

  async next() {
    const s = this.state;
    if (!s || this.busy) return;
    this.busy = true;
    try {
      const showScores = this.quiz.settings?.showScores !== false;
      switch (s.phase) {
        case 'lobby': if (this.total) await this.goQuestion(0); break;
        case 'question':
          if (this.store.now() < s.startAt) await this.skipIntro();
          else await this.close(true);
          break;
        case 'closed': await this.reveal(); break;
        case 'reveal':
          if (s.q >= this.total - 1) await this.final();
          else if (showScores) await this.setPhase('scores');
          else await this.goQuestion(s.q + 1);
          break;
        case 'scores': await this.goQuestion(s.q + 1); break;
      }
    } catch (e) {
      console.error(e);
      alert('Något gick fel: ' + (e.message || e));
    } finally {
      this.busy = false;
    }
  }

  async writeState(patch) {
    const s = this.state || {};
    const st = { ...s, ...patch, step: (s.step || 0) + 1, total: this.total, title: this.quiz.title || '' };
    this.state = st; // direkt lokalt, så att dubbelklick inte hinner före
    await this.store.set(this.base + '/state', st);
  }

  async goQuestion(i) {
    const q = this.questions[i];
    if (!q) return this.final();
    const pub = buildPublic(q, this.quiz.roster || [], this.players);
    const now = this.store.now();
    const startAt = now + INTRO_MS;
    await this.writeState({ phase: 'question', q: i, startAt, endAt: startAt + questionTime(q) * 1000, closedAt: null, pub, result: null });
  }

  async skipIntro() {
    const s = this.state;
    const now = this.store.now();
    const dur = s.endAt - s.startAt;
    await this.writeState({ startAt: now, endAt: now + dur });
  }

  async close() {
    if (this.state?.phase !== 'question') return;
    const wasBusy = this.busy;
    this.busy = true;
    try {
      await this.writeState({ phase: 'closed', closedAt: Math.min(this.store.now(), this.state.endAt) });
    } finally {
      this.busy = wasBusy;
    }
  }

  async addTime(sec = 10) {
    const s = this.state;
    if (!s || s.phase !== 'question') return;
    await this.writeState({ endAt: s.endAt + sec * 1000 });
  }

  async setPhase(phase) { await this.writeState({ phase }); }

  async reveal() {
    const s = this.state;
    const q = this.questions[s.q];
    const [answers, players] = await Promise.all([
      this.store.get(`${this.base}/answers/q${s.q}`),
      this.store.get(`${this.base}/players`),
    ]);
    const pl = players || {};
    const { result, per } = scoreQuestion(q, s.pub, answers || {}, pl, s);
    const st = { ...s, phase: 'reveal', result, step: (s.step || 0) + 1, total: this.total, title: this.quiz.title || '' };
    const updates = { state: st };
    for (const [pid, r] of Object.entries(per)) {
      updates[`players/${pid}/score`] = (Number(pl[pid]?.score) || 0) + r.pts;
      updates[`players/${pid}/last`] = { q: s.q, ...r };
    }
    this.state = st;
    await this.store.update(this.base, updates);
  }

  async final() { await this.writeState({ phase: 'final' }); }

  async kick(pid) {
    await this.store.update(this.base, { [`players/${pid}`]: null, [`online/${pid}`]: null });
  }

  async restart() {
    const upd = { answers: null, state: { step: (this.state?.step || 0) + 1, phase: 'lobby', q: -1, total: this.total, title: this.quiz.title || '' } };
    for (const pid of Object.keys(this.players)) {
      upd[`players/${pid}/score`] = 0;
      upd[`players/${pid}/last`] = null;
    }
    await this.store.update(this.base, upd);
  }
}

/** Skapar ett nytt spel och returnerar spelkoden. */
export async function createGame(store, quiz, codeFn) {
  let code;
  for (let i = 0; i < 12; i++) {
    code = codeFn();
    const exists = await store.get(`games/${code}/meta`);
    if (!exists) break;
  }
  await store.update(`games/${code}`, {
    meta: { title: quiz.title || '', roster: quiz.roster || [], quizId: quiz.id, createdAt: store.ts() },
    state: { step: 0, phase: 'lobby', q: -1, total: (quiz.questions || []).length, title: quiz.title || '' },
  });
  return code;
}

/** Kontrollerar ett quiz och returnerar en lista med varningar. */
export function validateQuiz(quiz) {
  const warn = [];
  const roster = (quiz.roster || []).filter(nonEmpty);
  if (!quiz.questions?.length) warn.push('Quizzet har inga frågor än.');
  (quiz.questions || []).forEach((q, i) => {
    const n = `Fråga ${i + 1}`;
    for (const w of questionWarnings(q, roster)) warn.push(`${n}: ${w}`);
  });
  return warn;
}

export function questionWarnings(q, roster = []) {
  const w = [];
  if (q.type === 'vbh') {
    if (!nonEmpty(q.resident)) w.push('välj vem som bor här');
    if (!(q.images || []).length) w.push('lägg till minst en bild');
    if (vbhOptions(q, roster).length < 2) w.push('behöver fler namn att välja mellan (fyll i deltagarlistan)');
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
  }
  return w;
}
