// Unfolding: hinge structure, per-face transforms, flat 2D net, overlap test.
import {
  sub, dot, cross, norm, scale,
  mat4Mul, mat4Apply, mat4RotateAboutLine, mat4FromRT, apply3, rotBetween,
} from './vec.js';
import { otherFace } from './mesh.js';

// Root the keep-tree at `root` and precompute hinge axes/angles.
export function buildUnfolding(mesh, keep, root) {
  const F = mesh.faces.length;
  const parent = new Int32Array(F).fill(-1);
  const parentEdge = new Int32Array(F).fill(-1);
  const depth = new Int32Array(F);
  const order = [root];
  const seen = new Uint8Array(F);
  seen[root] = 1;
  for (let i = 0; i < order.length; i++) {
    const f = order[i];
    for (const eid of mesh.faceEdges[f]) {
      if (!keep.has(eid)) continue;
      const g = otherFace(mesh.edges[eid], f);
      if (seen[g]) continue;
      seen[g] = 1;
      parent[g] = f;
      parentEdge[g] = eid;
      depth[g] = depth[f] + 1;
      order.push(g);
    }
  }
  if (order.length !== F) throw new Error('Keep edges do not form a spanning tree of the faces');

  const angle = new Float64Array(F);
  const hingeP = new Array(F);
  const hingeD = new Array(F);
  let maxDepth = 0;
  for (const f of order) {
    maxDepth = Math.max(maxDepth, depth[f]);
    if (f === root) continue;
    const e = mesh.edges[parentEdge[f]];
    const a = mesh.vertices[e.a], b = mesh.vertices[e.b];
    const d = norm(sub(b, a));
    const nf = mesh.normals[f], np = mesh.normals[parent[f]];
    const phi = Math.acos(Math.max(-1, Math.min(1, dot(nf, np))));
    const sgn = Math.sign(dot(d, cross(nf, np))) || 1;
    angle[f] = sgn * phi;
    hingeP[f] = a;
    hingeD[f] = d;
  }

  // Base placement: root face lies on the ground plane y = 0, outward normal pointing down.
  const R = rotBetween(mesh.normals[root], [0, -1, 0]);
  const c = apply3(R, mesh.centroids[root]);
  const base = mat4FromRT(R, scale(c, -1));

  return { root, parent, parentEdge, depth, order, angle, hingeP, hingeD, maxDepth, base, keep };
}

const smooth = (x) => x * x * (3 - 2 * x);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// Per-face unfolding amount s in [0,1] at global time t.
// mode: 'leaves' (deepest level first), 'root' (root's children first), 'all' (simultaneous)
export function faceAmounts(unf, t, mode) {
  const F = unf.depth.length;
  const s = new Float64Array(F);
  const L = Math.max(1, unf.maxDepth);
  for (let f = 0; f < F; f++) {
    if (f === unf.root) continue;
    if (mode === 'all') { s[f] = smooth(clamp01(t)); continue; }
    const k = unf.depth[f];
    const level = mode === 'leaves' ? L - k : k - 1;
    s[f] = smooth(clamp01(t * L - level));
  }
  return s;
}

export function faceTransforms(mesh, unf, s) {
  const W = new Array(mesh.faces.length);
  for (const f of unf.order) {
    if (f === unf.root) { W[f] = unf.base; continue; }
    const L = mat4RotateAboutLine(unf.hingeP[f], unf.hingeD[f], s[f] * unf.angle[f]);
    W[f] = mat4Mul(W[unf.parent[f]], L);
  }
  return W;
}

// Fully unfolded net in 2D. Coordinates are oriented so faces read
// counter-clockwise (the outside of the surface faces the viewer).
export function computeNet(mesh, unf) {
  const ones = new Float64Array(mesh.faces.length).fill(1);
  const W = faceTransforms(mesh, unf, ones);
  let polys = mesh.faces.map((f, fi) => f.map((vi) => {
    const p = mat4Apply(W[fi], mesh.vertices[vi]);
    return [p[0], p[2]];
  }));
  const area = signedArea(polys[unf.root]);
  if (area < 0) polys = polys.map((P) => P.map(([x, y]) => [x, -y]));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const P of polys) for (const [x, y] of P) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const centroids = polys.map((P) => {
    let x = 0, y = 0;
    for (const p of P) { x += p[0]; y += p[1]; }
    return [x / P.length, y / P.length];
  });
  return { polys, centroids, bounds: { minX, minY, maxX, maxY }, transforms: W };
}

export function signedArea(P) {
  let a = 0;
  for (let i = 0; i < P.length; i++) {
    const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

// Separating-axis test for convex polygons; touching (shared edge/vertex) is not overlap.
function convexOverlap(P, Q, eps) {
  for (const poly of [P, Q]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      let ax = -(y2 - y1), ay = x2 - x1;
      const l = Math.hypot(ax, ay);
      if (l < 1e-15) continue;
      ax /= l; ay /= l;
      let minP = Infinity, maxP = -Infinity, minQ = Infinity, maxQ = -Infinity;
      for (const [x, y] of P) { const d = x * ax + y * ay; minP = Math.min(minP, d); maxP = Math.max(maxP, d); }
      for (const [x, y] of Q) { const d = x * ax + y * ay; minQ = Math.min(minQ, d); maxQ = Math.max(maxQ, d); }
      if (Math.min(maxP, maxQ) - Math.max(minP, minQ) <= eps) return false;
    }
  }
  return true;
}

export function findOverlaps(polys, eps = 1e-6) {
  const boxes = polys.map((P) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of P) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
    return [a, b, c, d];
  });
  const pairs = [];
  const faces = new Set();
  for (let i = 0; i < polys.length; i++) {
    const A = boxes[i];
    for (let j = i + 1; j < polys.length; j++) {
      const B = boxes[j];
      if (A[2] < B[0] + eps || B[2] < A[0] + eps || A[3] < B[1] + eps || B[3] < A[1] + eps) continue;
      if (convexOverlap(polys[i], polys[j], eps)) { pairs.push([i, j]); faces.add(i); faces.add(j); }
    }
  }
  return { pairs, faces };
}
