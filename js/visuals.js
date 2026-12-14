// Delade grafiska bitar: kritat hus, handritade pilar och bildmosaik.

import { h } from './util.js';

let fid = 0;

/** Eget kritat hus med frågetecken (inte programmets logga). */
export function houseIcon(size = 120, cls = '') {
  const id = 'rough' + (++fid);
  const el = h('span', { class: 'house-icon ' + cls, style: { width: size + 'px', height: size + 'px', display: 'inline-block' } });
  el.innerHTML = `
  <svg viewBox="0 0 120 120" width="100%" height="100%" aria-hidden="true">
    <defs><filter id="${id}" x="-10%" y="-10%" width="120%" height="120%">
      <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="4" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="3"/>
    </filter></defs>
    <g filter="url(#${id})">
      <g fill="none" stroke="#111" stroke-opacity=".55" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" transform="translate(2 3)">
        <path d="M14 58 L60 18 L106 58"/><path d="M26 50 V106 H94 V50"/><path d="M80 32 V14 H91 V42"/>
      </g>
      <g fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 58 L60 18 L106 58"/><path d="M26 50 V106 H94 V50"/><path d="M80 32 V14 H91 V42"/>
      </g>
    </g>
    <text x="60" y="98" text-anchor="middle" font-family="Cabin Sketch" font-weight="700" font-size="50"
      fill="#fff" stroke="#111" stroke-width="5" paint-order="stroke fill">?</text>
  </svg>`;
  return el;
}

/**
 * Handritad pil från (x1,y1) till (x2,y2) i ett SVG-lager.
 * Returnerar en <g>-sträng.
 */
