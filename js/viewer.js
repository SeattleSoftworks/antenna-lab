// WebGL2 3D radiation pattern viewer. No dependencies.
// Mesh is built on the CPU from the pattern grid; drag to orbit, wheel to zoom.

const VS = `#version 300 es
in vec3 aPos;
in vec3 aNrm;
in vec3 aCol;
uniform mat4 uMVP;
uniform mat3 uN;
out vec3 vNrm;
out vec3 vCol;
void main() {
  vNrm = uN * aNrm;
  vCol = aCol;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec3 vNrm;
in vec3 vCol;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vNrm);
  vec3 l1 = normalize(vec3(0.45, 0.7, 0.6));
  vec3 l2 = normalize(vec3(-0.6, -0.3, 0.2));
  float d = max(dot(n, l1), 0.0) * 0.75 + max(dot(n, l2), 0.0) * 0.25;
  float rim = pow(1.0 - abs(n.z), 3.0) * 0.25;
  vec3 c = vCol * (0.28 + d) + rim;
  fragColor = vec4(c, 1.0);
}`;

function mat4Perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4Mul(a, b) {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
  return o;
}

function mat4LookAt(eye, target, up) {
  const zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let zl = Math.hypot(zx, zy, zz) || 1;
  const z = [zx / zl, zy / zl, zz / zl];
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
  let xl = Math.hypot(...x) || 1;
  x = x.map((v) => v / xl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
    -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]),
    -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1,
  ]);
}

// colour ramp for gain: blue -> cyan -> green -> yellow -> red
function ramp(t) {
  t = Math.min(1, Math.max(0, t));
  const stops = [
    [0.10, 0.18, 0.45], [0.10, 0.45, 0.75], [0.20, 0.78, 0.60],
    [0.72, 0.85, 0.30], [0.95, 0.62, 0.20], [0.90, 0.25, 0.22],
  ];
  const p = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), f = p - i;
  return [
    stops[i][0] + (stops[i + 1][0] - stops[i][0]) * f,
    stops[i][1] + (stops[i + 1][1] - stops[i][1]) * f,
    stops[i][2] + (stops[i + 1][2] - stops[i][2]) * f,
  ];
}

export function createViewer(canvas) {
  // preserveDrawingBuffer keeps the pattern readable for a PNG export
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;

  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const loc = {
    aPos: gl.getAttribLocation(prog, 'aPos'),
    aNrm: gl.getAttribLocation(prog, 'aNrm'),
    aCol: gl.getAttribLocation(prog, 'aCol'),
    uMVP: gl.getUniformLocation(prog, 'uMVP'),
    uN: gl.getUniformLocation(prog, 'uN'),
  };

  const vao = gl.createVertexArray();
  const bufPos = gl.createBuffer(), bufNrm = gl.createBuffer(), bufCol = gl.createBuffer(), bufIdx = gl.createBuffer();
  gl.bindVertexArray(vao);
  for (const [buf, location] of [[bufPos, loc.aPos], [bufNrm, loc.aNrm], [bufCol, loc.aCol]]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(null);

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);

  let count = 0;
  let az = 0.7, el = 0.35, dist = 3.2;
  let dragging = false, lastX = 0, lastY = 0;
  // a slow idle spin until the user takes the wheel; skipped for reduced-motion users
  let spin = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!count) return;

    const eye = [
      dist * Math.cos(el) * Math.cos(az),
      dist * Math.cos(el) * Math.sin(az),
      dist * Math.sin(el),
    ];
    const view = mat4LookAt(eye, [0, 0, 0], [0, 0, 1]);
    const proj = mat4Perspective(Math.PI / 4, w / h, 0.05, 100);
    const mvp = mat4Mul(proj, view);
    gl.uniformMatrix4fv(loc.uMVP, false, mvp);
    gl.uniformMatrix3fv(loc.uN, false, new Float32Array([
      view[0], view[1], view[2], view[4], view[5], view[6], view[8], view[9], view[10],
    ]));
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  }

  canvas.addEventListener('pointerdown', (e) => {
    spin = false;
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    az -= (e.clientX - lastX) * 0.01;
    el = Math.max(-1.5, Math.min(1.5, el + (e.clientY - lastY) * 0.01));
    lastX = e.clientX; lastY = e.clientY;
    draw();
  });
  canvas.addEventListener('pointerup', (e) => {
    dragging = false;
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    spin = false;
    dist = Math.max(1.4, Math.min(8, dist * (1 + Math.sign(e.deltaY) * 0.1)));
    draw();
  }, { passive: false });

  new ResizeObserver(draw).observe(canvas);

  (function idleSpin() {
    if (!spin) return;
    requestAnimationFrame(idleSpin);
    az += 0.004;
    draw();
  })();

  return {
    /** pattern: {nt, np, u, umax}; opts.linear = draw linear amplitude, opts.upperOnly */
    setPattern(pat, opts = {}) {
      const { nt, np, u, umax } = pat;
      const nv = nt * np;
      const pos = new Float32Array(nv * 3);
      const nrm = new Float32Array(nv * 3);
      const col = new Float32Array(nv * 3);
      const floorDb = -30;

      for (let it = 0; it < nt; it++) {
        const th = Math.PI * it / (nt - 1), st = Math.sin(th), ct = Math.cos(th);
        for (let ip = 0; ip < np; ip++) {
          const ph = 2 * Math.PI * ip / np;
          const v = u[it * np + ip];
          const lin = umax > 0 ? Math.sqrt(v / umax) : 0;
          const db = lin > 1e-6 ? 20 * Math.log10(lin) : floorDb;
          const r = opts.linear ? lin : Math.max(0, 1 + db / 40);
          const i3 = (it * np + ip) * 3;
          const dx = st * Math.cos(ph), dy = st * Math.sin(ph), dz = ct;
          pos[i3] = dx * r; pos[i3 + 1] = dy * r; pos[i3 + 2] = dz * r;
          nrm[i3] = dx; nrm[i3 + 1] = dy; nrm[i3 + 2] = dz;
          const c = ramp(1 + Math.max(floorDb, db) / 30);
          col[i3] = c[0]; col[i3 + 1] = c[1]; col[i3 + 2] = c[2];
        }
      }

      const idx = new Uint32Array((nt - 1) * np * 6);
      let k = 0;
      for (let it = 0; it < nt - 1; it++) {
        for (let ip = 0; ip < np; ip++) {
          const a = it * np + ip, b = it * np + ((ip + 1) % np);
          const c = (it + 1) * np + ip, d = (it + 1) * np + ((ip + 1) % np);
          idx[k++] = a; idx[k++] = c; idx[k++] = b;
          idx[k++] = b; idx[k++] = c; idx[k++] = d;
        }
      }
      count = idx.length;

      gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufNrm); gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bufCol); gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

      // keep the element buffer bound to the VAO
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
      gl.bindVertexArray(null);

      draw();
    },
    draw,
  };
}
