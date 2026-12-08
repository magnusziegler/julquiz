// Selfie med julfilter. Filtren ritas runt en oval som man placerar ansiktet i.

export const FILTERS = [
  { id: 'tomte', label: 'Tomte' },
  { id: 'alv', label: 'Alv' },
  { id: 'ren', label: 'Ren' },
  { id: 'gran', label: 'Julgran' },
  { id: 'lucia', label: 'Lucia' },
  { id: 'ingen', label: 'Utan' },
];

// Ansiktsovalen, som andel av bildens sida
export const FACE = { cx: 0.5, cy: 0.57, rx: 0.24, ry: 0.31 };

export async function startCamera(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocam');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 960 } },
    audio: false,
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();
  return stream;
}

export function stopCamera(stream) {
  try { stream?.getTracks().forEach(t => t.stop()); } catch {}
}

/** Tar en kvadratisk, spegelvänd bild ur videon och ritar filtret ovanpå. */
export function snap(video, filterId, size = 360) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const vw = video.videoWidth, vh = video.videoHeight;
  const m = Math.min(vw, vh);
  g.save();
  g.translate(size, 0);
  g.scale(-1, 1);
  g.drawImage(video, (vw - m) / 2, (vh - m) / 2, m, m, 0, 0, size, size);
  g.restore();
  drawFilter(g, filterId, size);
  return c.toDataURL('image/jpeg', 0.78);
}

/** Streckad oval som visar var ansiktet ska vara (bara i sökaren). */
export function drawGuide(g, S) {
  g.save();
  g.setLineDash([S * 0.02, S * 0.018]);
  g.lineWidth = Math.max(2, S * 0.006);
  g.strokeStyle = 'rgba(255,255,255,.75)';
  g.beginPath();
  g.ellipse(FACE.cx * S, FACE.cy * S, FACE.rx * S, FACE.ry * S, 0, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

/* ------------------------------------------------------------ ritverktyg */

function fluff(g, pts, r, S, fill = '#fff', shade = '#d9dde3') {
  g.fillStyle = shade;
  for (const [x, y, k = 1] of pts) { g.beginPath(); g.arc(x * S, y * S + r * S * 0.18, r * S * k, 0, 7); g.fill(); }
  g.fillStyle = fill;
  for (const [x, y, k = 1] of pts) { g.beginPath(); g.arc(x * S, y * S, r * S * k, 0, 7); g.fill(); }
}

function line(a, b, n) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);
  return out;
}

function star(g, x, y, r, points = 5) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + i * Math.PI / points;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

function shadow(g, S, on = true) {
  if (on) { g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = S * 0.02; g.shadowOffsetY = S * 0.008; }
  else { g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; }
}

/* ------------------------------------------------------------ filtren */

export function drawFilter(g, id, S) {
  g.save();
  ({ tomte, alv, ren, gran, lucia }[id] || (() => {}))(g, S);
  g.restore();
}

