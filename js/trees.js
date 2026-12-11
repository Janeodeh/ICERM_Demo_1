// Spanning-tree methods. Every method returns the set of KEEP (hinge) edge ids.
// Keep-tree methods build a spanning tree of the dual graph (faces) directly;
// cut-tree methods build a spanning tree of the vertex/edge graph, whose
// complement is the keep-tree (for a convex polyhedron).
//
// To add a method: add an entry with { label, kind, usesC, build }.
import { dot, sub, add, scale, norm } from './vec.js';
import { mulberry32, shuffle } from './rng.js';
import { otherFace, otherVertex } from './mesh.js';

export const METHODS = {
  bfs: {
    label: 'BFS',
    kind: 'keep',
    usesC: false,
    description: 'Breadth-first search on the dual graph from the root face. Keep-tree.',
    build: (mesh, { root, seed }) => dualSearch(mesh, root, seed, 'bfs'),
  },
  dfs: {
    label: 'DFS',
    kind: 'keep',
    usesC: false,
    description: 'Depth-first search on the dual graph from the root face. Keep-tree.',
    build: (mesh, { root, seed }) => dualSearch(mesh, root, seed, 'dfs'),
  },
  steepest: {
    label: 'Steepest edge',
    kind: 'cut',
    usesC: true,
    description: 'Each vertex (except the top one in direction c) cuts its steepest upward edge. Cut-tree.',
    build: (mesh, { c }) => complement(mesh, steepestEdgeCut(mesh, c)),
  },
  flat: {
    label: 'Flat spanning tree',
    kind: 'cut',
    usesC: true,
    description: 'Minimum spanning tree of the edge graph weighted by |c·e|/|e|: cuts along the edges most orthogonal to c. Cut-tree.',
    build: (mesh, { c, seed }) => complement(mesh, flatSpanningCut(mesh, c, seed)),
  },
};

function complement(mesh, cut) {
  const keep = new Set();
  for (const e of mesh.edges) if (!cut.has(e.id)) keep.add(e.id);
  return keep;
}

function dualSearch(mesh, root, seed, mode) {
  const rnd = mulberry32(seed);
  const F = mesh.faces.length;
  const visited = new Uint8Array(F);
  const keep = new Set();
  const nbrs = (f) => shuffle(mesh.faceEdges[f].slice(), rnd);
  visited[root] = 1;
  if (mode === 'bfs') {
    const q = [root];
    for (let qi = 0; qi < q.length; qi++) {
      const f = q[qi];
      for (const eid of nbrs(f)) {
        const g = otherFace(mesh.edges[eid], f);
        if (!visited[g]) { visited[g] = 1; keep.add(eid); q.push(g); }
      }
    }
  } else {
    const stack = [[root, nbrs(root)]];
    while (stack.length) {
      const [f, list] = stack[stack.length - 1];
      if (!list.length) { stack.pop(); continue; }
      const eid = list.pop();
      const g = otherFace(mesh.edges[eid], f);
      if (!visited[g]) { visited[g] = 1; keep.add(eid); stack.push([g, nbrs(g)]); }
    }
  }
  return keep;
}

// Tiny fixed perturbation so that hand-typed directions like (0,0,1) don't produce ties.
const JITTER = norm([0.3183, 0.5772, 0.7071]);
const perturb = (c, eps) => norm(add(norm(c), scale(JITTER, eps)));

export function steepestEdgeCut(mesh, c) {
  const V = mesh.vertices;
  for (let attempt = 0; attempt < 6; attempt++) {
    const cc = perturb(c, 1e-9 * 100 ** attempt);
    const h = V.map((v) => dot(cc, v));
    let top = 0;
    for (let i = 1; i < V.length; i++) if (h[i] > h[top]) top = i;
    const cut = new Set();
    let ok = true;
    for (let v = 0; v < V.length && ok; v++) {
      if (v === top) continue;
      let best = -Infinity, bestE = -1;
      for (const eid of mesh.vertexEdges[v]) {
        const e = mesh.edges[eid];
        const u = otherVertex(e, v);
        if (h[u] <= h[v]) continue;
        const slope = (h[u] - h[v]) / e.length;
        if (slope > best) { best = slope; bestE = eid; }
      }
      if (bestE < 0) ok = false;
      else cut.add(bestE);
    }
    if (ok) return cut;
  }
  throw new Error('Steepest edge: could not build a cut tree');
}

export function flatSpanningCut(mesh, c, seed) {
  const cc = perturb(c, 1e-9);
  const rnd = mulberry32(seed ^ 0x5bd1e995);
  const V = mesh.vertices;
  const w = mesh.edges.map((e) => ({
    id: e.id,
    w: Math.abs(dot(cc, sub(V[e.b], V[e.a]))) / e.length + rnd() * 1e-12,
  }));
  w.sort((a, b) => a.w - b.w);
  const parent = V.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const cut = new Set();
  for (const { id } of w) {
    const e = mesh.edges[id];
    const ra = find(e.a), rb = find(e.b);
    if (ra !== rb) { parent[ra] = rb; cut.add(id); }
  }
  return cut;
}

export function buildKeepTree(mesh, method, params) {
  return METHODS[method].build(mesh, params);
}
