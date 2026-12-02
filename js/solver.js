// Thin-wire method-of-moments solver: mixed-potential EFIE, piecewise-linear (tent)
// current basis, Galerkin testing, delta-gap feed.
//
//   Z_mk = -j*w*mu/(4pi) * Int Int T_m T_k (u_m.u_k) G
//        + j/(4*pi*eps*w) * Int Int T'_m T'_k G
//
// with G = exp(-jkR)/R and R regularised by the wire radius. Both terms carry only
// the kernel itself (no derivatives of G), which is what keeps the matrix well
// conditioned at resonance. Unknowns are the currents at interior nodes.

const C0 = 299792458;
const MU0 = 4e-7 * Math.PI;
const ETA0 = 376.730313668;
const EPS0 = 8.8541878128e-12;

const GX4 = [-0.8611363115940526, -0.3399810435848563, 0.3399810435848563, 0.8611363115940526];
const GW4 = [0.3478548451374538, 0.6521451548625461, 0.6521451548625461, 0.3478548451374538];
const GX8 = [-0.9602898564975363, -0.7966664774136267, -0.5255324099163290, -0.1834346424956498,
  0.1834346424956498, 0.5255324099163290, 0.7966664774136267, 0.9602898564975363];
const GW8 = [0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.3626837833783620,
  0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];

/**
 * Wire ends that coincide are one node, so current must pass through them. Flip wires
 * as needed so each shared node is the end of one wire and the start of the other.
 * A node where three or more wires meet would need a junction basis function, so
 * reject it rather than return a wrong number.
 */
function orientWires(list) {
  const wires = list.map((w) => ({ a: [...w.a], b: [...w.b], r: w.r, segs: w.segs, image: !!w.image }));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const w of wires) {
    for (const p of [w.a, w.b]) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
      z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
    }
  }
  const tol = Math.max(1e-12, 1e-7 * Math.hypot(x1 - x0, y1 - y0, z1 - z0));

  const pts = [];
  const nodeOf = (p) => {
    for (let i = 0; i < pts.length; i++) {
      if (Math.abs(pts[i][0] - p[0]) <= tol && Math.abs(pts[i][1] - p[1]) <= tol && Math.abs(pts[i][2] - p[2]) <= tol) return i;
    }
    pts.push([p[0], p[1], p[2]]);
    return pts.length - 1;
  };

  const ends = wires.map((w) => [nodeOf(w.a), nodeOf(w.b)]);
  const incident = pts.map(() => []);
  ends.forEach(([s, e], wi) => {
    incident[s].push({ wi, which: 0 });
    incident[e].push({ wi, which: 1 });
  });
  for (const inc of incident) {
    if (inc.length > 2) throw new Error('three or more wires meet at one point; leave a small gap or split the model');
  }

  const flip = (wi) => {
    const w = wires[wi];
    const t = w.a; w.a = w.b; w.b = t;
    const e = ends[wi]; ends[wi] = [e[1], e[0]];
    flipped[wi] = !flipped[wi];
    for (const inc of incident) for (const it of inc) if (it.wi === wi) it.which = 1 - it.which;
  };

  const seen = new Set();
  const flipped = wires.map(() => false);
  for (let w0 = 0; w0 < wires.length; w0++) {
    if (seen.has(w0)) continue;
    seen.add(w0);
    const queue = [w0];
    while (queue.length) {
      const wi = queue.shift();
      for (const node of ends[wi]) {
        for (const it of incident[node]) {
          if (it.wi === wi || seen.has(it.wi)) continue;
          const mine = ends[wi][0] === node ? 0 : 1;
          if (it.which === mine) flip(it.wi);
          seen.add(it.wi);
          queue.push(it.wi);
        }
      }
    }
  }
  return { wires, flipped };
}