function tomte(g, S) {
  // Mössa
  shadow(g, S);
  const grad = g.createLinearGradient(0.25 * S, 0, 0.8 * S, 0.3 * S);
  grad.addColorStop(0, '#e23030'); grad.addColorStop(1, '#a81616');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0.23 * S, 0.29 * S);
  g.bezierCurveTo(0.24 * S, 0.06 * S, 0.56 * S, -0.03 * S, 0.84 * S, 0.12 * S);
  g.bezierCurveTo(0.9 * S, 0.16 * S, 0.87 * S, 0.24 * S, 0.8 * S, 0.21 * S);
  g.bezierCurveTo(0.72 * S, 0.15 * S, 0.68 * S, 0.19 * S, 0.77 * S, 0.29 * S);
  g.closePath();
  g.fill();
  shadow(g, S, false);
  // Pälskant och tofs
  fluff(g, line([0.22, 0.29], [0.78, 0.29], 12), 0.038, S);
  fluff(g, line([0.24, 0.25], [0.76, 0.25], 10), 0.03, S);
  fluff(g, [[0.84, 0.2, 1.4], [0.81, 0.18], [0.87, 0.18], [0.84, 0.23]], 0.032, S);
  // Skägg: en halvmåne runt hakan som lämnar munnen fri
  const beard = [];
  for (let i = 0; i <= 20; i++) {
    const a = Math.PI * (0.05 + 0.9 * i / 20);
    beard.push([0.5 + Math.cos(a) * 0.27, 0.64 + Math.sin(a) * 0.31]);
  }
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(0.77 * S, 0.58 * S);
  for (const [x, y] of beard) g.lineTo(x * S, y * S);
  g.lineTo(0.23 * S, 0.58 * S);
  g.quadraticCurveTo(0.5 * S, 0.92 * S, 0.77 * S, 0.58 * S);
  g.fill();
  fluff(g, beard, 0.045, S);
  fluff(g, [[0.25, 0.59], [0.75, 0.59], [0.24, 0.65], [0.76, 0.65]], 0.04, S);
  const inner = [];
  for (let i = 1; i < 10; i++) {
    const t = i / 10, x = (1 - t) * (1 - t) * 0.23 + 2 * (1 - t) * t * 0.5 + t * t * 0.77;
    const y = (1 - t) * (1 - t) * 0.58 + 2 * (1 - t) * t * 0.92 + t * t * 0.58;
    inner.push([x, y + 0.012]);
  }
  fluff(g, inner, 0.026, S);
  // Mustasch
  fluff(g, [[0.43, 0.655, 1.05], [0.37, 0.67], [0.57, 0.655, 1.05], [0.63, 0.67], [0.5, 0.65, 0.75]], 0.036, S);
}

function alv(g, S) {
  // Öron
  const ear = side => {
    const x0 = side < 0 ? 0.27 : 0.73;
    g.fillStyle = '#f0b994';
    g.strokeStyle = '#b97a57';
    g.lineWidth = S * 0.006;
    g.beginPath();
    g.moveTo(x0 * S, 0.5 * S);
    g.quadraticCurveTo((x0 + side * 0.1) * S, 0.42 * S, (x0 + side * 0.2) * S, 0.3 * S);
    g.quadraticCurveTo((x0 + side * 0.11) * S, 0.52 * S, x0 * S, 0.64 * S);
    g.closePath();
    g.fill(); g.stroke();
    g.fillStyle = 'rgba(205,120,110,.45)';
    g.beginPath();
    g.moveTo((x0 + side * 0.02) * S, 0.52 * S);
    g.quadraticCurveTo((x0 + side * 0.09) * S, 0.45 * S, (x0 + side * 0.16) * S, 0.35 * S);
    g.quadraticCurveTo((x0 + side * 0.08) * S, 0.52 * S, (x0 + side * 0.02) * S, 0.6 * S);
    g.fill();
  };
  ear(-1); ear(1);
  // Mössa
  shadow(g, S);
  const grad = g.createLinearGradient(0.2 * S, 0.3 * S, 0.7 * S, 0);
  grad.addColorStop(0, '#1f8a3a'); grad.addColorStop(1, '#2fb350');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(0.23 * S, 0.29 * S);
  g.quadraticCurveTo(0.38 * S, 0.05 * S, 0.66 * S, 0.02 * S);
  g.quadraticCurveTo(0.84 * S, 0.0, 0.9 * S, 0.1 * S);
  g.quadraticCurveTo(0.74 * S, 0.07 * S, 0.7 * S, 0.14 * S);
  g.quadraticCurveTo(0.74 * S, 0.22 * S, 0.77 * S, 0.29 * S);
  g.closePath();
  g.fill();
  shadow(g, S, false);
  // Randig kant
  g.save();
  g.beginPath();
  g.roundRect(0.2 * S, 0.25 * S, 0.6 * S, 0.075 * S, 0.035 * S);
  g.clip();
  for (let i = 0; i < 14; i++) {
    g.fillStyle = i % 2 ? '#fff' : '#d62828';
    g.beginPath();
    const x = 0.17 + i * 0.05;
    g.moveTo(x * S, 0.33 * S); g.lineTo((x + 0.05) * S, 0.25 * S); g.lineTo((x + 0.1) * S, 0.25 * S); g.lineTo((x + 0.05) * S, 0.33 * S);
    g.fill();
  }
  g.restore();
  // Bjällra
  const bg = g.createRadialGradient(0.89 * S, 0.11 * S, S * 0.005, 0.9 * S, 0.12 * S, S * 0.04);
  bg.addColorStop(0, '#fff6c2'); bg.addColorStop(0.5, '#f2c230'); bg.addColorStop(1, '#a87a00');
  g.fillStyle = bg;
  g.beginPath(); g.arc(0.9 * S, 0.12 * S, 0.038 * S, 0, 7); g.fill();
  g.fillStyle = '#6b4c00';
  g.beginPath(); g.arc(0.9 * S, 0.14 * S, 0.008 * S, 0, 7); g.fill();
  // Röda kinder
  g.fillStyle = 'rgba(255,90,110,.28)';
  for (const x of [0.36, 0.64]) { g.beginPath(); g.ellipse(x * S, 0.67 * S, 0.05 * S, 0.032 * S, 0, 0, 7); g.fill(); }
}

