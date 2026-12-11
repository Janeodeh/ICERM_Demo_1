// Polyhedron topology: edges, face adjacency, normals, centroids.
import { sub, len, norm, centroid } from './vec.js';

export function buildMesh(poly) {
  const { vertices, faces } = poly;
  const normals = faces.map((f) => {
    const n = [0, 0, 0];
    for (let i = 0; i < f.length; i++) {
      const a = vertices[f[i]], b = vertices[f[(i + 1) % f.length]];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    return norm(n);
  });
  const centroids = faces.map((f) => centroid(f.map((i) => vertices[i])));

  const edges = [];
  const edgeMap = new Map();
  const faceEdges = faces.map(() => []);
  faces.forEach((f, fi) => {
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length];
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const key = lo + '_' + hi;
      let e = edgeMap.get(key);
      if (!e) {
        e = { id: edges.length, a: lo, b: hi, faces: [], length: len(sub(vertices[a], vertices[b])) };
        edges.push(e);
        edgeMap.set(key, e);
      }
      e.faces.push(fi);
      faceEdges[fi].push(e.id);
    }
  });
  for (const e of edges) {
    if (e.faces.length !== 2) throw new Error(`Edge ${e.a}-${e.b} has ${e.faces.length} faces`);
  }
  const vertexEdges = vertices.map(() => []);
  for (const e of edges) { vertexEdges[e.a].push(e.id); vertexEdges[e.b].push(e.id); }

  return { ...poly, normals, centroids, edges, faceEdges, vertexEdges };
}

export const otherFace = (e, f) => (e.faces[0] === f ? e.faces[1] : e.faces[0]);
export const otherVertex = (e, v) => (e.a === v ? e.b : e.a);