/**
 * Wires -> segments + nodes + tent bookkeeping.
 * Wire = {a:[x,y,z], b:[x,y,z], r, segs}.
 * Coincident nodes are welded, so wires that meet at a point share current (needed
 * for ground images, junctions and loops). A node is an unknown when at least two
 * segments meet there; free wire ends carry no unknown (current is zero there).
 */
export function buildGeometry(wireList) {
  const { wires, flipped } = orientWires(wireList);
  let n = 0, rawN = 0;
  for (const w of wires) { n += w.segs; rawN += w.segs + 1; }

  const cx = new Float64Array(n), cy = new Float64Array(n), cz = new Float64Array(n);
  const ux = new Float64Array(n), uy = new Float64Array(n), uz = new Float64Array(n);
  const dl = new Float64Array(n), rad = new Float64Array(n);
  const rawStart = new Int32Array(n), rawEnd = new Int32Array(n), wireOf = new Int32Array(n);
  const isImg = new Int8Array(n);
  const rx = new Float64Array(rawN), ry = new Float64Array(rawN), rz = new Float64Array(rawN);
  const wireFirstSeg = new Int32Array(wires.length);

  let s = 0, k = 0;
  for (let w = 0; w < wires.length; w++) {
    const wire = wires[w];
    const [ax, ay, az] = wire.a, [bx, by, bz] = wire.b;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (!(L > 0)) throw new Error('zero-length wire');
    if (!(wire.r > 0)) throw new Error('wire radius must be positive');
    if (!(wire.segs >= 1)) throw new Error('a wire needs at least one segment');
    const vx = dx / L, vy = dy / L, vz = dz / L, d = L / wire.segs;
    wireFirstSeg[w] = s;
    for (let i = 0; i <= wire.segs; i++, k++) {
      const t = i * d;
      rx[k] = ax + vx * t; ry[k] = ay + vy * t; rz[k] = az + vz * t;
    }
    for (let i = 0; i < wire.segs; i++, s++) {
      const t = (i + 0.5) * d;
      cx[s] = ax + vx * t; cy[s] = ay + vy * t; cz[s] = az + vz * t;
      ux[s] = vx; uy[s] = vy; uz[s] = vz;
      dl[s] = d; rad[s] = wire.r;
      rawStart[s] = k - wire.segs - 1 + i; rawEnd[s] = rawStart[s] + 1;
      wireOf[s] = w;
      isImg[s] = wires[w].image ? 1 : 0;
    }
  }

  // weld coincident nodes within a tolerance scaled to the model size
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < rawN; i++) {
    x0 = Math.min(x0, rx[i]); x1 = Math.max(x1, rx[i]);
    y0 = Math.min(y0, ry[i]); y1 = Math.max(y1, ry[i]);
    z0 = Math.min(z0, rz[i]); z1 = Math.max(z1, rz[i]);
  }
  const tol = Math.max(1e-12, 1e-7 * Math.hypot(x1 - x0, y1 - y0, z1 - z0));

  const nxL = [], nyL = [], nzL = [], remap = new Int32Array(rawN);
  for (let i = 0; i < rawN; i++) {
    let idx = -1;
    for (let j = 0; j < nxL.length; j++) {
      if (Math.abs(rx[i] - nxL[j]) <= tol && Math.abs(ry[i] - nyL[j]) <= tol && Math.abs(rz[i] - nzL[j]) <= tol) {
        idx = j; break;
      }
    }
    if (idx < 0) { idx = nxL.length; nxL.push(rx[i]); nyL.push(ry[i]); nzL.push(rz[i]); }
    remap[i] = idx;
  }
  const nn = nxL.length;
  const nx = Float64Array.from(nxL), ny = Float64Array.from(nyL), nz = Float64Array.from(nzL);

  const segStart = new Int32Array(n), segEnd = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    segStart[i] = remap[rawStart[i]];
    segEnd[i] = remap[rawEnd[i]];
    if (segStart[i] === segEnd[i]) throw new Error('wire collapses to a point after welding');
  }

  // tent basis at node k lives on the segments attached to k
  const adj = new Array(nn);
  for (let i = 0; i < nn; i++) adj[i] = [];
  for (let i = 0; i < n; i++) {
    adj[segStart[i]].push({ seg: i, t0: 1, t1: 0 }); // falls towards the segment end
    adj[segEnd[i]].push({ seg: i, t0: 0, t1: 1 });   // rises from the segment start
  }

  // unknown numbering: every node where at least two segments meet
  const unk = new Int32Array(nn).fill(-1);
  let nUnk = 0;
  for (let i = 0; i < nn; i++) if (adj[i].length >= 2) unk[i] = nUnk++;

  // map (wire, local node) -> welded node index, in the user's a->b order
  const wireNode = wires.map((w, wi) => {
    const out = new Int32Array(w.segs + 1);
    const first = wireFirstSeg[wi];
    for (let i = 0; i <= w.segs; i++) out[i] = i < w.segs ? segStart[first + i] : segEnd[first + w.segs - 1];
    if (flipped[wi]) out.reverse();
    return out;
  });

  return {
    n, nn, cx, cy, cz, ux, uy, uz, dl, rad,
    segStart, segEnd, wireOf, isImg, nx, ny, nz, adj, unk, nUnk,
    wireFirstSeg, wireNode, wires,
  };
}

