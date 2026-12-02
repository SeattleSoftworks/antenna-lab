// Model assembly checks: ground images, feed placement, and the port correction.
import { buildModel, groundAdjust } from '../js/model.js';
import { solve } from '../js/solver.js';

const C0 = 299792458, f = 300e6, lam = C0 / f, r = lam / 1000;
let failures = 0;

function check(name, value, lo, hi, unit = '') {
  const ok = value >= lo && value <= hi;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${value.toFixed(2)}${unit}  (expect ${lo}..${hi})`);
}

function run(state) {
  const m = buildModel(state);
  const res = solve(m.wires, f, { feedNodes: m.feedNodes, halfspace: m.halfspace });
  return { res: groundAdjust(res, m.feedOnPlane), m };
}

// 1. Quarter-wave vertical over perfect ground: 36.5 + j21 ohm, 5.15 dBi
{
  const { res, m } = run({
    wires: [{ a: [0, 0, 0], b: [0, 0, 0.25 * lam], r, segs: 40 }],
    feedWire: 0, feedSeg: 1, ground: 'pec',
  });
  check('monopole feed resolves to one node', m.feedNodes.length, 1, 1);
  check('monopole feed is on the plane', m.feedOnPlane ? 1 : 0, 1, 1);
  check('monopole Re(Zin)', res.zin.re, 36, 46, ' ohm');
  check('monopole Im(Zin)', res.zin.im, 10, 34, ' ohm');
  check('monopole gain', 10 * Math.log10(res.gain), 4.9, 5.4, ' dBi');
  check('monopole efficiency', res.efficiency, 0.95, 1.001);
}

// 2. Horizontal half-wave dipole at 0.25 lambda over ground: image is out of phase
//    with the real wire, so the array adds in phase at the zenith -> ~8 dBi.
{
  const { res, m } = run({
    wires: [{ a: [0, 0, 0.25 * lam], b: [0, 0, 0.75 * lam], r, segs: 40 }],
    feedWire: 0, feedSeg: 21, ground: 'pec',
  });
  check('horizontal dipole feed is off the plane', m.feedOnPlane ? 1 : 0, 0, 0);
  check('horizontal dipole @0.25λ gain', 10 * Math.log10(res.gain), 7.0, 8.6, ' dBi');
  check('horizontal dipole efficiency', res.efficiency, 0.95, 1.001);
}

// 3. Same dipole in free space, for contrast: 2.15 dBi, and a feed at z = 0 must
//    NOT trigger the ground-plane port correction.
{
  const { res } = run({
    wires: [{ a: [0, 0, 0.25 * lam], b: [0, 0, 0.75 * lam], r, segs: 40 }],
    feedWire: 0, feedSeg: 21, ground: 'none',
  });
  check('free-space dipole gain', 10 * Math.log10(res.gain), 1.9, 2.4, ' dBi');
}
{
  const { res } = run({
    wires: [{ a: [0, 0, -0.25 * lam], b: [0, 0, 0.25 * lam], r, segs: 40 }],
    feedWire: 0, feedSeg: 21, ground: 'none',
  });
  check('free-space dipole fed at z=0 Re(Zin)', res.zin.re, 70, 95, ' ohm');
  check('free-space gain == directivity', 10 * Math.log10(res.gain / res.directivity), -0.05, 0.05, ' dB');
}

// 4. Image is rejected when the wire touches the plane (it would weld onto itself)
{
  let threw = false;
  try {
    run({
      wires: [{ a: [0, 0, 0], b: [0, 0, 0.5 * lam], r, segs: 20 }, { a: [0, 0, 0], b: [0, 0.1 * lam, 0], r, segs: 4 }],
      feedWire: 0, feedSeg: 10, ground: 'pec',
    });
  } catch (e) { threw = /three or more wires|collapses/.test(e.message); }
  check('unsupported junction is rejected', threw ? 1 : 0, 1, 1);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
