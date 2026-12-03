// Antenna geometry presets. Each returns wires in metres plus where to feed.
const C0 = 299792458;
export const lambda = (fHz) => C0 / fHz;

const wire = (a, b, r, segs) => ({ a, b, r, segs });
const radius = (fHz) => Math.max(0.0005, lambda(fHz) / 1000);

export const PRESETS = {
  dipole(fHz) {
    const L = 0.5 * lambda(fHz), segs = 40;
    return {
      name: 'Half-wave dipole',
      wires: [wire([0, 0, -L / 2], [0, 0, L / 2], radius(fHz), segs)],
      feedWire: 0, feedSeg: segs / 2 + 1, ground: 'none',
      note: 'Half a wavelength of wire, fed at the centre. About 73 Ω in free space.',
    };
  },

  // the same half wave with the legs bent down to a common apex
  invvee(fHz) {
    const leg = 0.25 * lambda(fHz), segs = 20;
    const tilt = 30 * Math.PI / 180;
    const h = leg * Math.sin(tilt), dx = leg * Math.cos(tilt);
    return {
      name: 'Inverted V',
      wires: [
        wire([0, 0, h], [dx, 0, 0], radius(fHz), segs),
        wire([0, 0, h], [-dx, 0, 0], radius(fHz), segs),
      ],
      feedWire: 0, feedSeg: 1, ground: 'none',
      note: 'Half-wave dipole with the legs pulled down 30°: a wider, rounder pattern and a feed near 50 Ω.',
    };
  },

  vertical(fHz) {
    const L = 0.25 * lambda(fHz), segs = 40;
    return {
      name: 'Quarter-wave vertical',
      wires: [wire([0, 0, 0], [0, 0, L], radius(fHz), segs)],
      feedWire: 0, feedSeg: 1, ground: 'pec',
      note: 'Quarter wave over a perfect ground plane (modelled by its image). · about 36 Ω.',
    };
  },

  wave58(fHz) {
    const L = 0.625 * lambda(fHz), segs = 50;
    return {
      name: 'Five-eighth vertical',
      wires: [wire([0, 0, 0], [0, 0, L], radius(fHz), segs)],
      feedWire: 0, feedSeg: 1, ground: 'pec',
      note: '5/8 λ: the flattest single-wire lobe over ground, at the cost of a feed you have to match — the SWR card shows it.',
    };
  },

  invertedL(fHz) {
    const v = 0.25 * lambda(fHz), h = 0.25 * lambda(fHz), segs = 24, r = radius(fHz);
    return {
      name: 'Inverted L',
      wires: [
        wire([0, 0, 0], [0, 0, v], r, segs),
        wire([0, 0, v], [h, 0, v], r, segs),
      ],
      feedWire: 0, feedSeg: 1, ground: 'pec',
      note: 'Quarter wave up, quarter wave across: a low-angle radiator that fits a small lot.',
    };
  },

  // half wave fed at one end, with the short counterpoise such a feed needs
  efhw(fHz) {
    const L = 0.5 * lambda(fHz), tail = 0.05 * lambda(fHz), r = radius(fHz), segs = 40;
    return {
      name: 'End-fed half wave',
      wires: [
        wire([0, 0, 0], [0, 0, L], r, segs),
        wire([0, 0, 0], [tail, 0, 0], r, 4),
      ],
      feedWire: 0, feedSeg: 1, ground: 'none',
      note: 'A half wave fed at the tip against a short counterpoise. The impedance lands in the kΩ: that is the 49:1 transformer’s job.',
    };
  },

  folded(fHz) {
    const L = 0.5 * lambda(fHz), d = lambda(fHz) / 40, r = radius(fHz), segs = 40;
    const h = L / 2;
    return {
      name: 'Folded dipole',
      wires: [
        wire([-h, 0, 0], [h, 0, 0], r, segs),
        wire([-h, 0, d], [h, 0, d], r, segs),
        wire([-h, 0, 0], [-h, 0, d], r, 4),
        wire([h, 0, 0], [h, 0, d], r, 4),
      ],
      feedWire: 0, feedSeg: segs / 2 + 1, ground: 'none',
      note: 'Two parallel conductors strapped at the ends: four times the dipole impedance, about 300 Ω.',
    };
  },

  loop(fHz) {
    const s = lambda(fHz) / 4, segs = 16, h = s / 2, r = radius(fHz);
    return {
      name: 'Full-wave quad loop',
      wires: [
        wire([-h, 0, 0], [h, 0, 0], r, segs),
        wire([h, 0, 0], [h, 0, s], r, segs),
        wire([h, 0, s], [-h, 0, s], r, segs),
        wire([-h, 0, s], [-h, 0, 0], r, segs),
      ],
      feedWire: 0, feedSeg: segs / 2 + 1, ground: 'none',
      note: 'One wavelength of wire in a square loop, fed in the bottom wire. Resonates a little above 1.0 λ perimeter.',
    };
  },

  delta(fHz) {
    const s = lambda(fHz) / 3, segs = 16, r = radius(fHz), h = s * Math.sqrt(3) / 2;
    return {
      name: 'Delta loop',
      wires: [
        wire([-s / 2, 0, 0], [s / 2, 0, 0], r, segs),
        wire([s / 2, 0, 0], [0, 0, h], r, segs),
        wire([0, 0, h], [-s / 2, 0, 0], r, segs),
      ],
      feedWire: 0, feedSeg: segs / 2 + 1, ground: 'none',
      note: 'A full wave in a triangle: one tall lobe, fed at the centre of the bottom wire.',
    };
  },

  // director count comes from the UI so one chip covers 2 elements up to 10
  yagi(fHz, st) {
    const n = Math.max(0, Math.min(8, Math.round(st?.parasitics ?? 3)));
    const L = lambda(fHz), r = radius(fHz), segs = 20, sp = 0.2 * L;
    const el = (x, len) => wire([x, 0, -len / 2], [x, 0, len / 2], r, segs);
    const wires = [el(-sp, 0.5 * L), el(0, 0.47 * L)];
    for (let i = 1; i <= n; i++) wires.push(el(i * sp, 0.42 * L));
    return {
      name: `Yagi, ${n + 2} elements`,
      wires,
      feedWire: 1, feedSeg: segs / 2 + 1, ground: 'none',
      note: `${n + 2} elements: reflector 0.5 λ, driven 0.47 λ, ${n} director${n === 1 ? '' : 's'} at 0.42 λ, 0.2 λ spacing.`,
    };
  },
};

// Named ground profiles: key = state.ground value used by buildModel.
export const GROUNDS = {
  none: null,
  pec: null,
  real: null, // filled per-profile below
};

export const GROUND_PROFILES = {
  sea:    { label: 'Sea water',    epsR: 80,  sigma: 5000 },  // sigma in mS/m
  fresh:  { label: 'Fresh water',  epsR: 80,  sigma: 10 },
  soil:   { label: 'Average soil', epsR: 13,  sigma: 5 },
  poor:   { label: 'Poor soil',    epsR: 4,   sigma: 1 },
  urban:  { label: 'Urban concrete', epsR: 3, sigma: 0.1 },
};