/** Point at parameter t (metres from the segment start) on segment s. */
function pointAt(g, s, t, out) {
  const st = g.segStart[s];
  out[0] = g.nx[st] + g.ux[s] * t;
  out[1] = g.ny[st] + g.uy[s] * t;
  out[2] = g.nz[st] + g.uz[s] * t;
}

/**
 * Static part of the self-segment double integral:
 * Int Int 1/sqrt((z-z')^2+a^2) dz dz' over [0,L]^2 = 2[L asinh(L/a) - (sqrt(L^2+a^2) - a)]
 */
function selfStatic(L, a) {
  return 2 * (L * Math.asinh(L / a) - (Math.hypot(L, a) - a));
}

/**
 * Int Int w_a(z) w_b(z') / sqrt((z-z')^2+a^2) over the same segment, via the
 * substitution u = z - z' = a sinh t, which removes the logarithmic singularity.
 */
function selfStaticWeighted(seg, L, a, wa, wb) {
  const T = Math.asinh(L / a);
  const w = (W, t) => W.t0 + (W.t1 - W.t0) * (t / L);
  let sum = 0;
  for (let q = 0; q < 8; q++) {
    const t = T * GX8[q];
    const u = a * Math.sinh(t);
    // inner: Int w_a(z) w_b(z+u) dz over the valid overlap
    const lo = Math.max(0, -u), hi = Math.min(L, L - u);
    if (hi <= lo) continue;
    const mid = (lo + hi) / 2, half = (hi - lo) / 2;
    let inner = 0;
    for (let p = 0; p < 4; p++) {
      const z = mid + GX4[p] * half;
      inner += GW4[p] * half * w(wa, z) * w(wb, z + u);
    }
    sum += GW8[q] * T * inner;
  }
  return sum;
}

/** Quadrature over one segment, graded toward one end (or uniform if toward = null). */
function quadOn(L, toward, panels = 5, ratio = 0.18) {
  const t = [], w = [];
  if (toward === null) {
    for (let q = 0; q < 4; q++) {
      t.push((GX4[q] + 1) * L / 2);
      w.push(GW4[q] * L / 2);
    }
    return { t, w };
  }
  // panel lengths shrink geometrically towards `toward`
  const lens = [];
  let sum = 0;
  for (let p = 0; p < panels; p++) {
    const l = Math.pow(ratio, p);
    lens.push(l); sum += l;
  }
  const scale = L / sum;
  let pos = toward === 'end' ? 0 : L; // walk from the far end
  for (let p = 0; p < panels; p++) {
    const l = lens[p] * scale;
    const lo = toward === 'end' ? pos : pos - l;
    const hi = lo + l;
    for (let q = 0; q < 4; q++) {
      t.push((lo + hi) / 2 + GX4[q] * l / 2);
      w.push(GW4[q] * l / 2);
    }
    pos = toward === 'end' ? hi : lo;
  }
  return { t, w };
}

