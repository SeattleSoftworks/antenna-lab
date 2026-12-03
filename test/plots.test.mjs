// Axis ticks must land on round numbers and always cover the data.
import assert from 'node:assert/strict';
import { niceRange } from '../js/plots.js';

for (const [a, b, n] of [[0.9, 6.6, 4], [0, 1, 4], [-3.2, 12.7, 4], [130, 160, 4], [0.001, 0.0037, 4]]) {
  const t = niceRange(a, b, n);
  assert.ok(t.step > 0, `step ${a}..${b}`);
  assert.ok(t.lo <= a && t.hi >= b, `covers ${a}..${b}: ${t.lo}..${t.hi}`);
  assert.ok((t.hi - t.lo) / t.step <= n + 2, `not more than ${n}+2 steps: ${(t.hi - t.lo) / t.step}`);
  const m = t.step / Math.pow(10, Math.floor(Math.log10(t.step)));
  assert.ok([1, 2, 2.5, 5, 10].includes(Number(m.toFixed(6))), `round step ${t.step}`);
}

// degenerate input must not divide by zero
const flat = niceRange(2, 2, 4);
assert.ok(flat.step > 0 && flat.hi > flat.lo);

const swr = niceRange(1, 6.6, 4);
assert.equal(swr.step, 2);
assert.deepEqual([swr.lo, swr.hi], [0, 8]);

console.log('plots: ok');
