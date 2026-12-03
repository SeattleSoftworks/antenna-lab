// Canvas 2D charts: polar pattern cuts, line charts, current distribution.

const FONT = '11px ui-monospace, Consolas, monospace';
const COL = { grid: '#1e2a37', axis: '#3a4b60', txt: '#8b9bb0', txt2: '#61718a' };

function fit(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300, h = canvas.clientHeight || 200;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

/** Polar plot of radiation cuts. cuts = [{label, color, db:Float64Array over 0..2pi}] */
export function polarPlot(canvas, cuts, { floor = -30, title = '' } = {}) {
  const { ctx, w, h } = fit(canvas);
  const cx = w / 2, cy = h / 2 + 6, R = Math.min(w, h) / 2 - 26;
  if (R <= 10) return;

  ctx.font = FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // rings
  for (let db = 0; db >= floor; db -= 10) {
    const rr = R * (1 - db / floor);
    ctx.beginPath();
    ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = db === 0 ? COL.axis : COL.grid;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = COL.txt2;
    ctx.fillText(`${db}`, cx + 2, cy - rr + 7);
  }

  // spokes
  for (let a = 0; a < 360; a += 30) {
    const t = (a - 90) * Math.PI / 180;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R);
    ctx.strokeStyle = COL.grid;
    ctx.stroke();
  }
  ctx.fillStyle = COL.txt2;
  ctx.fillText('0°', cx, cy - R - 12);
  ctx.fillText('90°', cx + R + 12, cy);
  ctx.fillText('180°', cx, cy + R + 12);
  ctx.fillText('270°', cx - R - 12, cy);

  // curves
  for (const c of cuts) {
    const n = c.db.length;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const idx = i % n;
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const db = Math.max(floor, c.db[idx]);
      const rr = R * (1 - db / floor);
      const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = c.color + '22';
    ctx.fill();
  }

  // legend
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let ly = 12;
  for (const c of cuts) {
    ctx.fillStyle = c.color;
    ctx.fillRect(8, ly - 7, 8, 8);
    ctx.fillStyle = COL.txt;
    ctx.fillText(c.label, 22, ly);
    ly += 14;
  }
  if (title) {
    ctx.fillStyle = COL.txt2;
    ctx.textAlign = 'right';
    ctx.fillText(title, w - 8, 12);
  }
}

/** Line chart with auto or fixed y range. */
export function linePlot(canvas, { series, yMin, yMax, xMin, xMax, xLabel = '', yLabel = '', hlines = [], yTicks = 4 }) {
  const { ctx, w, h } = fit(canvas);
  const L = 44, Rm = 12, T = 20, B = 40;
  const pw = w - L - Rm, ph = h - T - B;
  if (pw < 20 || ph < 20) return;

  let x0 = xMin, x1 = xMax, y0 = yMin, y1 = yMax;
  if (x0 === undefined) {
    x0 = Infinity; x1 = -Infinity;
    for (const s of series) for (const v of s.x) { if (v < x0) x0 = v; if (v > x1) x1 = v; }
  }
  if (y0 === undefined) {
    y0 = Infinity; y1 = -Infinity;
    for (const s of series) for (const v of s.y) { if (isFinite(v)) { if (v < y0) y0 = v; if (v > y1) y1 = v; } }
    for (const l of hlines) { if (l.y < y0) y0 = l.y; if (l.y > y1) y1 = l.y; }
    if (!isFinite(y0)) { y0 = 0; y1 = 1; }
    const pad = (y1 - y0) * 0.08 || 1;
    y0 -= pad; y1 += pad;
  }
  if (x1 === x0) x1 = x0 + 1;
  if (y1 === y0) y1 = y0 + 1;

  const X = (v) => L + (v - x0) / (x1 - x0) * pw;
  const Y = (v) => T + ph - (v - y0) / (y1 - y0) * ph;

  ctx.font = FONT;

  // y grid + labels, snapped to round numbers so the axis reads like an instrument
  const ticks = niceRange(y0, y1, yTicks);
  y0 = ticks.lo; y1 = ticks.hi;
  const nTick = Math.round((ticks.hi - ticks.lo) / ticks.step);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= nTick; i++) {
    const v = ticks.lo + i * ticks.step, y = Y(v);
    ctx.beginPath();
    ctx.moveTo(L, y); ctx.lineTo(L + pw, y);
    ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = COL.txt2;
    ctx.fillText(fmt(v), L - 6, y);
  }

  // x ticks
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const xt = Math.min(6, Math.max(2, Math.floor(pw / 70)));
  for (let i = 0; i <= xt; i++) {
    const v = x0 + (x1 - x0) * i / xt;
    ctx.fillStyle = COL.txt2;
    ctx.fillText(fmt(v), X(v), T + ph + 6);
  }

  // reference lines
  for (const l of hlines) {
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.moveTo(L, Y(l.y)); ctx.lineTo(L + pw, Y(l.y));
    ctx.strokeStyle = l.color || COL.axis;
    ctx.stroke();
    ctx.setLineDash([]);
    if (l.label) {
      ctx.fillStyle = l.color || COL.txt2;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(l.label, L + 4, Y(l.y) - 2);
    }
  }

  // series
  for (const s of series) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < s.x.length; i++) {
      const v = s.y[i];
      if (!isFinite(v)) { started = false; continue; }
      const x = X(s.x[i]), y = Y(Math.min(y1, Math.max(y0, v)));
      started ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      started = true;
    }
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width || 1.8;
    ctx.stroke();
    if (s.dots) {
      ctx.fillStyle = s.color;
      for (let i = 0; i < s.x.length; i++) {
        if (!isFinite(s.y[i])) continue;
        ctx.beginPath();
        ctx.arc(X(s.x[i]), Y(Math.min(y1, Math.max(y0, s.y[i]))), 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // axis labels: the x title sits under the tick row, never on top of it
  ctx.fillStyle = COL.txt;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  if (xLabel) ctx.fillText(xLabel, w - Rm, h - 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  if (yLabel) ctx.fillText(yLabel, 2, 0);
}

/** Round tick step (1, 2, 2.5, 5 × 10^n) covering [a, b] in about n steps. */
export function niceRange(a, b, n) {
  if (!(b > a)) b = a + 1;
  const raw = (b - a) / Math.max(1, n);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const mult = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = mult * mag;
  return {
    lo: Math.floor(a / step + 1e-9) * step,
    hi: Math.ceil(b / step - 1e-9) * step,
    step,
  };
}

function fmt(v) {
  const a = Math.abs(v);
  if (a === 0) return '0';
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1).replace(/\.0$/, '');
  if (a >= 1) return v.toFixed(2).replace(/\.?0+$/, '');
  return v.toFixed(2);
}