function ren(g, S) {
  // Horn
  g.strokeStyle = '#7a4b22';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  shadow(g, S);
  const antler = side => {
    const X = x => (0.5 + side * (x - 0.5)) * S;
    g.lineWidth = S * 0.032;
    g.beginPath();
    g.moveTo(X(0.38), 0.28 * S);
    g.quadraticCurveTo(X(0.3), 0.16 * S, X(0.18), 0.03 * S);
    g.stroke();
    g.lineWidth = S * 0.024;
    for (const [sx, sy, ex, ey] of [[0.31, 0.17, 0.36, 0.06], [0.25, 0.1, 0.27, 0.0], [0.34, 0.22, 0.24, 0.17]]) {
      g.beginPath(); g.moveTo(X(sx), sy * S); g.lineTo(X(ex), ey * S); g.stroke();
    }
  };
  antler(-1); antler(1);
  shadow(g, S, false);
  // Öron
  for (const side of [-1, 1]) {
    g.save();
    g.translate((0.5 + side * 0.25) * S, 0.33 * S);
    g.rotate(side * -0.6);
    g.fillStyle = '#8a5a2b';
    g.beginPath(); g.ellipse(side * 0.05 * S, 0, 0.07 * S, 0.03 * S, 0, 0, 7); g.fill();
    g.fillStyle = '#d9a07a';
    g.beginPath(); g.ellipse(side * 0.055 * S, 0, 0.045 * S, 0.016 * S, 0, 0, 7); g.fill();
    g.restore();
  }
  // Röd nos
  const n = g.createRadialGradient(0.48 * S, 0.585 * S, S * 0.005, 0.5 * S, 0.6 * S, S * 0.07);
  n.addColorStop(0, '#ff8a80'); n.addColorStop(0.35, '#e0241b'); n.addColorStop(1, '#8c0d07');
  shadow(g, S);
  g.fillStyle = n;
  g.beginPath(); g.arc(0.5 * S, 0.6 * S, 0.062 * S, 0, 7); g.fill();
  shadow(g, S, false);
  g.fillStyle = 'rgba(255,255,255,.75)';
  g.beginPath(); g.ellipse(0.48 * S, 0.578 * S, 0.016 * S, 0.01 * S, -0.5, 0, 7); g.fill();
}

