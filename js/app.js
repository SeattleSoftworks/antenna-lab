import { solve, sweep, swr } from './solver.js';
import { buildModel, groundAdjust } from './model.js';
import { PRESETS, lambda, GROUND_PROFILES } from './presets.js';
import { polarPlot, linePlot } from './plots.js';
import { createViewer } from './viewer.js';
import { encodeState, decodeState } from './permalink.js';

const $ = (id) => document.getElementById(id);

const state = {
  wires: [],
  feedWire: 0,
  feedSeg: 1,
  ground: 'none',
  epsR: 13,
  sigma: 5,
  preset: 'dipole',
  parasitics: 3,
  last: null,
  model: null,
  timer: 0,
  sweepTimer: 0,
};

const COLS = [
  ['x1', 'a', 0], ['y1', 'a', 1], ['z1', 'a', 2],
  ['x2', 'b', 0], ['y2', 'b', 1], ['z2', 'b', 2],
];

/* ---------------- wire table ---------------- */

function fmtInput(v) {
  // millimetre precision is plenty at RF, and 4 decimals clips the column
  return Number(v.toFixed(3)).toString();
}

function renderTable() {
  const body = $('wireBody');
  body.innerHTML = '';
  state.wires.forEach((w, i) => {
    const tr = document.createElement('tr');
    tr.dataset.wire = i;
    let html = `<td class="idx">${i + 1}</td>`;
    for (const [key, end, axis] of COLS) {
      html += `<td><input type="number" step="0.001" data-k="${key}" value="${fmtInput(w[end][axis])}"></td>`;
    }
    html += `<td><input type="number" step="0.01" min="0.01" data-k="r" value="${fmtInput(w.r * 1000)}"></td>`;
    html += `<td><input type="number" step="1" min="1" max="301" data-k="segs" value="${w.segs}"></td>`;
    html += `<td class="del"><button title="delete wire">×</button></td>`;
    tr.innerHTML = html;
    body.appendChild(tr);
  });
  renderFeedWireOptions();
}

function renderFeedWireOptions() {
  const sel = $('feedWire');
  sel.innerHTML = state.wires
    .map((w, i) => `<option value="${i}">Wire ${i + 1}</option>`)
    .join('');
  state.feedWire = Math.min(state.feedWire, state.wires.length - 1);
  sel.value = String(state.feedWire);
  $('feedSeg').max = String(state.wires[state.feedWire]?.segs ?? 1);
  $('feedSeg').value = String(Math.min(state.feedSeg, state.wires[state.feedWire]?.segs ?? 1));
}

$('wireBody').addEventListener('input', (e) => {
  const input = e.target.closest('input');
  if (!input) return;
  const tr = input.closest('tr');
  const w = state.wires[Number(tr.dataset.wire)];
  const v = parseFloat(input.value);
  if (!w || !isFinite(v)) return;
  const k = input.dataset.k;
  if (k === 'r') w.r = Math.max(1e-5, v / 1000);
  else if (k === 'segs') {
    w.segs = Math.max(1, Math.min(301, Math.round(v)));
    $('feedSeg').max = String(state.wires[state.feedWire]?.segs ?? 1);
  } else {
    const col = COLS.find((c) => c[0] === k);
    w[col[1]][col[2]] = v;
  }
  markCustom();
  schedule();
});

$('wireBody').addEventListener('click', (e) => {
  if (!e.target.closest('td.del button')) return;
  if (state.wires.length <= 1) return;
  const i = Number(e.target.closest('tr').dataset.wire);
  state.wires.splice(i, 1);
  if (state.feedWire >= state.wires.length) state.feedWire = state.wires.length - 1;
  markCustom();
  renderTable();
  schedule();
});

$('addWire').addEventListener('click', () => {
  const L = lambda(freqHz());
  state.wires.push({ a: [0, 0, 0], b: [0, 0, L / 2], r: Math.max(0.0005, L / 1000), segs: 20 });
  state.feedWire = state.wires.length - 1;
  state.feedSeg = 11;
  markCustom();
  renderTable();
  schedule();
});

/* ---------------- presets ---------------- */

function applyPreset(name) {
  if (name !== 'custom') {
    const p = PRESETS[name]?.(freqHz(), state);
    if (!p) return;
    state.wires = p.wires;
    state.feedWire = p.feedWire;
    state.feedSeg = p.feedSeg;
    state.ground = p.ground;
    state.preset = name;
    $('ground').value = state.ground;
    syncGroundRow();
    syncPara();
    renderTable();
    setStatus(p.note || 'ready');
  } else {
    markCustom();
  }
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.preset === state.preset));
  schedule();
}

// the Yagi chip covers 2 to 10 elements; the stepper only shows for it
function syncPara() {
  $('paraCtl').hidden = state.preset !== 'yagi';
  $('paraCount').textContent = String(state.parasitics);
}

