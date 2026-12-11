// Plain-WebGL 3D view with a free-rotating trackball camera.
import {
  sub, add, scale, dot, cross, norm, len, centroid,
  mat4Mul, mat4Apply, mat4ApplyDir, mat4FromRT, rot3, apply3, mul3,
} from './vec.js';
import { faceAmounts, faceTransforms } from './unfold.js';
import { COLORS, faceRGB } from './colors.js';

const VS = `
attribute vec3 aPos; attribute vec3 aNrm; attribute vec4 aCol;
uniform mat4 uMVP;
varying vec3 vN; varying vec4 vC;
void main() { vN = aNrm; vC = aCol; gl_Position = uMVP * vec4(aPos, 1.0); }`;

const FS = `
precision mediump float;
varying vec3 vN; varying vec4 vC;
uniform vec3 uL;
void main() {
  vec3 n = normalize(vN);
  float inside = gl_FrontFacing ? 1.0 : 0.82;
  if (!gl_FrontFacing) n = -n;
  float d = max(dot(n, uL), 0.0);
  vec3 lit = vC.rgb * (0.62 + 0.48 * d) * inside + vec3(0.08) * pow(d, 12.0);
  gl_FragColor = vec4(mix(vC.rgb, lit, vC.a), 1.0);
}`;

const transpose3 = (R) => [[R[0][0], R[1][0], R[2][0]], [R[0][1], R[1][1], R[2][1]], [R[0][2], R[1][2], R[2][2]]];

function orthonormalize(R) {
  const x = norm(R[0]);
  const y = norm(sub(R[1], scale(x, dot(x, R[1]))));
  const z = cross(x, y);
  return [x, y, z];
}

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}

