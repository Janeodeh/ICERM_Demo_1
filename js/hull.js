// Brute-force 3D convex hull with coplanar-face merging.
// Fine for the point counts used here (<= ~130 points). Returns polygonal faces
// with vertices ordered counter-clockwise when viewed from outside.
import { sub, cross, dot, len, scale, norm, centroid } from './vec.js';

export function convexHull(points, relTol = 1e-6) {
  const n = points.length;
  let R = 0;
  for (const p of points) R = Math.max(R, len(p));
  const tol = relTol * Math.max(R, 1e-12);
  const faceMap = new Map();

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const pij = sub(points[j], points[i]);
      for (let k = j + 1; k < n; k++) {
        let nv = cross(pij, sub(points[k], points[i]));
        const L = len(nv);
        if (L < 1e-9 * R * R) continue; // collinear
        nv = scale(nv, 1 / L);
        let d = dot(nv, points[i]);
        let pos = false, neg = false;
        for (let m = 0; m < n; m++) {
          const s = dot(nv, points[m]) - d;
          if (s > tol) pos = true;
          else if (s < -tol) neg = true;
          if (pos && neg) break;
        }
        if (pos && neg) continue;
        if (pos) { nv = scale(nv, -1); d = -d; } // make the normal point outward
        const on = [];
        for (let m = 0; m < n; m++) if (Math.abs(dot(nv, points[m]) - d) <= tol) on.push(m);
        const key = on.join(',');
        if (!faceMap.has(key)) faceMap.set(key, { normal: nv, idx: on });
      }
    }
  }

  const used = new Map();
  const vertices = [];
  const faces = [];
  for (const { normal, idx } of faceMap.values()) {
    const pts = idx.map((i) => points[i]);
    const c = centroid(pts);
    const u = norm(sub(pts[0], c));
    const w = cross(normal, u);
    const ang = (i) => {
      const v = sub(points[i], c);
      return Math.atan2(dot(w, v), dot(u, v));
    };
    const sorted = idx.slice().sort((a, b) => ang(a) - ang(b));
    faces.push(sorted.map((i) => {
      if (!used.has(i)) { used.set(i, vertices.length); vertices.push(points[i].slice()); }
      return used.get(i);
    }));
  }
  return { vertices, faces };
}