function gran(g, S) {
  shadow(g, S);
  const tiers = [[0.29, 0.34], [0.2, 0.27], [0.12, 0.2]]; // [y-bas, halv bredd]
  tiers.forEach(([y, w], i) => {
    const top = y - 0.13;
    const gr = g.createLinearGradient(0, top * S, 0, y * S);
    gr.addColorStop(0, i === 2 ? '#2fae4e' : '#258f41'); gr.addColorStop(1, '#16692c');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo((0.5 - w) * S, y * S);
    g.quadraticCurveTo(0.5 * S, (y + 0.03) * S, (0.5 + w) * S, y * S);
    g.lineTo(0.5 * S, top * S);
    g.closePath();
    g.fill();
  });
  shadow(g, S, false);
  // Girlang
  g.strokeStyle = '#f5d14a';
  g.lineWidth = S * 0.008;
  for (const [y, w] of [[0.26, 0.25], [0.18, 0.17]]) {
    g.beginPath(); g.moveTo((0.5 - w) * S, (y - 0.03) * S); g.quadraticCurveTo(0.5 * S, (y + 0.02) * S, (0.5 + w) * S, (y - 0.04) * S); g.stroke();
  }
  // Kulor
  const balls = [[0.3, 0.27, '#e63946'], [0.42, 0.28, '#4ea8de'], [0.58, 0.28, '#f6c445'], [0.7, 0.26, '#e63946'],
    [0.38, 0.19, '#f6c445'], [0.5, 0.2, '#e63946'], [0.62, 0.19, '#4ea8de'], [0.45, 0.12, '#4ea8de'], [0.56, 0.12, '#f6c445']];
  for (const [x, y, c] of balls) {
    const bg = g.createRadialGradient((x - 0.006) * S, (y - 0.006) * S, 0, x * S, y * S, 0.02 * S);
    bg.addColorStop(0, '#fff'); bg.addColorStop(0.35, c); bg.addColorStop(1, c);
    g.fillStyle = bg;
    g.beginPath(); g.arc(x * S, y * S, 0.018 * S, 0, 7); g.fill();
  }
  // Stjärna
  shadow(g, S);
  g.fillStyle = '#ffd400';
  star(g, 0.5 * S, -0.01 * S + 0.04 * S, 0.055 * S);
  g.fill();
  shadow(g, S, false);
  g.strokeStyle = '#c99400';
  g.lineWidth = S * 0.004;
  g.stroke();
}

function lucia(g, S) {
  const xs = [0.29, 0.395, 0.5, 0.605, 0.71];
  const hs = [0.1, 0.13, 0.15, 0.13, 0.1];
  // Ljus
  xs.forEach((x, i) => {
    const top = 0.27 - hs[i];
    shadow(g, S);
    const cg = g.createLinearGradient((x - 0.02) * S, 0, (x + 0.02) * S, 0);
    cg.addColorStop(0, '#e9e6dc'); cg.addColorStop(0.5, '#fffef8'); cg.addColorStop(1, '#d8d4c8');
    g.fillStyle = cg;
    g.fillRect((x - 0.018) * S, top * S, 0.036 * S, hs[i] * S);
    shadow(g, S, false);
    // Låga med sken
    const fy = top - 0.035;
    const glow = g.createRadialGradient(x * S, fy * S, 0, x * S, fy * S, 0.07 * S);
    glow.addColorStop(0, 'rgba(255,220,120,.55)'); glow.addColorStop(1, 'rgba(255,200,80,0)');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x * S, fy * S, 0.07 * S, 0, 7); g.fill();
    const fg = g.createRadialGradient(x * S, (fy + 0.01) * S, 0, x * S, fy * S, 0.03 * S);
    fg.addColorStop(0, '#fff7c4'); fg.addColorStop(0.5, '#ffc93c'); fg.addColorStop(1, '#ff7b00');
    g.fillStyle = fg;
    g.beginPath();
    g.moveTo(x * S, (fy - 0.035) * S);
    g.quadraticCurveTo((x + 0.022) * S, (fy + 0.005) * S, x * S, (fy + 0.025) * S);
    g.quadraticCurveTo((x - 0.022) * S, (fy + 0.005) * S, x * S, (fy - 0.035) * S);
    g.fill();
  });
  // Lingonriskrans
  shadow(g, S);
  g.fillStyle = '#1d6b34';
  g.beginPath(); g.roundRect(0.2 * S, 0.255 * S, 0.6 * S, 0.06 * S, 0.03 * S); g.fill();
  shadow(g, S, false);
  for (let i = 0; i < 26; i++) {
    const x = 0.21 + i * 0.023, y = 0.285 + (i % 2 ? -0.014 : 0.014);
    g.fillStyle = i % 3 ? '#2e8b47' : '#3fa35a';
    g.beginPath(); g.ellipse(x * S, y * S, 0.022 * S, 0.011 * S, (i % 2 ? -0.6 : 0.6), 0, 7); g.fill();
  }
  for (let i = 0; i < 9; i++) {
    g.fillStyle = '#d7263d';
    g.beginPath(); g.arc((0.24 + i * 0.065) * S, (0.29 + (i % 2 ? 0.012 : -0.01)) * S, 0.011 * S, 0, 7); g.fill();
  }
}
