// Quiz och bilder sparas lokalt i webbläsaren (IndexedDB) på datorn där
// quizzet byggs. Bilderna laddas aldrig upp någonstans.

import { uid } from './util.js';

const DB_NAME = 'julquiz';
let dbp;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('quizzes')) d.createObjectStore('quizzes', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('images')) {
          const s = d.createObjectStore('images', { keyPath: 'id' });
          s.createIndex('quizId', 'quizId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function tx(store, mode, fn) {
  return db().then(d => new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

/* ---------------- quiz ---------------- */

export function newQuiz() {
  const now = Date.now();
  return {
    id: uid(),
    title: 'Vem bor här? – Julquizzet',
    createdAt: now,
    updatedAt: now,
    roster: [],
    settings: { showScores: true },
    questions: [],
  };
}

export const listQuizzes = () =>
  tx('quizzes', 'readonly', s => req2p(s.getAll())).then(l => (l || []).sort((a, b) => b.updatedAt - a.updatedAt));

export const getQuiz = id => tx('quizzes', 'readonly', s => req2p(s.get(id)));

export function saveQuiz(quiz) {
  quiz.updatedAt = Date.now();
  return tx('quizzes', 'readwrite', s => req2p(s.put(quiz)));
}

export async function deleteQuiz(id) {
  const imgs = await tx('images', 'readonly', s => req2p(s.index('quizId').getAllKeys(id)));
  await tx('images', 'readwrite', s => { for (const k of imgs || []) s.delete(k); });
  await tx('quizzes', 'readwrite', s => s.delete(id));
}

/* ---------------- bilder ---------------- */

export async function putImage(quizId, blob, w, h) {
  const id = uid();
  await tx('images', 'readwrite', s => req2p(s.put({ id, quizId, blob, w, h })));
  return id;
}

export const getImage = id => tx('images', 'readonly', s => req2p(s.get(id)));

export const deleteImage = id => tx('images', 'readwrite', s => s.delete(id));

const urlCache = new Map();
export async function imageURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const rec = await getImage(id);
  if (!rec) return null;
  const u = URL.createObjectURL(rec.blob);
  urlCache.set(id, u);
  return u;
}

/** Läser en bildfil, skalar ner till max 1920 px och sparar som JPEG. */
export async function importImageFile(quizId, file, maxSide = 1920) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`Kunde inte läsa "${file.name || 'bilden'}". Är det en HEIC-bild från iPhone? Spara om den som JPG eller PNG.`);
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
  const id = await putImage(quizId, blob, w, h);
  return { id, w, h };
}

/* ---------------- export / import ---------------- */

export const blobToDataURL = b => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });

function imageIdsOf(quiz) {
  const ids = new Set();
  for (const k of ['ok', 'part', 'bad']) for (const s of quiz.sounds?.[k] || []) if (s?.id) ids.add(s.id);
  for (const q of quiz.questions || []) {
    for (const im of q.images || []) if (im && im.id) ids.add(im.id);
    if (q.image && q.image.id) ids.add(q.image.id);
  }
  return [...ids];
}

export async function exportQuiz(id) {
  const quiz = await getQuiz(id);
  const images = {};
  for (const imgId of imageIdsOf(quiz)) {
    const rec = await getImage(imgId);
    if (rec) images[imgId] = { w: rec.w, h: rec.h, data: await blobToDataURL(rec.blob) };
  }
  return { format: 'julquiz', version: 1, exportedAt: new Date().toISOString(), quiz, images };
}

export async function importQuiz(data) {
  if (!data || data.format !== 'julquiz' || !data.quiz) throw new Error('Det här är ingen quizfil från Julquiz.');
  const quiz = JSON.parse(JSON.stringify(data.quiz));
  quiz.id = uid();
  quiz.title = (quiz.title || 'Quiz') + ' (importerat)';
  const map = {};
  for (const [oldId, im] of Object.entries(data.images || {})) {
    const blob = await (await fetch(im.data)).blob();
    map[oldId] = await putImage(quiz.id, blob, im.w, im.h);
  }
  for (const q of quiz.questions || []) {
    for (const im of q.images || []) if (im && map[im.id]) im.id = map[im.id];
    if (q.image && map[q.image.id]) q.image.id = map[q.image.id];
  }
  for (const k of ['ok', 'part', 'bad']) for (const s of quiz.sounds?.[k] || []) if (map[s.id]) s.id = map[s.id];
  await saveQuiz(quiz);
  return quiz;
}

/** Bilden nedskalad (för mobilerna), som data-URL. */
export async function imageDataURL(id, maxSide = 1280, quality = 0.8) {
  const rec = await getImage(id);
  if (!rec?.blob) return null;
  const bmp = await createImageBitmap(rec.blob);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