/** Impedance matrix, nUnk x nUnk, complex split. */
/**
 * Image coefficients for a lossy ground.
 *
 * epsR and sigma describe the ground; lam is the free-space wavelength. cosT is the
 * cosine of the incidence angle measured from the surface normal.
 *
 * Returns the multipliers applied to the mirrored basis function for the vertical and
 * horizontal polarisations. They are normalised so a perfect conductor gives +1 for
 * both: the mirrored geometry already carries the sign of a horizontal image (its
 * traversal is reversed), so `h` is minus the Fresnel coefficient.
 *
 * The approximation: the reflected field is treated as radiation from a mirror image
 * scaled by the plane-wave Fresnel coefficient at that pair's incidence angle. That is
 * exact in the far zone and good for antennas well above ground, but it ignores the
 * Sommerfeld surface wave, so it degrades for wires very close to the ground.
 */
export function groundCoefficient(epsR, sigma, lam, cosT) {
  const s2 = Math.max(0, 1 - cosT * cosT);
  // eps_c = eps_r - j*sigma/(w*eps0), and sigma/(w*eps0) = 60*sigma*lambda
  const er = epsR, ei = -60 * sigma * lam;

  // A = sqrt(eps_c - sin^2(theta)), principal branch (negative imaginary part)
  const ar = er - s2;
  const am = Math.sqrt(ar * ar + ei * ei);
  const sqr = Math.sqrt(Math.max(0, (am + ar) / 2));
  const sqi = (ei < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (am - ar) / 2));

  // horizontal (TE): Gh = (cosT - A) / (cosT + A)
  const nhr = cosT - sqr, nhi = -sqi;
  const dhr = cosT + sqr, dhi = sqi;
  const hd = dhr * dhr + dhi * dhi || 1e-300;
  const ghr = (nhr * dhr + nhi * dhi) / hd;
  const ghi = (nhi * dhr - nhr * dhi) / hd;

  // vertical (TM): Gv = (eps_c*cosT - A) / (eps_c*cosT + A)
  const pr = er * cosT, pi = ei * cosT;
  const nvr = pr - sqr, nvi = pi - sqi;
  const dvr = pr + sqr, dvi = pi + sqi;
  const vd = dvr * dvr + dvi * dvi || 1e-300;
  const gvr = (nvr * dvr + nvi * dvi) / vd;
  const gvi = (nvi * dvr - nvr * dvi) / vd;

  return { hr: -ghr, hi: -ghi, vr: gvr, vi: gvi };
}

/**
 * Reflection matrix assembly. `ground` is null for free space or a perfect conductor
 * (images already carry the right sign), or {epsR, sigma} for a lossy half-space.
 */