function nudgePara(d) {
  const next = Math.max(0, Math.min(8, state.parasitics + d));
  if (next === state.parasitics) return;
  state.parasitics = next;
  applyPreset('yagi');
}

$('paraMinus').addEventListener('click', () => nudgePara(-1));
$('paraPlus').addEventListener('click', () => nudgePara(1));

function markCustom() {
  state.preset = 'custom';
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.preset === 'custom'));
  syncPara();
}

document.querySelectorAll('.chip').forEach((c) =>
  c.addEventListener('click', () => applyPreset(c.dataset.preset)));

/* ---------------- inputs ---------------- */

const freqHz = () => Math.max(1, parseFloat($('freq').value) || 145) * 1e6;
const z0 = () => Math.max(1, parseFloat($('z0').value) || 50);

for (const id of ['freq', 'z0', 'sweepFrom', 'sweepTo', 'sweepSteps', 'volts']) {
  $(id).addEventListener('input', () => schedule());
}

$('feedWire').addEventListener('change', () => {
  state.feedWire = Number($('feedWire').value);
  state.feedSeg = Math.min(state.feedSeg, state.wires[state.feedWire].segs);
  $('feedSeg').max = String(state.wires[state.feedWire].segs);
  $('feedSeg').value = String(state.feedSeg);
  schedule();
});

$('feedSeg').addEventListener('input', () => {
  const max = state.wires[state.feedWire]?.segs ?? 1;
  state.feedSeg = Math.max(1, Math.min(max, Math.round(parseFloat($('feedSeg').value) || 1)));
  schedule();
});

$('ground').addEventListener('change', () => {
  state.ground = $('ground').value;
  syncGroundRow();
  markCustom();
  schedule();
});

$('groundType').addEventListener('change', () => {
  const key = $('groundType').value;
  const p = GROUND_PROFILES[key];
  if (!p) return;
  state.epsR = p.epsR;
  state.sigma = p.sigma;
  if (state.ground !== 'real') $('ground').value = 'real';
  syncGroundRow();
  markCustom();
  schedule();
});

function syncGroundRow() {
  const real = state.ground === 'real';
  $('groundRow').hidden = !real;
  $('groundHint').hidden = !real;
}

for (const id of ['epsR', 'sigma']) {
  $(id).addEventListener('input', () => {
    state.epsR = Math.max(1, parseFloat($('epsR').value) || 1);
    state.sigma = Math.max(0, parseFloat($('sigma').value) || 0);
    if (state.ground === 'real') $('groundType').value = '';
    schedule();
  });
}

$('scaleMode').addEventListener('change', () => { if (state.last) draw3d(state.last); });

/* ---------------- compute ---------------- */

function schedule() {
  clearTimeout(state.timer);
  state.timer = setTimeout(compute, 160);
}

function setStatus(msg, cls = '') {
  const el = $('status');
  el.textContent = msg;
  el.className = 'status ' + cls;
}

function compute() {
  if (!state.wires.length) return;
  const f = freqHz();
  setStatus('solving…', 'busy');
  const t0 = performance.now();
  let model;
  try {
    model = buildModel({ ...state, sigma: state.sigma / 1000 });
    const res = solve(model.wires, f, { feedNodes: model.feedNodes, halfspace: model.halfspace, ground: model.groundInfo });
    // a lossy ground is compared against a perfect one of the same shape to get efficiency
    const pecRef = model.groundInfo
      ? solve(model.wires, f, { feedNodes: model.feedNodes, halfspace: true, ground: null })
      : null;
    groundAdjust(res, model.feedOnPlane, model.groundInfo, pecRef);
    res.volts = Math.max(0.01, parseFloat($('volts').value) || 1);
    state.model = model;
    state.last = res;
    renderReadouts(res, f);
    draw3d(res);
    drawPolar(res);
    drawCurrents(res);
    const dt = performance.now() - t0;
    setStatus(`${res.geom.n} segments · ${dt < 1 ? '<1' : dt.toFixed(0)} ms · λ = ${lambda(f).toFixed(3)} m`);
    syncUrl();
  } catch (err) {
    console.error(err);
    setStatus(err.message || 'solve failed', 'err');
    return;
  }

  // the frequency sweep costs several times the single solve: let the browser paint
  // the results above before starting it
  clearTimeout(state.sweepTimer);
  state.sweepTimer = setTimeout(() => {
    try { drawSweep(model); } catch (err) { console.error(err); }
  }, 40);
}