export class View3D {
  constructor(canvas, { onPick } = {}) {
    this.canvas = canvas;
    this.onPick = onPick;
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.prog = this._program(VS, FS);
    this.loc = {
      aPos: gl.getAttribLocation(this.prog, 'aPos'),
      aNrm: gl.getAttribLocation(this.prog, 'aNrm'),
      aCol: gl.getAttribLocation(this.prog, 'aCol'),
      uMVP: gl.getUniformLocation(this.prog, 'uMVP'),
      uL: gl.getUniformLocation(this.prog, 'uL'),
    };
    this.buf = { pos: gl.createBuffer(), nrm: gl.createBuffer(), col: gl.createBuffer() };
    this.gridBuf = { pos: gl.createBuffer(), nrm: gl.createBuffer(), col: gl.createBuffer(), n: 0 };

    this.fov = (38 * Math.PI) / 180;
    this.R = mul3(rot3([1, 0, 0], 0.55), rot3([0, 1, 0], -0.5));
    this.target = [0, 0, 0];
    this.dist = 4;
    this.t = 0;
    this.mode = 'leaves';
    this._dirty = true;

    this._initInput();
    new ResizeObserver(() => this._resize()).observe(canvas);
    this._resize();
    const loop = () => { if (this._dirty) { this._dirty = false; this._draw(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  _program(vs, fs) {
    const gl = this.gl;
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.requestRender();
  }

  requestRender() { this._dirty = true; }

  // ---------- geometry ----------
  setData(mesh, unf, overlapFaces, opts) {
    this.mesh = mesh; this.unf = unf; this.overlapFaces = overlapFaces; this.opts = opts;
    const V = mesh.vertices;
    const lens = mesh.edges.map((e) => e.length).sort((a, b) => a - b);
    const w = Math.min(0.03, 0.075 * lens[Math.floor(lens.length / 2)]);
    const eps = 0.002;

    const P = [], N = [], C = [], F = [];
    const push = (p, n, c, lit, f) => { P.push(p); N.push(n); C.push([...c, lit]); F.push(f); };
    const tri = (a, b, c, n, col, lit, f) => { push(a, n, col, lit, f); push(b, n, col, lit, f); push(c, n, col, lit, f); };
    // quad on both sides of a face (offset along +/- normal)
    const quad2 = (a, b, c, d, n, col, f, off) => {
      for (const sgn of [1, -1]) {
        const o = scale(n, sgn * off);
        const [A, B, Cc, D] = [a, b, c, d].map((p) => add(p, o));
        if (sgn > 0) { tri(A, B, Cc, n, col, 0, f); tri(A, Cc, D, n, col, 0, f); }
        else { tri(A, Cc, B, n, col, 0, f); tri(A, D, Cc, n, col, 0, f); }
      }
    };
    const ribbon = (p, q, n, width, col, f, off) => {
      const side = scale(norm(cross(n, sub(q, p))), width / 2);
      quad2(sub(p, side), sub(q, side), add(q, side), add(p, side), n, col, f, off);
    };

    mesh.faces.forEach((face, fi) => {
      const n = mesh.normals[fi];
      const pts = face.map((i) => V[i]);
      const col = faceRGB(fi, unf, opts, overlapFaces);
      for (let i = 1; i < pts.length - 1; i++) tri(pts[0], pts[i], pts[i + 1], n, col, 1, fi);
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const eid = mesh.faceEdges[fi][i];
        const isCut = !unf.keep.has(eid);
        const inward = norm(cross(n, sub(b, a)));
        if (isCut && opts.showCut) {
          quad2(a, b, add(b, scale(inward, w)), add(a, scale(inward, w)), n, COLORS.cut, fi, eps);
        } else {
          const ww = w * 0.35;
          quad2(a, b, add(b, scale(inward, ww)), add(a, scale(inward, ww)), n, COLORS.hinge, fi, eps);
        }
      });
      if (opts.showTree && fi !== unf.root) {
        const e = mesh.edges[unf.parentEdge[fi]];
        const mid = scale(add(V[e.a], V[e.b]), 0.5);
        const p = unf.parent[fi];
        ribbon(mesh.centroids[fi], mid, n, w * 0.55, COLORS.tree, fi, eps * 2);
        ribbon(mesh.centroids[p], mid, mesh.normals[p], w * 0.55, COLORS.tree, p, eps * 2);
      }
    });
    this.local = { P, N, F, count: P.length };
    this.posW = new Float32Array(P.length * 3);
    this.nrmW = new Float32Array(P.length * 3);
    const col = new Float32Array(C.length * 4);
    C.forEach((c, i) => col.set(c, i * 4));
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.col);
    gl.bufferData(gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
    this._updatePose();
  }

  setPose(t, mode) {
    this.t = t; this.mode = mode;
    this._updatePose();
  }

  _updatePose() {
    if (!this.mesh) return;
    const s = faceAmounts(this.unf, this.t, this.mode);
    const W = faceTransforms(this.mesh, this.unf, s);
    this.W = W;
    const { P, N, F, count } = this.local;
    for (let i = 0; i < count; i++) {
      const m = W[F[i]];
      const p = mat4Apply(m, P[i]);
      const n = mat4ApplyDir(m, N[i]);
      this.posW[i * 3] = p[0]; this.posW[i * 3 + 1] = p[1]; this.posW[i * 3 + 2] = p[2];
      this.nrmW[i * 3] = n[0]; this.nrmW[i * 3 + 1] = n[1]; this.nrmW[i * 3 + 2] = n[2];
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.pos);
    gl.bufferData(gl.ARRAY_BUFFER, this.posW, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.nrm);
    gl.bufferData(gl.ARRAY_BUFFER, this.nrmW, gl.DYNAMIC_DRAW);
    this.requestRender();
  }

  // Fit the camera to the folded solid and the flat net.
  frame({ resetRotation = false } = {}) {
    if (!this.mesh) return;
    if (resetRotation) this.R = mul3(rot3([1, 0, 0], 0.55), rot3([0, 1, 0], -0.5));
    const pts = [];
    const F = this.mesh.faces.length;
    for (const amount of [0, 1]) {
      const W = faceTransforms(this.mesh, this.unf, new Float64Array(F).fill(amount));
      this.mesh.faces.forEach((f, fi) => f.forEach((vi) => pts.push(mat4Apply(W[fi], this.mesh.vertices[vi]))));
    }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    this.target = scale(add(lo, hi), 0.5);
    const r = Math.max(...pts.map((p) => len(sub(p, this.target))));
    const aspect = this.canvas.width / this.canvas.height || 1;
    const half = Math.min(this.fov / 2, Math.atan(Math.tan(this.fov / 2) * aspect));
    this.dist = (r / Math.sin(half)) * 1.02;
    this._buildGrid(Math.max(hi[0] - lo[0], hi[2] - lo[2]) * 0.75 + 0.5);
    this.requestRender();
  }

  _buildGrid(size) {
    const step = Math.pow(10, Math.floor(Math.log10(size / 4)));
    const n = Math.ceil(size / step);
    const P = [], C = [], N = [];
    const cx = Math.round(this.target[0] / step) * step, cz = Math.round(this.target[2] / step) * step;
    for (let i = -n; i <= n; i++) {
      P.push(cx + i * step, -0.001, cz - n * step, cx + i * step, -0.001, cz + n * step);
      P.push(cx - n * step, -0.001, cz + i * step, cx + n * step, -0.001, cz + i * step);
      for (let k = 0; k < 4; k++) { C.push(...COLORS.grid, 0); N.push(0, 1, 0); }
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf.pos); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf.nrm); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(N), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf.col); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(C), gl.STATIC_DRAW);
    this.gridBuf.n = P.length / 3;
  }

  _viewMatrix() {
    const t = add(scale(apply3(this.R, this.target), -1), [0, 0, -this.dist]);
    return mat4FromRT(this.R, t);
  }

  _draw() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.059, 0.071, 0.094, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.mesh) return;
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    const aspect = this.canvas.width / this.canvas.height;
    const proj = perspective(this.fov, aspect, this.dist * 0.02, this.dist * 20);
    gl.uniformMatrix4fv(this.loc.uMVP, false, new Float32Array(mat4Mul(proj, this._viewMatrix())));
    const lightView = norm([-0.35, 0.55, 0.75]);
    gl.uniform3fv(this.loc.uL, new Float32Array(apply3(transpose3(this.R), lightView)));

    const bind = (b) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.pos); gl.enableVertexAttribArray(this.loc.aPos); gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.nrm); gl.enableVertexAttribArray(this.loc.aNrm); gl.vertexAttribPointer(this.loc.aNrm, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.col); gl.enableVertexAttribArray(this.loc.aCol); gl.vertexAttribPointer(this.loc.aCol, 4, gl.FLOAT, false, 0, 0);
    };
    if (this.gridBuf.n) { bind(this.gridBuf); gl.drawArrays(gl.LINES, 0, this.gridBuf.n); }
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    bind(this.buf);
    gl.drawArrays(gl.TRIANGLES, 0, this.local.count);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // ---------- picking ----------
  pick(clientX, clientY) {
    if (!this.mesh) return -1;
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const tf = Math.tan(this.fov / 2);
    const Rt = transpose3(this.R);
    const dir = norm(apply3(Rt, [nx * tf * (rect.width / rect.height), ny * tf, -1]));
    const origin = add(this.target, apply3(Rt, [0, 0, this.dist]));
    let best = Infinity, bestF = -1;
    this.mesh.faces.forEach((face, fi) => {
      const pts = face.map((vi) => mat4Apply(this.W[fi], this.mesh.vertices[vi]));
      const n = norm(mat4ApplyDir(this.W[fi], this.mesh.normals[fi]));
      const denom = dot(n, dir);
      if (Math.abs(denom) < 1e-9) return;
      const t = dot(n, sub(pts[0], origin)) / denom;
      if (t <= 0 || t >= best) return;
      const hit = add(origin, scale(dir, t));
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if (dot(cross(sub(b, a), sub(hit, a)), n) < -1e-9) return;
      }
      best = t; bestF = fi;
    });
    return bestF;
  }

  // ---------- trackball input ----------
  resetView() { this.frame({ resetRotation: true }); }

  _initInput() {
    const c = this.canvas;
    const pointers = new Map();
    let downInfo = null;
    let pinch = null;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
      if (pointers.size === 1) downInfo = { x: e.clientX, y: e.clientY, time: performance.now(), moved: 0 };
      else { downInfo = null; pinch = this._pinchState(pointers); }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (downInfo) downInfo.moved += Math.abs(dx) + Math.abs(dy);
      if (pointers.size === 1) {
        if (p.button === 2 || p.button === 1 || p.shift || e.shiftKey) this._pan(dx, dy);
        else this._rotate(dx, dy);
      } else if (pointers.size === 2 && pinch) {
        const now = this._pinchState(pointers);
        this.dist *= pinch.d / Math.max(now.d, 1);
        this._pan(now.cx - pinch.cx, now.cy - pinch.cy);
        pinch = now;
      }
      this.requestRender();
    });
    const end = (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (downInfo && pointers.size === 0 && downInfo.moved < 5 && performance.now() - downInfo.time < 600 && e.type === 'pointerup') {
        const f = this.pick(e.clientX, e.clientY);
        if (f >= 0 && this.onPick) this.onPick(f);
      }
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) downInfo = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.dist *= Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      this.dist = Math.max(0.2, Math.min(200, this.dist));
      this.requestRender();
    }, { passive: false });
  }

  _pinchState(pointers) {
    const [a, b] = [...pointers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  _rotate(dx, dy) {
    const m = Math.hypot(dx, dy);
    if (m < 1e-6) return;
    const R = rot3([dy / m, dx / m, 0], m * 0.008);
    this.R = orthonormalize(mul3(R, this.R));
  }

  _pan(dx, dy) {
    const h = this.canvas.clientHeight || 1;
    const k = (2 * this.dist * Math.tan(this.fov / 2)) / h;
    const move = apply3(transpose3(this.R), [-dx * k, dy * k, 0]);
    this.target = add(this.target, move);
  }
}
