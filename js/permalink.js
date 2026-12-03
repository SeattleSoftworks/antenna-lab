// Design state <-> a short URL-safe string, so a link carries the whole antenna.
// Pure functions, no DOM: tested in test/permalink.test.mjs.

const r4 = (v) => Number(Number(v).toFixed(4));
const num = (v, min, max, def) => {
  const n = Number(v);
  return isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

function b64url(s) {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(s) {
  const p = String(s).replace(/-/g, '+').replace(/_/g, '/');
  return atob(p + '='.repeat((4 - (p.length % 4)) % 4));
}

/** Flat, URL-safe encoding of everything a design needs. */
export function encodeState(s) {
  const payload = {
    v: 1,
    w: s.wires.map((w) => [
      ...w.a.map(r4), ...w.b.map(r4), r4(w.r * 1000), Math.round(w.segs),
    ]),
    fw: s.feedWire,
    fs: s.feedSeg,
    g: s.ground,
    er: r4(s.epsR),
    sg: r4(s.sigma),
    f: r4(s.freq),
    z: r4(s.z0),
    vt: r4(s.volts),
    sf: r4(s.sweepFrom),
    st: r4(s.sweepTo),
    sn: Math.round(s.sweepSteps),
    p: s.preset,
    pd: Math.round(s.parasitics ?? 3),
  };
  return b64url(JSON.stringify(payload));
}

/** Returns a plain object shaped like the UI state, or null if the code is unusable. */
export function decodeState(code) {
  if (typeof code !== 'string' || !code) return null;
  let p;
  try { p = JSON.parse(unb64url(code)); } catch { return null; }
  if (!p || p.v !== 1 || !Array.isArray(p.w) || p.w.length === 0 || p.w.length > 200) return null;

  const wires = [];
  for (const row of p.w) {
    if (!Array.isArray(row) || row.length !== 8) return null;
    const n = row.map(Number);
    if (n.some((x) => !isFinite(x))) return null;
    const w = {
      a: [n[0], n[1], n[2]],
      b: [n[3], n[4], n[5]],
      r: Math.max(1e-5, n[6] / 1000),
      segs: Math.round(Math.min(301, Math.max(1, n[7]))),
    };
    if (Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1], w.b[2] - w.a[2]) < 1e-6) return null;
    wires.push(w);
  }

  return {
    wires,
    feedWire: Math.round(num(p.fw, 0, wires.length - 1, 0)),
    feedSeg: Math.round(num(p.fs, 1, wires[0].segs, 1)),
    ground: ['none', 'pec', 'real'].includes(p.g) ? p.g : 'none',
    epsR: num(p.er, 1, 1000, 13),
    sigma: num(p.sg, 0, 1e6, 5),
    freq: num(p.f, 0.1, 1e5, 145),
    z0: num(p.z, 1, 1000, 50),
    volts: num(p.vt, 0.01, 1e6, 1),
    sweepFrom: num(p.sf, 0.1, 1e5, 130),
    sweepTo: num(p.st, 0.2, 1e5, 160),
    sweepSteps: Math.round(num(p.sn, 3, 61, 21)),
    preset: typeof p.p === 'string' ? p.p : 'custom',
    parasitics: Math.round(num(p.pd, 0, 8, 3)),
  };
}