function renderReadouts(res, f) {
  const { zin, gain, directivity, efficiency } = res;
  $('roZ').textContent = `${zin.re.toFixed(1)} ${zin.im >= 0 ? '+' : '−'} j${Math.abs(zin.im).toFixed(1)} Ω`;
  $('roZsub').textContent = `at ${(f / 1e6).toFixed(2)} MHz`;

  const s = swr(zin, z0());
  const swrEl = $('roSwr');
  swrEl.textContent = isFinite(s) ? s.toFixed(2) : '∞';
  swrEl.parentElement.className = 'card ' + (s <= 1.5 ? 'good' : s <= 2.5 ? 'warn' : 'bad');
  $('roSwrSub').textContent = `into ${z0()} Ω`;

  $('roGain').textContent = `${(10 * Math.log10(Math.max(1e-9, gain))).toFixed(2)} dBi`;
  $('roGainSub').textContent = `peak ${peakDirection(res.pattern)}`;

  $('roDir').textContent = `${(10 * Math.log10(Math.max(1e-9, directivity))).toFixed(2)} dBi`;
  $('roDirSub').textContent = res.pattern.halfspace ? 'over ground, half space' : 'free space';

  $('roEff').textContent = `${(100 * Math.min(1, efficiency)).toFixed(1)} %`;
  $('roEffSub').textContent = 'radiated / input';

  $('roSeg').textContent = String(res.geom.n);
  $('roSegSub').textContent = `${state.wires.length} wire${state.wires.length > 1 ? 's' : ''}${res.pattern.halfspace ? ' + image' : ''}`;
}

function peakDirection(pat) {
  const { nt, np, u, umax } = pat;
  let best = 0;
  for (let i = 0; i < u.length; i++) if (u[i] === umax) { best = i; break; }
  const it = Math.floor(best / np), ip = best % np;
  const th = 180 * it / (nt - 1), ph = 360 * ip / np;
  if (th < 5) return 'zenith';
  if (th > 175) return 'nadir';
  if (Math.abs(th - 90) < 5) return `horizon ${ph.toFixed(0)}°`;
  return `θ ${th.toFixed(0)}° φ ${ph.toFixed(0)}°`;
}

/* ---------------- plots ---------------- */

function draw3d(res) {
  if (!viewer) return;
  viewer.setPattern(res.pattern, { linear: $('scaleMode').value === 'lin' });
}

function cutsFromPattern(pat) {
  const { nt, np, u, umax } = pat;
  const n = 2 * (nt - 1);
  const e = new Float64Array(n), h = new Float64Array(n);
  const db = (v) => {
    const lin = umax > 0 ? Math.sqrt(v / umax) : 0;
    return lin > 1e-9 ? Math.max(-60, 20 * Math.log10(lin)) : -60;
  };
  const itMid = (nt - 1) / 2;
  for (let j = 0; j < n; j++) {
    const a = 2 * Math.PI * j / n;
    let it, ip;
    if (a <= Math.PI) { it = a / Math.PI * (nt - 1); ip = 0; }
    else { it = (2 * Math.PI - a) / Math.PI * (nt - 1); ip = np / 2; }
    e[j] = db(u[Math.round(it) * np + (ip % np)]);
    h[j] = db(u[itMid * np + Math.round(a / (2 * Math.PI) * np) % np]);
  }
  return [
    { label: 'E-plane', color: '#4ea8de', db: e },
    { label: 'H-plane', color: '#7bd389', db: h },
  ];
}

function drawPolar(res) {
  polarPlot($('polar'), cutsFromPattern(res.pattern), { floor: -30 });
  $('cutLegend').textContent = 'normalised, 0 dB peak';
}

function drawCurrents(res) {
  const { geom, currents } = res;
  const volts = res.volts || 1;
  const series = [];
  const palette = ['#4ea8de', '#7bd389', '#f0a35e', '#c792ea', '#e5645e', '#63d3d3', '#d3c663'];
  let start = 0, wi = -1;
  for (let s = 0; s < geom.n; s++) {
    if (geom.wireOf[s] !== wi) {
      wi = geom.wireOf[s];
      series.push({ x: [], y: [], color: palette[series.length % palette.length], dots: true, width: 1.6 });
      start = s;
    }
    const cur = series[series.length - 1];
    cur.x.push(s - start);
    cur.y.push(1000 * volts * Math.hypot(currents.re[s] || 0, currents.im[s] || 0));
  }
  linePlot($('currents'), { series, xLabel: 'segment along wire', yLabel: '|I| mA', yTicks: 4 });
}

