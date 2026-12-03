// Every preset must build a solvable model, and the Yagi must follow the director count.
import assert from 'node:assert/strict';
import { PRESETS } from '../js/presets.js';
import { buildModel } from '../js/model.js';
import { solve } from '../js/solver.js';

const F = 145e6;

for (const [key, preset] of Object.entries(PRESETS)) {
  const p = preset(F, { parasitics: 3 });
  assert.ok(p && Array.isArray(p.wires) && p.wires.length >= 1, `${key}: wires`);
  assert.ok(p.feedWire >= 0 && p.feedWire < p.wires.length, `${key}: feed wire in range`);
  const fw = p.wires[p.feedWire];
  assert.ok(p.feedSeg >= 1 && p.feedSeg <= fw.segs, `${key}: feed segment in range`);

  const model = buildModel({ ...p, epsR: 13, sigma: 0.005 });
  const res = solve(model.wires, F, {
    feedNodes: model.feedNodes,
    halfspace: model.halfspace,
    ground: model.groundInfo,
  });
  assert.ok(Number.isFinite(res.zin.re) && res.zin.re > 0, `${key}: zin.re = ${res.zin.re}`);
  assert.ok(Number.isFinite(res.prad) && res.prad > 0, `${key}: prad = ${res.prad}`);
  assert.ok(res.geom.n === model.geom.n, `${key}: segment count`);
}

// the stepper's range, ends included
assert.equal(PRESETS.yagi(F, { parasitics: 0 }).wires.length, 2, '2 elements at 0 directors');
assert.equal(PRESETS.yagi(F, { parasitics: 8 }).wires.length, 10, '10 elements at 8 directors');
assert.equal(PRESETS.yagi(F, { parasitics: 99 }).wires.length, 10, 'clamped at 8');
assert.equal(PRESETS.yagi(F, {}).wires.length, 5, 'default 3 directors');

// a folded dipole is a loop: two conductors plus two straps
assert.equal(PRESETS.folded(F).wires.length, 4);
// the inverted L is a bend, so two wires meet at the elbow
assert.equal(PRESETS.invertedL(F).wires.length, 2);

console.log('presets: ok');