export function impedanceMatrix(g, freq, ground) {
  const N = g.nUnk, k = 2 * Math.PI * freq / C0, w = 2 * Math.PI * freq;
  const cA = w * MU0 / (4 * Math.PI);
  const cF = 1 / (4 * Math.PI * EPS0 * w);
  const zr = new Float64Array(N * N), zi = new Float64Array(N * N);
  const lam = C0 / freq;

  // multiplier for a segment pair: 1 unless it couples a real segment to its own
  // ground image, in which case the Fresnel coefficient at the incidence angle applies
  const cfcache = new Map();
  const ONE = [1, 0];
  const coef = (sa, sb) => {
    if (!ground || g.isImg[sa] === g.isImg[sb]) return ONE;
    const key = sa * g.n + sb;
    let c = cfcache.get(key);
    if (c) return c;

    const ia = g.isImg[sa] === 1;
    const zr_ = ia ? g.cz[sb] : g.cz[sa];
    const zi_ = ia ? g.cz[sa] : g.cz[sb];
    const realSeg = ia ? sb : sa;
    const dz = zr_ - zi_;
    const dx = g.cx[sa] - g.cx[sb], dy = g.cy[sa] - g.cy[sb];
    const R = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-12;
    const cosT = Math.max(0, Math.min(1, dz / R));
    const f = groundCoefficient(ground.epsR, ground.sigma, lam, cosT);

    // a wire's polarisation is set by its own direction: vertical wires see the TM
    // coefficient, horizontal wires the TE one
    const fz = g.uz[realSeg] * g.uz[realSeg];
    c = [fz * f.vr + (1 - fz) * f.hr, fz * f.vi + (1 - fz) * f.hi];
    cfcache.set(key, c);
    return c;
  };

  const pa = new Float64Array(3), pb = new Float64Array(3);

  // Quadrature is graded towards a corner shared by two touching segments: the 1/R
  // kernel is near-singular there and uniform Gauss nodes miss the peak.
  const qcache = new Map();
  const quad = (seg, toward) => {
    const key = seg * 3 + (toward === 'start' ? 1 : toward === 'end' ? 2 : 0);
    let q = qcache.get(key);
    if (!q) { q = quadOn(g.dl[seg], toward); qcache.set(key, q); }
    return q;
  };
  const sharedEnd = (sa, sb) => {
    if (sa === sb) return null;
    if (g.segEnd[sa] === g.segStart[sb] || g.segEnd[sa] === g.segEnd[sb]) return 'end';
    if (g.segStart[sa] === g.segEnd[sb] || g.segStart[sa] === g.segStart[sb]) return 'start';
    return null;
  };

  // plain double integral of G over a segment pair (charge term)
  const d1 = (sa, sb) => {
    const a = g.rad[sb], self = sa === sb;
    let sr = self ? selfStatic(g.dl[sa], a) : 0, si = 0;
    const qa = quad(sa, self ? null : sharedEnd(sa, sb));
    const qb = self ? qa : quad(sb, sharedEnd(sb, sa));
    for (let i = 0; i < qa.t.length; i++) {
      pointAt(g, sa, qa.t[i], pa);
      for (let j = 0; j < qb.t.length; j++) {
        pointAt(g, sb, qb.t[j], pb);
        const dx0 = pa[0] - pb[0], dy0 = pa[1] - pb[1], dz0 = pa[2] - pb[2];
        const R = Math.sqrt(dx0 * dx0 + dy0 * dy0 + dz0 * dz0 + a * a);
        const c = Math.cos(k * R), sn = Math.sin(k * R);
        const wgt = qa.w[i] * qb.w[j] / R;
        sr += wgt * (self ? c - 1 : c);
        si -= wgt * sn;
      }
    }
    return [sr, si];
  };

  // tent-weighted double integral of G over a segment pair (vector-potential term)
  const ww = (A, B) => {
    const sa = A.seg, sb = B.seg, a = g.rad[sb], self = sa === sb;
    let sr = self ? selfStaticWeighted(sa, g.dl[sa], a, A, B) : 0, si = 0;
    const qa = quad(sa, self ? null : sharedEnd(sa, sb));
    const qb = self ? qa : quad(sb, sharedEnd(sb, sa));
    for (let i = 0; i < qa.t.length; i++) {
      const wa = qa.w[i] * (A.t0 + (A.t1 - A.t0) * (qa.t[i] / g.dl[sa]));
      pointAt(g, sa, qa.t[i], pa);
      for (let j = 0; j < qb.t.length; j++) {
        const wgt = wa * qb.w[j] * (B.t0 + (B.t1 - B.t0) * (qb.t[j] / g.dl[sb]));
        pointAt(g, sb, qb.t[j], pb);
        const dx0 = pa[0] - pb[0], dy0 = pa[1] - pb[1], dz0 = pa[2] - pb[2];
        const R = Math.sqrt(dx0 * dx0 + dy0 * dy0 + dz0 * dz0 + a * a);
        const c = Math.cos(k * R), sn = Math.sin(k * R);
        sr += wgt * (self ? (c - 1) / R : c / R);
        si -= wgt * sn / R;
      }
    }
    return [sr, si];
  };

  // cache d1 per segment pair
  const d1cache = new Map();

  for (let m = 0; m < g.nn; m++) {
    const um = g.unk[m];
    if (um < 0) continue;
    for (let kk = 0; kk < g.nn; kk++) {
      const uk = g.unk[kk];
      if (uk < 0) continue;
      let wr = 0, wi = 0; // vector potential sum
      let fr = 0, fi = 0; // charge sum
      for (const A of g.adj[m]) {
        const sigA = (A.t1 - A.t0) / g.dl[A.seg];
        for (const B of g.adj[kk]) {
          const sigB = (B.t1 - B.t0) / g.dl[B.seg];
          const dot = g.ux[A.seg] * g.ux[B.seg] + g.uy[A.seg] * g.uy[B.seg] + g.uz[A.seg] * g.uz[B.seg];
          const [cre, cim] = coef(A.seg, B.seg);
          const [sr, si] = ww(A, B);
          wr += dot * (sr * cre - si * cim);
          wi += dot * (sr * cim + si * cre);

          const key = A.seg * g.n + B.seg;
          let g1 = d1cache.get(key);
          if (!g1) { g1 = d1(A.seg, B.seg); d1cache.set(key, g1); }
          const s = sigA * sigB;
          fr += s * (g1[0] * cre - g1[1] * cim);
          fi += s * (g1[0] * cim + g1[1] * cre);
        }
      }
      // Z = j*cA*(wr + j wi) - j*cF*(fr + j fi)
      // (the charge term is negative: one integration by parts flips its sign)
      const idx = um * N + uk;
      zr[idx] = -cA * wi + cF * fi;
      zi[idx] = cA * wr - cF * fr;
    }
  }
  return { zr, zi };
}