function drawSweep(model) {
  const f0 = parseFloat($('sweepFrom').value), f1 = parseFloat($('sweepTo').value);
  const steps = Math.max(3, Math.min(61, Math.round(parseFloat($('sweepSteps').value) || 21)));
  if (!(f0 > 0 && f1 > f0)) return;
  const freqs = [];
  for (let i = 0; i < steps; i++) freqs.push((f0 + (f1 - f0) * i / (steps - 1)) * 1e6);

  const pts = sweep(model.wires, freqs, { feedNodes: model.feedNodes, ground: model.groundInfo });
  const xs = [], ys = [];
  for (const p of pts) {
    let re = p.re, im = p.im;
    if (model.feedOnPlane) { re /= 2; im /= 2; }
    const s = swr({ re, im }, z0());
    xs.push(p.freq / 1e6);
    ys.push(isFinite(s) ? Math.min(20, s) : 20);
  }
  const design = freqHz() / 1e6;
  let best = 0;
  for (let i = 0; i < xs.length; i++) if (Math.abs(xs[i] - design) < Math.abs(xs[best] - design)) best = i;

  let bwLo = null, bwHi = null;
  for (let i = 0; i < xs.length; i++) {
    if (ys[i] <= 2) { if (bwLo === null) bwLo = xs[i]; bwHi = xs[i]; }
  }
  $('swrHint').textContent = bwLo !== null
    ? `SWR ≤ 2 over ${(bwHi - bwLo).toFixed(2)} MHz`
    : 'SWR > 2 across the sweep';

  linePlot($('swr'), {
    series: [{ x: xs, y: ys, color: '#4ea8de', dots: true }],
    xLabel: 'MHz', yLabel: 'SWR',
    yMin: 1, yMax: Math.max(4, Math.min(20, Math.max(...ys) * 1.05)),
    hlines: [{ y: 2, color: '#3a4b60', label: 'SWR 2' }, { y: ys[best], color: '#7bd38955' }],
  });
}

/* ---------------- share / export ---------------- */

// everything a link has to carry; the DOM owns the numbers, state owns the geometry
function currentState() {
  return {
    wires: state.wires,
    feedWire: state.feedWire,
    feedSeg: state.feedSeg,
    ground: state.ground,
    epsR: state.epsR,
    sigma: state.sigma,
    freq: parseFloat($('freq').value) || 145,
    z0: parseFloat($('z0').value) || 50,
    volts: parseFloat($('volts').value) || 1,
    sweepFrom: parseFloat($('sweepFrom').value) || 130,
    sweepTo: parseFloat($('sweepTo').value) || 160,
    sweepSteps: parseFloat($('sweepSteps').value) || 21,
    preset: state.preset,
    parasitics: state.parasitics,
  };
}

function permalink() {
  return `${location.origin}${location.pathname}#${encodeState(currentState())}`;
}

function syncUrl() {
  const next = `#${encodeState(currentState())}`;
  if (location.hash !== next) history.replaceState(null, '', next);
}

function applyState(s) {
  state.wires = s.wires;
  state.feedWire = s.feedWire;
  state.feedSeg = s.feedSeg;
  state.ground = s.ground;
  state.epsR = s.epsR;
  state.sigma = s.sigma;
  state.preset = s.preset;
  state.parasitics = s.parasitics;
  $('freq').value = String(s.freq);
  $('z0').value = String(s.z0);
  $('volts').value = String(s.volts);
  $('sweepFrom').value = String(s.sweepFrom);
  $('sweepTo').value = String(s.sweepTo);
  $('sweepSteps').value = String(s.sweepSteps);
  $('epsR').value = String(s.epsR);
  $('sigma').value = String(s.sigma);
  $('ground').value = s.ground;
  syncGroundRow();
  syncPara();
  renderTable();
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.preset === state.preset));
  schedule();
}

$('share').addEventListener('click', async () => {
  const url = permalink();
  history.replaceState(null, '', url.slice(url.indexOf('#')));
  try {
    await navigator.clipboard.writeText(url);
    setStatus('design link copied to the clipboard');
  } catch {
    // clipboard needs a secure context (https or localhost) and permission
    setStatus('copy failed — the address bar already has the link', 'err');
  }
});

$('png').addEventListener('click', () => {
  const src = $('view3d');
  if (!viewer || !src.width) {
    setStatus('3D view unavailable — nothing to export', 'err');
    return;
  }
  viewer.draw();
  // WebGL clears its buffer after compositing, so copy into a 2D canvas and paint the panel back in
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const g = out.getContext('2d');
  g.fillStyle = '#0a0e13';
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(src, 0, 0);
  const a = document.createElement('a');
  a.download = `antenna-lab-${($('freq').value || 'pattern').trim()}MHz.png`;
  a.href = out.toDataURL('image/png');
  a.click();
  setStatus('pattern saved as PNG');
});

/* ---------------- boot ---------------- */

const viewer = createViewer($('view3d'));
if (!viewer) {
  $('view3d').hidden = true;
  $('view3dFallback').hidden = false;
}

syncGroundRow();
const linked = decodeState((location.hash || '').replace(/^#/, ''));
if (linked) applyState(linked);
else applyPreset('dipole');

window.addEventListener('resize', () => {
  if (state.last) {
    draw3d(state.last);
    drawPolar(state.last);
    drawCurrents(state.last);
    if (state.model) drawSweep(state.model);
  }
});
