// Turns the UI model (wires + feed point + ground option) into solver input.
import { buildGeometry } from './solver.js';

const clone = (w) => ({ a: [...w.a], b: [...w.b], r: w.r, segs: w.segs });

/**
 * Perfect ground is handled by the image method: mirror every wire through z = 0.
 * The image current is the mirror of the real one, (-Jx, -Jy, +Jz), which means the
 * mirrored wire must be traversed backwards. Getting that wrong flips the image and
 * silently gives the wrong pattern.
 */
export function buildModel({ wires, feedWire, feedSeg, ground }) {
  const model = wires.map(clone);
  const wi = feedWire;
  if (!model[wi]) throw new Error('feed wire does not exist');
  const segs = model[wi].segs;
  const seg = Math.max(1, Math.min(segs, Math.round(feedSeg || 1)));
  const k = seg - 1; // local node index in the user's a->b order

  const halfspace = ground === 'pec';
  let imgWire = -1;
  if (halfspace) {
    const base = model.length;
    for (const s of wires) {
      model.push({ a: [s.b[0], s.b[1], -s.b[2]], b: [s.a[0], s.a[1], -s.a[2]], r: s.r, segs: s.segs });
    }
    imgWire = base + wi;
  }

  const geom = buildGeometry(model);
  const nodes = [geom.wireNode[wi][k]];
  if (imgWire >= 0) nodes.push(geom.wireNode[imgWire][segs - k]);

  // a feed on the ground plane resolves to one welded node for real and image
  const feedNodes = [...new Set(nodes)];
  // only meaningful with a ground plane: a free-space feed may also sit at z = 0
  const feedOnPlane = halfspace && isOnPlane(model, geom, feedNodes[0]);
  return { wires: model, feedNodes, halfspace, feedOnPlane, geom };
}

function isOnPlane(wires, geom, node) {
  let ext = 0;
  for (const w of wires) {
    ext = Math.max(ext, Math.abs(w.a[2]), Math.abs(w.b[2]),
      Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1], w.a[2] - w.b[2]));
  }
  return Math.abs(geom.nz[node]) <= 1e-6 * Math.max(1e-6, ext);
}

/**
 * When the feed sits on the ground plane the model drives the image as well, so the
 * port sees twice the real antenna's power and impedance. Halve them back.
 */
export function groundAdjust(res, feedOnPlane) {
  if (!feedOnPlane) return res;
  res.zin.re /= 2;
  res.zin.im /= 2;
  res.pin /= 2;
  res.gain = res.pin > 0 ? 4 * Math.PI * res.umax / res.pin : 0;
  res.efficiency = res.pin > 0 ? res.prad / res.pin : 0;
  return res;
}