function solveComplex(zr, zi, N, br, bi) {
  for (let c = 0; c < N; c++) {
    let p = c, best = Math.hypot(zr[c * N + c], zi[c * N + c]);
    for (let r = c + 1; r < N; r++) {
      const v = Math.hypot(zr[r * N + c], zi[r * N + c]);
      if (v > best) { best = v; p = r; }
    }
    if (best === 0) throw new Error('singular impedance matrix (check geometry)');
    if (p !== c) {
      for (let j = c; j < N; j++) {
        let t = zr[c * N + j]; zr[c * N + j] = zr[p * N + j]; zr[p * N + j] = t;
        t = zi[c * N + j]; zi[c * N + j] = zi[p * N + j]; zi[p * N + j] = t;
      }
      let t = br[c]; br[c] = br[p]; br[p] = t;
      t = bi[c]; bi[c] = bi[p]; bi[p] = t;
    }
    const dr = zr[c * N + c], di = zi[c * N + c], den = dr * dr + di * di;
    for (let r = c + 1; r < N; r++) {
      const ar = zr[r * N + c], ai = zi[r * N + c];
      if (ar === 0 && ai === 0) continue;
      const fr = (ar * dr + ai * di) / den, fi = (ai * dr - ar * di) / den;
      for (let j = c; j < N; j++) {
        const gr = zr[r * N + j], gi = zi[r * N + j];
        zr[r * N + j] = gr - (fr * zr[c * N + j] - fi * zi[c * N + j]);
        zi[r * N + j] = gi - (fr * zi[c * N + j] + fi * zr[c * N + j]);
      }
      const b0r = br[c], b0i = bi[c];
      br[r] -= fr * b0r - fi * b0i;
      bi[r] -= fi * b0r + fr * b0i;
    }
  }
  const xr = new Float64Array(N), xi = new Float64Array(N);
  for (let r = N - 1; r >= 0; r--) {
    let sr = br[r], si = bi[r];
    for (let j = r + 1; j < N; j++) {
      const ar = zr[r * N + j], ai = zi[r * N + j];
      sr -= ar * xr[j] - ai * xi[j];
      si -= ar * xi[j] + ai * xr[j];
    }
    const dr = zr[r * N + r], di = zi[r * N + r], den = dr * dr + di * di;
    xr[r] = (sr * dr + si * di) / den;
    xi[r] = (si * dr - sr * di) / den;
  }
  return { xr, xi };
}

