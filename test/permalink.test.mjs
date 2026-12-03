// Permalink round-trip and rejection checks.
import assert from 'node:assert/strict';
import { encodeState, decodeState } from '../js/permalink.js';

const design = {
  wires: [
    { a: [0, 0, -0.5], b: [0, 0, 0.5], r: 0.0005, segs: 40 },
    { a: [-0.3, 0, 0], b: [-0.3, 0, 0.5], r: 0.0005, segs: 20 },
  ],
  feedWire: 1,
  feedSeg: 11,
  ground: 'real',
  epsR: 13,
  sigma: 5,
  freq: 145,
  z0: 50,
  volts: 1,
  sweepFrom: 130,
  sweepTo: 160,
  sweepSteps: 21,
  preset: 'custom',
  parasitics: 5,
};

const back = decodeState(encodeState(design));
assert.ok(back, 'decodes');
assert.equal(back.wires.length, 2);
assert.deepEqual(back.wires[0].a, [0, 0, -0.5]);
assert.deepEqual(back.wires[1].b, [-0.3, 0, 0.5]);
assert.ok(Math.abs(back.wires[0].r - 0.0005) < 1e-9);
assert.equal(back.ground, 'real');
assert.equal(back.feedWire, 1);
assert.equal(back.epsR, 13);
assert.equal(back.sigma, 5);
assert.equal(back.freq, 145);
assert.equal(back.preset, 'custom');
assert.equal(back.parasitics, 5);

// hostile or stale input must not reach the solver
assert.equal(decodeState(''), null);
assert.equal(decodeState('not-base64!!'), null);
assert.equal(decodeState('e30'), null, 'empty object');
assert.equal(
  decodeState(Buffer.from(JSON.stringify({ v: 1, w: [[0, 0, 0, 0, 0, 0, 1, 5]] })).toString('base64url')),
  null,
  'zero-length wire rejected',
);
assert.equal(
  decodeState(Buffer.from(JSON.stringify({ v: 1, w: [['a', 0, 0, 0, 0, 1, 1, 5]] })).toString('base64url')),
  null,
  'non-numeric rejected',
);

// out-of-range values are clamped, not trusted
const clamp = decodeState(Buffer.from(JSON.stringify({
  v: 1, w: [[0, 0, 0, 0, 0, 1, 1, 9999]], fs: 999, sn: 999, g: 'lava',
})).toString('base64url'));
assert.ok(clamp);
assert.equal(clamp.wires[0].segs, 301);
assert.equal(clamp.feedSeg, 301);
assert.equal(clamp.sweepSteps, 61);
assert.equal(clamp.ground, 'none');

// URL-safe: no + / = that would break a query or fragment
const code = encodeState(design);
assert.match(code, /^[A-Za-z0-9_-]+$/);

console.log('permalink: ok');