function arrowPath(x1, y1, x2, y2, bend = 0.22) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const cx = (x1 + x2) / 2 + nx * len * bend, cy = (y1 + y2) / 2 + ny * len * bend;
  // tangent vid spetsen
  const tx = x2 - cx, ty = y2 - cy, tl = Math.hypot(tx, ty) || 1;
  const ux = tx / tl, uy = ty / tl;
  const head = Math.min(34, len * 0.28);
  const a = 0.5;
  const hx1 = x2 - head * (ux * Math.cos(a) - uy * Math.sin(a));
  const hy1 = y2 - head * (uy * Math.cos(a) + ux * Math.sin(a));
  const hx2 = x2 - head * (ux * Math.cos(-a) - uy * Math.sin(-a));
  const hy2 = y2 - head * (uy * Math.cos(-a) + ux * Math.sin(-a));
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)} M${hx1.toFixed(1)} ${hy1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} L${hx2.toFixed(1)} ${hy2.toFixed(1)}`;
}

/**
 * Var bilden hamnar i en ruta.
 *  - "hela" (standard): hela bilden syns, centrerad
 *  - "fyll": rutan fylls, utsnittet styrs av pos {x,y} (0–100) och zoom (1–3)
 * Returnerar {ox, oy, w, h} i rutans pixlar.
 */
export function placeImage(box, im) {
  const iw = im.w || 1600, ih = im.h || 1200;
  if (im.fit === 'fyll') {
    const s = Math.max(box.w / iw, box.h / ih) * Math.max(1, Math.min(3, Number(im.zoom) || 1));
    const w = iw * s, h = ih * s;
    const px = im.pos?.x ?? 50, py = im.pos?.y ?? 50;
    return { ox: (box.w - w) * px / 100, oy: (box.h - h) * py / 100, w, h };
  }
  const s = Math.min(box.w / iw, box.h / ih);
  const w = iw * s, h = ih * s;
  return { ox: (box.w - w) / 2, oy: (box.h - h) / 2, w, h };
}

export function applyPlacement(img, p) {
  Object.assign(img.style, { left: p.ox + 'px', top: p.oy + 'px', width: p.w + 'px', height: p.h + 'px' });
}

/**
 * Lägger en kritad etikett + pil ovanpå en bildruta.
 * box: {w,h} rutans storlek i px. place: {ox,oy,w,h} var bilden ligger i rutan.
 * note: {x,y,text} där x,y är 0–1 i bilden.
 */
export function noteLayer(box, place, note, scale = 1, { safeTop = 0 } = {}) {
  if (!note || !note.text || note.x == null) return null;
  const tx = place.ox + note.x * place.w, ty = place.oy + note.y * place.h;
  if (tx < 0 || ty < safeTop * 0.5 || tx > box.w || ty > box.h) return null;

  const fontPx = Math.round(Math.max(40, Math.min(88, box.h * 0.095)) * scale);
  const labelW = Math.min(box.w * 0.72, note.text.length * fontPx * 0.66 + 24 * scale);
  const labelH = fontPx * (labelW >= box.w * 0.72 ? 2.1 : 1.15);
  const m = 14 * scale;
  const arrowLen = Math.max(80 * scale, Math.min(box.w, box.h) * 0.17);

  // Prova riktningar, först in mot rutans mitt, tills etiketten får plats
  let base = Math.atan2(box.h / 2 - ty, box.w / 2 - tx);
  if (Math.hypot(box.w / 2 - tx, box.h / 2 - ty) < 40 * scale) base = Math.PI * 0.8;
  const steps = [0, 0.785, -0.785, 1.571, -1.571, 2.356, -2.356, 3.1416];
  let pick = null;
  for (const st of steps) {
    const a = base + st, ux = Math.cos(a), uy = Math.sin(a);
    const ext = Math.min((labelW / 2) / (Math.abs(ux) || 1e-4), (labelH / 2) / (Math.abs(uy) || 1e-4));
    const d = ext + arrowLen + 10 * scale;
    const lx = tx + ux * d, ly = ty + uy * d;
    if (lx - labelW / 2 >= m && lx + labelW / 2 <= box.w - m && ly - labelH / 2 >= m + safeTop && ly + labelH / 2 <= box.h - m) {
      pick = { lx, ly, ux, uy, ext };
      break;
    }
  }
  if (!pick) {
    const ux = Math.cos(base), uy = Math.sin(base);
    const ext = Math.min((labelW / 2) / (Math.abs(ux) || 1e-4), (labelH / 2) / (Math.abs(uy) || 1e-4));
    let lx = tx + ux * (ext + arrowLen), ly = ty + uy * (ext + arrowLen);
    lx = Math.max(labelW / 2 + m, Math.min(box.w - labelW / 2 - m, lx));
    ly = Math.max(labelH / 2 + m + safeTop, Math.min(box.h - labelH / 2 - m, ly));
    pick = { lx, ly, ux, uy, ext };
  }
  const { lx, ly } = pick;
  const vx = tx - lx, vy = ty - ly, vl = Math.hypot(vx, vy) || 1;
  const ex = Math.min((labelW / 2) / (Math.abs(vx / vl) || 1e-4), (labelH / 2) / (Math.abs(vy / vl) || 1e-4));
  const sx = lx + (vx / vl) * (ex + 8 * scale), sy = ly + (vy / vl) * (ex + 8 * scale);
  const stop = 10 * scale;
  const ax = tx - (vx / vl) * stop, ay = ty - (vy / vl) * stop;
  const showArrow = vl > ex + 40 * scale;

  const id = 'nf' + (++fid);
  const layer = h('div', { class: 'note-layer' });
  const d = showArrow ? arrowPath(sx, sy, ax, ay, vx > 0 ? -0.22 : 0.22) : '';
  layer.innerHTML = `
    <svg class="note-svg" width="${box.w}" height="${box.h}" viewBox="0 0 ${box.w} ${box.h}" aria-hidden="true">
      <defs><filter id="${id}" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/>
        <feDisplacementMap in="SourceGraphic" in2="n" scale="${(3 * scale).toFixed(1)}"/>
      </filter></defs>
      ${d ? `<g filter="url(#${id})" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="${d}" stroke="#000" stroke-opacity=".45" stroke-width="${(11 * scale).toFixed(1)}" transform="translate(${2 * scale} ${3 * scale})"/>
        <path d="${d}" stroke="#fff" stroke-width="${(6.5 * scale).toFixed(1)}"/>
      </g>` : ''}
    </svg>`;
  const label = h('div', {
    class: 'note-label chalk',
    style: { left: lx + 'px', top: ly + 'px', fontSize: fontPx + 'px', width: labelW + 'px' },
  }, note.text);
  layer.append(label);
  return layer;
}

/** Rutor för 1–4 bilder i ett område (w×h), med glipa g. */
export function mosaicRects(n, w, h, g = 10) {
  if (n <= 1) return [{ x: 0, y: 0, w, h }];
  if (n === 2) {
    const cw = (w - g) / 2;
    return [{ x: 0, y: 0, w: cw, h }, { x: cw + g, y: 0, w: cw, h }];
  }
  if (n === 3) {
    const bw = Math.round((w - g) * 0.6), sw = w - g - bw, sh = (h - g) / 2;
    return [{ x: 0, y: 0, w: bw, h }, { x: bw + g, y: 0, w: sw, h: sh }, { x: bw + g, y: sh + g, w: sw, h: sh }];
  }
  const cw = (w - g) / 2, ch = (h - g) / 2;
  return [
    { x: 0, y: 0, w: cw, h: ch }, { x: cw + g, y: 0, w: cw, h: ch },
    { x: 0, y: ch + g, w: cw, h: ch }, { x: cw + g, y: ch + g, w: cw, h: ch },
  ];
}

/**
 * Bygger en bildmosaik i full storskärmsstorlek (W×H px).
 * images: [{id,w,h,kind,note,fit,pos,zoom}], getURL: id → Promise<url>
 * Varje ruta får tile._img, tile._rect och tile._im (används för att dra i utsnittet).
 */
export function renderMosaic(images, W, H, getURL, { gap = 10, kenburns = false, notes = true, stagger = true, reserveTop = 0, noteScale = 1 } = {}) {
  const list = (images || []).slice(0, 4);
  const wrap = h('div', { class: 'mosaic', style: { width: W + 'px', height: H + 'px' } });
  const rects = mosaicRects(list.length, W, H, gap);
  list.forEach((im, i) => {
    const r = rects[i];
    const tile = h('div', {
      class: 'tile' + (stagger ? ' tile-in' : '') + (im.fit === 'fyll' ? ' is-fill' : ' is-whole'),
      style: { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', animationDelay: (stagger ? i * 140 : 0) + 'ms' },
      dataset: { i },
    });
    const inner = h('div', { class: 'tile-inner' + (kenburns ? ' kb' + (i % 2 ? ' kb2' : '') : '') });
    const bg = im.fit === 'fyll' ? null : h('img', { class: 'tile-bg', alt: '', draggable: 'false' });
    const img = h('img', { class: 'tile-img', alt: '', draggable: 'false' });
    const place = placeImage({ w: r.w, h: r.h }, im);
    applyPlacement(img, place);
    Promise.resolve(getURL(im.id)).then(u => {
      if (!u) { tile.classList.add('missing'); return; }
      img.src = u;
      if (bg) bg.src = u;
    });
    if (bg) inner.append(bg);
    inner.append(img);
    if (notes && im.note) {
      const nl = noteLayer({ w: r.w, h: r.h }, place, im.note, noteScale, { safeTop: Math.max(0, reserveTop - r.y) });
      if (nl) inner.append(nl);
    }
    tile.append(inner);
    if (im.kind === 'ute') tile.append(h('span', { class: 'tile-tag chalk' }, 'Utsidan'));
    tile._img = img; tile._rect = r; tile._im = im;
    wrap.append(tile);
  });
  return wrap;
}

/** Konfetti/snö på en canvas över hela skärmen (vinnarvyn). */
export function confetti(canvas, { count = 180, colors = ['#ffffff', '#00c800', '#9fcbe3', '#f6b44b', '#f28b82'] } = {}) {
  const g = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const parts = Array.from({ length: count }, () => ({
    x: Math.random() * W, y: -Math.random() * H, r: 5 + Math.random() * 9,
    vy: 1.5 + Math.random() * 3, vx: -1 + Math.random() * 2, a: Math.random() * 6.28, va: -0.1 + Math.random() * 0.2,
    c: colors[Math.floor(Math.random() * colors.length)], sq: Math.random() < 0.6,
  }));
  let raf;
  const step = () => {
    g.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.y += p.vy; p.x += p.vx + Math.sin(p.y / 60) * 0.6; p.a += p.va;
      if (p.y > H + 20) { p.y = -20; p.x = Math.random() * W; }
      g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c;
      if (p.sq) g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else { g.beginPath(); g.arc(0, 0, p.r / 2.4, 0, 6.28); g.fill(); }
      g.restore();
    }
    raf = requestAnimationFrame(step);
  };
  step();
  return () => cancelAnimationFrame(raf);
}