/** Far field over a theta/phi grid; returns |E|^2 per direction (arbitrary scale). */
export function pattern(g, segR, segI, freq, opts = {}) {
  const nt = opts.nt ?? 91, np = opts.np ?? 90, halfspace = !!opts.halfspace;
  const k = 2 * Math.PI * freq / C0, N = g.n;
  const u = new Float64Array(nt * np);
  const itTop = halfspace ? (nt - 1) / 2 : nt - 1;
  let umax = 0;
  for (let it = 0; it <= itTop; it++) {
    const th = Math.PI * it / (nt - 1), st = Math.sin(th), ct = Math.cos(th);
    for (let ip = 0; ip < np; ip++) {
      const ph = 2 * Math.PI * ip / np;
      const rx = st * Math.cos(ph), ry = st * Math.sin(ph), rz = ct;
      let ex = 0, ey = 0, ez = 0, exi = 0, eyi = 0, ezi = 0;
      for (let n = 0; n < N; n++) {
        const ir = segR[n], ii = segI[n];
        if (ir === 0 && ii === 0) continue;
        const arg = k * (rx * g.cx[n] + ry * g.cy[n] + rz * g.cz[n]);
        const cr = Math.cos(arg), ci = Math.sin(arg);
        const pr = ir * cr - ii * ci, pi = ir * ci + ii * cr;
        const dot = g.ux[n] * rx + g.uy[n] * ry + g.uz[n] * rz;
        const ax = (g.ux[n] - dot * rx) * g.dl[n];
        const ay = (g.uy[n] - dot * ry) * g.dl[n];
        const az = (g.uz[n] - dot * rz) * g.dl[n];
        ex += ax * pr; exi += ax * pi;
        ey += ay * pr; eyi += ay * pi;
        ez += az * pr; ezi += az * pi;
      }
      const e2 = ex * ex + exi * exi + ey * ey + eyi * eyi + ez * ez + ezi * ezi;
      u[it * np + ip] = e2;
      if (e2 > umax) umax = e2;
    }
  }

  const dth = Math.PI / (nt - 1), dph = 2 * Math.PI / np;
  let pradUpper = 0;
  for (let it = 0; it <= itTop; it++) {
    const end = it === 0 || it === itTop ? 0.5 : 1;
    const wgt = end * Math.sin(Math.PI * it / (nt - 1)) * dth * dph;
    for (let ip = 0; ip < np; ip++) pradUpper += u[it * np + ip] * wgt;
  }
  const prad = halfspace ? 2 * pradUpper : pradUpper;
  if (halfspace) {
    for (let it = itTop + 1; it < nt; it++) for (let ip = 0; ip < np; ip++) u[it * np + ip] = 0;
  }
  return { nt, np, u, umax, prad, halfspace };
}

