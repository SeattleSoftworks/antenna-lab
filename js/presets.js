// Antenna geometry presets. Each returns wires in metres plus where to feed.
const C0 = 299792458;
export const lambda = (fHz) => C0 / fHz;

const wire = (a, b, r, segs) => ({ a, b, r, segs });

export const PRESETS = {
  dipole(fHz) {
    const L = 0.5 * lambda(fHz), r = Math.max(0.0005, lambda(fHz) / 1000);
    const segs = 40;
    return {
      name: 'Half-wave dipole',
      wires: [wire([0, 0, -L / 2], [0, 0, L / 2], r, segs)],
      feedWire: 0, feedSeg: segs / 2 + 1, ground: 'none',
      note: 'Half a wavelength of wire, fed at the centre.',
    };
  },

  vertical(fHz) {
    const L = 0.25 * lambda(fHz), r = Math.max(0.0005, lambda(fHz) / 1000);
    const segs = 40;
    return {
      name: 'Quarter-wave vertical',
      wires: [wire([0, 0, 0], [0, 0, L], r, segs)],
      feedWire: 0, feedSeg: 1, ground: 'pec',
      note: 'Quarter wave over a perfect ground plane (modelled by its image).',
    };
  },

  yagi3(fHz) { return yagi(fHz, 1); },
  yagi5(fHz) { return yagi(fHz, 3); },

  loop(fHz) {
    const s = lambda(fHz) / 4, r = Math.max(0.0005, lambda(fHz) / 1000), segs = 16;
    const h = s / 2;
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
};

function yagi(fHz, directors) {
  const L = lambda(fHz), r = Math.max(0.0005, L / 1000), segs = 20;
  const sp = 0.2 * L;
  const el = (x, len) => wire([x, 0, -len / 2], [x, 0, len / 2], r, segs);
  const wires = [el(-sp, 0.5 * L), el(0, 0.47 * L)];
  for (let i = 1; i <= directors; i++) wires.push(el(i * sp, 0.42 * L));
  return {
    name: `${directors + 2}-element Yagi`,
    wires, feedWire: 1, feedSeg: segs / 2 + 1, ground: 'none',
    note: 'Reflector 0.5 λ, driven 0.47 λ, directors 0.42 λ, 0.2 λ spacing.',
  };
}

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
