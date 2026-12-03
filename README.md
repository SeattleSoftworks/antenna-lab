# Antenna Lab

**[Open Antenna Lab →](https://seattlesoftworks.github.io/antenna-lab/)** — runs in the
browser, nothing to install.

Wire antenna modeling in a browser tab. A method-of-moments solver runs in plain
JavaScript, the geometry is edited in a wire table, and the far-field pattern is drawn
as a 3D surface with WebGL.

No build step, no dependencies, no install. Open the page and it works.

## Run it

Live: <https://seattlesoftworks.github.io/antenna-lab/> (GitHub Pages, rebuilt on every
push to `main` by `.github/workflows/pages.yml`).

Locally:

```sh
node serve.mjs          # http://localhost:8080
```

Any static file server works (`python -m http.server`, `npx serve`, GitHub Pages).
A server is needed only because the page uses ES modules; `file://` will not load them.

```sh
npm test                # solver + model + permalink checks
```

## What it does

- **Wire table** — every wire is a straight segment pair of coordinates plus a radius
  and a segment count. Add, edit and delete wires; the model re-solves as you type.
- **Source** — feed a chosen segment of a chosen wire at a chosen voltage.
- **Ground** — free space, or perfect ground modelled by its image.
- **Results** — feed impedance, SWR against a reference impedance, gain, directivity,
  efficiency, and the number of segments.
- **3D pattern** — orbit with the mouse, wheel to zoom, dB or linear radial scale.
- **Polar cuts** — E-plane and H-plane, normalised to the peak.
- **SWR sweep** — impedance across a frequency band, with the SWR ≤ 2 bandwidth.
- **Presets** — dipole, inverted V, quarter- and five-eighth-wave verticals,
  inverted L, end-fed half wave, folded dipole, quad loop, delta loop, and a Yagi
  with a 2-to-10-element director stepper.
- **Current distribution** — |I| along each wire at the design frequency.
- **Share** — the whole design is encoded into the URL fragment, so a copied link
  reopens the same antenna. Nothing is stored server-side.
- **PNG** — save the 3D pattern as an image (2× on high-DPI screens).
- **Idle spin** — the 3D view turns slowly until you drag or zoom, and stays still
  for `prefers-reduced-motion` users.

Presets: half-wave dipole, quarter-wave vertical over ground, 3- and 5-element Yagi,
full-wave quad loop. Any edit turns the model into "custom wires".

## How it solves

A mixed-potential electric-field integral equation with a piecewise-linear (tent)
current basis and Galerkin testing, on a thin-wire reduced kernel:

```
Z_mn = j*w*mu * INT INT f_m.f_n * G  -  j/(w*eps) * INT INT (div f_m)(div f_n) * G
G    = exp(-j*k*R) / (4*pi*R),     R = sqrt(dx^2 + dy^2 + dz^2 + a^2)
```

Both terms are required: the vector-potential term alone gives the right pattern and a
badly wrong impedance. The radius `a` appears in `R` so the kernel stays finite when two
sources coincide.

The matrix is assembled with Gauss-Legendre quadrature on each segment. Where two
segments share a node the 1/R singularity sits on the integration interval, so the
panels are graded towards that corner and both integrands are evaluated at the same
points — the singular parts cancel between the two terms, which is why the diagonal is
finite without an explicit singularity extraction.

Feeding a node instead of a segment centre is what makes junctions and ground images
work: coincident nodes are welded, so wires that meet share current. Wires are
flipped automatically where needed so the current is continuous through a shared node,
and a node with three or more wires is rejected rather than silently mis-solved.
Free space ends carry no unknown, since the current there is zero.

## Accuracy

The checks in `test/` assert values that can be looked up elsewhere.

| Case | This code | Reference |
|---|---|---|
| Half-wave dipole, resonance (0.476 λ) | 72 Ω, X ≈ 0 | 73 Ω classical |
| Half-wave monopole over perfect ground | 43.2 + j23 Ω, 2.18 dBi | 36.5 + j21 Ω classical |
| Gain, half-wave dipole | 2.18 dBi | 2.15 dBi |
| Gain, quarter-wave vertical over ground | 2.18 dBi | 2.15 dBi |
| Gain, horizontal half-wave over ground | 5.4 dBi | ~4-8 dBi depending on height |
| Monopole vs dipole | Zin = dipole/2 | exact by image theory |
| 5-element Yagi | 51 + j2 Ω, 9.3 dBi | ~50 Ω, ~9.2 dBi for 0.2 λ spacing |
| Efficiency, lossless | 100 % | exact |
| Efficiency, lossy soil | ≤ 100 % | clamped, modelled via image reflection |

Convergence: the diagonal element is the slowest to settle. Doubling the segment count
on a dipole moves |Zin| by a few percent; segment lengths near λ/40 to λ/60 are a good
compromise between accuracy and the ~0.3 s solve.

## Limits

- **Straight wires only.** No arcs, no tapering, no dielectrics.
- **Ground types**: free space, perfect ground (image method, exact), and real ground
  (half-space with permittivity εr and conductivity σ, via the Fresnel reflection
  coefficient at each real/image segment pair's incidence angle). Named profiles for
  sea water, fresh water, average/poor soil and urban concrete.
- **No loss**: wire resistance and ground loss are zero, so efficiency always reads
  100 % for free space and perfect ground. Real ground loss is included through the
  reflection coefficient; it only shows in the efficiency figure when the ground is
  lossy, and is not yet a full Sommerfeld/near-field ground-loss implementation.
- **No junctions of three or more wires.** Two wires meeting at a point is handled; a
  T or Y junction needs a junction basis function and is rejected with a message.

## Layout

```
index.html        page structure
css/app.css       styling
js/solver.js      geometry, matrix assembly, LU solve, far field, SWR sweep
js/model.js       UI model -> solver input: ground images, feed nodes, port correction
js/presets.js     antenna geometries
js/permalink.js   design <-> URL fragment encoding
js/plots.js       canvas 2D polar and line charts
js/viewer.js      WebGL2 3D pattern viewer
js/app.js         UI wiring
test/             physics checks
serve.mjs         static file server for development
.github/workflows/pages.yml   deploy to GitHub Pages
```
