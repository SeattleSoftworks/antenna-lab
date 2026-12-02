// Physics self-check against textbook thin-wire antenna values.
// Run: node test/solver.test.mjs
import { solve, swr } from '../js/solver.js';

const C0 = 299792458;
let failures = 0;

function check(name, value, lo, hi, unit = '') {
  const ok = value >= lo && value <= hi;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${value.toFixed(2)}${unit}  (expect ${lo}..${hi})`);
}

const f = 300e6;                 // lambda = 1 m
const lambda = C0 / f;
const rad = lambda / 1000;       // thin wire

/** Dipole of length L, fed at its centre node (use an even segment count so a node
 *  sits exactly at the centre). */
function dipole(L, segs, r = rad) {
  const wires = [{ a: [0, 0, -L / 2], b: [0, 0, L / 2], r, segs }];
  return solve(wires, f, { feedNodes: [segs >> 1] });
}

// 1. Resonant thin dipole: textbook ~73 ohm where the reactance crosses zero,
//    at slightly less than a half wavelength (0.47-0.48 lambda).
{
  const L = 0.4759 * lambda;
  const res = dipole(L, 41);
  check('resonant dipole Re(Zin)', res.zin.re, 68, 78, ' ohm');
  check('resonant dipole Im(Zin)', res.zin.im, -6, 6, ' ohm');
  check('resonant dipole gain', 10 * Math.log10(res.gain), 1.9, 2.4, ' dBi');
  check('resonant dipole efficiency', res.efficiency, 0.97, 1.001);
  console.log(`      SWR(50) = ${swr(res.zin, 50).toFixed(2)}`);
}

// 2. Half-wave dipole: gain 2.15 dBi, reactance positive (inductive) past resonance
{
  const res = dipole(0.5 * lambda, 41);
  check('half-wave dipole gain', 10 * Math.log10(res.gain), 1.9, 2.4, ' dBi');
  check('half-wave dipole Im(Zin) > 0', res.zin.im, 10, 70, ' ohm');
  check('half-wave dipole directivity', 10 * Math.log10(res.directivity), 1.9, 2.4, ' dBi');
}

// 3. Quarter-wave monopole over perfect ground = half a dipole (image method)
{
  const res = dipole(0.5 * lambda, 41);
  check('monopole Re(Zin) (half of dipole)', res.zin.re / 2, 30, 45, ' ohm');
  check('monopole gain (+3 dB)', 10 * Math.log10(res.gain * 2), 4.9, 5.5, ' dBi');
}

// 4. Short dipole: small resistance, strongly capacitive
{
  const res = dipole(0.1 * lambda, 21);
  check('short dipole Re(Zin)', res.zin.re, 0.5, 4, ' ohm');
  check('short dipole Im(Zin)', res.zin.im, -1600, -900, ' ohm');
}

// 5. Full-wave dipole: high input resistance
{
  const res = dipole(1.0 * lambda, 61);
  check('full-wave dipole Re(Zin)', res.zin.re, 800, 5000, ' ohm');
}

// 6. Pattern shape: symmetric about the wire axis, null along it, omnidirectional
//    in azimuth (phi) for a z-directed dipole.
{
  const res = dipole(0.5 * lambda, 30);
  const { nt, np, u, umax } = res.pattern;
  const a = u[8 * np + 0], b = u[(nt - 1 - 8) * np + 0];
  check('pattern symmetry (ratio)', Math.min(a, b) / Math.max(a, b), 0.99, 1);
  check('pattern null on axis', u[0] / umax, 0, 1e-3);
  const it = Math.round((nt - 1) / 2);
  let lo = Infinity, hi = 0;
  for (let ip = 0; ip < np; ip++) { lo = Math.min(lo, u[it * np + ip]); hi = Math.max(hi, u[it * np + ip]); }
  check('H-plane omnidirectional (min/max)', lo / hi, 0.99, 1);
}

// 7. Convergence: doubling segments must not move Zin much
{
  const a = dipole(0.4759 * lambda, 41).zin;
  const b = dipole(0.4759 * lambda, 81).zin;
  check('convergence |dRe| (41 vs 81 segs)', Math.abs(a.re - b.re), 0, 2, ' ohm');
  check('convergence |dIm| (41 vs 81 segs)', Math.abs(a.im - b.im), 0, 2, ' ohm');
}

// 8. Current distribution: peak at the feed, tapering to the wire ends
{
  const segs = 40;
  const res = dipole(0.5 * lambda, segs);
  const abs = Array.from(res.currents.nodeR, Math.abs); // indexed by interior node - 1
  const peak = Math.max(...abs);
  check('current peaks at the feed node', abs[segs / 2 - 1] / peak, 0.999, 1.0001);
  check('current tapers near the start end', abs[1] / peak, 0, 0.3);
  check('current tapers near the far end', abs[abs.length - 2] / peak, 0, 0.3);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