export function solve(wires, freq, opts = {}) {
  const g = buildGeometry(wires);
  const portNodes = opts.feedNodes ?? [g.wireNode[0][wires[0].segs >> 1]];
  const { zr, zi } = impedanceMatrix(g, freq, opts.ground);

  const N = g.nUnk;
  const br = new Float64Array(N), bi = new Float64Array(N);
  for (const nd of portNodes) {
    if (g.unk[nd] < 0) throw new Error('feed must sit on an interior node, not a wire end');
    br[g.unk[nd]] += 1;
  }
  const { xr, xi } = solveComplex(zr, zi, N, br, bi);

  // expand node currents to segment currents
  const segR = new Float64Array(g.n), segI = new Float64Array(g.n);
  for (let s = 0; s < g.n; s++) {
    const a = g.segStart[s], b = g.segEnd[s];
    const ia = g.unk[a] >= 0 ? g.unk[a] : -1;
    const ib = g.unk[b] >= 0 ? g.unk[b] : -1;
    const va = ia >= 0 ? xr[ia] : 0, wai = ia >= 0 ? xi[ia] : 0;
    const vb = ib >= 0 ? xr[ib] : 0, wbi = ib >= 0 ? xi[ib] : 0;
    segR[s] = (va + vb) / 2;
    segI[s] = (wai + wbi) / 2;
  }

  // port current = mean current at the driven node(s)
  let fR = 0, fI = 0;
  for (const nd of portNodes) {
    if (g.unk[nd] >= 0) { fR += xr[g.unk[nd]]; fI += xi[g.unk[nd]]; }
  }
  fR /= portNodes.length;
  fI /= portNodes.length;

  const den = fR * fR + fI * fI;
  const zinRe = fR / den, zinIm = -fI / den; // Zin = V/I with V = 1

  const pat = pattern(g, segR, segI, freq, { halfspace: !!opts.halfspace });
  const ku = 2 * Math.PI * freq / C0;
  const scale = (ku * ku * ETA0) / (32 * Math.PI * Math.PI);
  const prad = pat.prad * scale;
  const umax = pat.umax * scale;
  const pin = 0.5 * fR; // 0.5*Re(V I*)
  const directivity = prad > 0 ? 4 * Math.PI * umax / prad : 0;
  const gain = pin > 0 ? 4 * Math.PI * umax / pin : 0;
  const efficiency = pin > 0 ? prad / pin : 0;
  // no ground in the model means lossless, so efficiency is exactly 1; with a ground
  // the ratio is the loss figure (clamped, since a lossy ground can only lose power)
  const isLossless = !opts.ground;
  const effFinal = isLossless ? 1 : Math.min(1, efficiency);
  const gainFinal = isLossless ? directivity : gain;

  return {
    freq, feedNodes: portNodes, geom: g,
    zin: { re: zinRe, im: zinIm },
    currents: { re: segR, im: segI, nodeR: xr, nodeI: xi },
    pattern: pat, pin, prad, umax, directivity, gain: gainFinal, efficiency: effFinal,
  };
}

export function swr(zin, z0) {
  const dr = zin.re - z0, di = zin.im, nr = zin.re + z0;
  const g = Math.sqrt((dr * dr + di * di) / (nr * nr + di * di));
  return g >= 1 ? Infinity : (1 + g) / (1 - g);
}

/** Frequency sweep: input impedance only (no pattern). */
export function sweep(wires, freqs, opts = {}) {
  const g = buildGeometry(wires);
  const portNodes = opts.feedNodes ?? [g.wireNode[0][wires[0].segs >> 1]];
  const N = g.nUnk;
  return freqs.map((f) => {
    const { zr, zi } = impedanceMatrix(g, f, opts.ground);
    const br = new Float64Array(N), bi = new Float64Array(N);
    for (const nd of portNodes) br[g.unk[nd]] += 1;
    const { xr, xi } = solveComplex(zr, zi, N, br, bi);
    let fR = 0, fI = 0;
    for (const nd of portNodes) { fR += xr[g.unk[nd]]; fI += xi[g.unk[nd]]; }
    fR /= portNodes.length; fI /= portNodes.length;
    const den = fR * fR + fI * fI;
    return { freq: f, re: fR / den, im: -fI / den };
  });
}

export const constants = { C0, MU0, ETA0, EPS0 };
