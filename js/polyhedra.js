// Catalog of convex polyhedra. Every solid is produced as a point set and run
// through the convex hull, so faces/orientation are always consistent.
import { convexHull } from './hull.js';
import { sub, dot, len, scale, norm, centroid, rot3, apply3, mul3, rotBetween } from './vec.js';
import { mulberry32, randomUnitVector } from './rng.js';

const PHI = (1 + Math.sqrt(5)) / 2;
const S2 = Math.SQRT2;

// ---------- point-set helpers ----------
function signsOf(v) {
  let out = [[]];
  for (const x of v) {
    const nx = [];
    for (const o of out) {
      if (x === 0) nx.push([...o, 0]);
      else { nx.push([...o, x]); nx.push([...o, -x]); }
    }
    out = nx;
  }
  return out;
}
const cyc = (v) => [[v[0], v[1], v[2]], [v[1], v[2], v[0]], [v[2], v[0], v[1]]];
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const allPerm = (v) => PERMS.map((p) => p.map((i) => v[i]));
function uniq(points) {
  const seen = new Map();
  for (const p of points) {
    const key = p.map((x) => (Math.abs(x) < 1e-9 ? 0 : x).toFixed(6)).join(',');
    if (!seen.has(key)) seen.set(key, p);
  }
  return [...seen.values()];
}
const evenPS = (...vs) => uniq(vs.flatMap((v) => cyc(v).flatMap(signsOf)));
const allPS = (...vs) => uniq(vs.flatMap((v) => allPerm(v).flatMap(signsOf)));
const evenNeg = (pts) => pts.filter((p) => p.filter((x) => x < 0).length % 2 === 0);

// ---------- rotation groups and snubs ----------
function rotationGroup(gens) {
  const key = (M) => M.flat().map((x) => Math.round(x * 1e5) || 0).join(',');
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const group = new Map([[key(I), I]]);
  const queue = [I];
  while (queue.length) {
    const A = queue.pop();
    for (const g of gens) {
      const B = mul3(g, A);
      const k = key(B);
      if (!group.has(k)) { group.set(k, B); queue.push(B); }
    }
  }
  return [...group.values()];
}
const CYCLIC = [[0, 0, 1], [1, 0, 0], [0, 1, 0]]; // 120 deg about (1,1,1)
const octaGroup = () => rotationGroup([rot3([0, 0, 1], Math.PI / 2), CYCLIC]);
const icosaGroup = () => rotationGroup([rot3(norm([0, 1, PHI]), (2 * Math.PI) / 5), CYCLIC]);

// Nelder-Mead minimisation in 2D
function nelderMead(f, x0, step = 0.3, iters = 400) {
  let simplex = [x0, [x0[0] + step, x0[1]], [x0[0], x0[1] + step]].map((x) => ({ x, v: f(x) }));
  for (let it = 0; it < iters; it++) {
    simplex.sort((a, b) => a.v - b.v);
    const [b, g, w] = simplex;
    const c = [(b.x[0] + g.x[0]) / 2, (b.x[1] + g.x[1]) / 2];
    const at = (t) => [c[0] + t * (w.x[0] - c[0]), c[1] + t * (w.x[1] - c[1])];
    const r = { x: at(-1) }; r.v = f(r.x);
    if (r.v < b.v) {
      const e = { x: at(-2) }; e.v = f(e.x);
      simplex[2] = e.v < r.v ? e : r;
    } else if (r.v < g.v) {
      simplex[2] = r;
    } else {
      const k = { x: at(0.5) }; k.v = f(k.x);
      if (k.v < w.v) simplex[2] = k;
      else simplex = simplex.map((s, i) => (i === 0 ? s : (() => {
        const x = [(s.x[0] + b.x[0]) / 2, (s.x[1] + b.x[1]) / 2];
        return { x, v: f(x) };
      })()));
    }
  }
  simplex.sort((a, b) => a.v - b.v);
  return simplex[0];
}

// Snub = orbit of one point under a chiral rotation group, chosen so that the
// five nearest images of the point are equidistant (vertex figure 3.3.3.3.n).
function snub(G) {
  const sph = (a) => [Math.sin(a[0]) * Math.cos(a[1]), Math.sin(a[0]) * Math.sin(a[1]), Math.cos(a[0])];
  const f = (a) => {
    const p = sph(a);
    const d = G.map((R) => len(sub(apply3(R, p), p))).sort((x, y) => x - y);
    if (d[1] < 1e-3) return 1e9;
    return (d[5] - d[1]) / d[1];
  };
  const rnd = mulberry32(12345);
  let best = null;
  for (let s = 0; s < 30 && !(best && best.v < 1e-12); s++) {
    let r = nelderMead(f, [rnd() * Math.PI, rnd() * 2 * Math.PI]);
    r = nelderMead(f, r.x, 0.01, 400);
    r = nelderMead(f, r.x, 1e-4, 400);
    if (!best || r.v < best.v) best = r;
  }
  const p = sph(best.x);
  return uniq(G.map((R) => apply3(R, p)));
}

// ---------- rings (prisms, pyramids, cupolae, ...) ----------
const circR = (n) => 1 / (2 * Math.sin(Math.PI / n)); // circumradius, unit edge
function ring(n, z, phase = 0, R = circR(n)) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (2 * Math.PI * i) / n;
    out.push([R * Math.cos(a), R * Math.sin(a), z]);
  }
  return out;
}
const apexH = (n) => Math.sqrt(1 - circR(n) ** 2);
function antiprismH(n) {
  const c = 2 * circR(n) * Math.sin(Math.PI / (2 * n));
  return Math.sqrt(1 - c * c);
}
function cupolaH(n) {
  const R1 = circR(n), R2 = circR(2 * n), a = Math.PI / (2 * n);
  const dx = R2 * Math.cos(a) - R1, dy = R2 * Math.sin(a);
  return Math.sqrt(1 - dx * dx - dy * dy);
}
// top n-gon of a cupola sitting on a 2n-gon at z=z0 (2n-gon phase pi/(2n))
const cupolaTop = (n, z0, dir = 1, extraPhase = 0) => ring(n, z0 + dir * cupolaH(n), extraPhase);
const cupolaBase = (n, z) => ring(2 * n, z, Math.PI / (2 * n));

// Align a face-normal direction with +z and return the rotated points.
function alignToZ(points, n) {
  const R = rotBetween(norm(n), [0, 0, 1]);
  return points.map((p) => apply3(R, p));
}
function faceNormalWithSides(points, sides) {
  const { vertices, faces } = convexHull(points);
  const f = faces.find((f) => f.length === sides);
  return centroid(f.map((i) => vertices[i]));
}
function zLevels(points) {
  const zs = [...new Set(points.map((p) => p[2].toFixed(5)))].map(Number).sort((a, b) => b - a);
  return zs;
}

// ---------- base solids ----------
const P = {
  tetrahedron: () => evenNeg(signsOf([1, 1, 1])),
  cube: () => signsOf([1, 1, 1]),
  octahedron: () => allPS([1, 0, 0]),
  dodecahedron: () => uniq([...signsOf([1, 1, 1]), ...evenPS([0, 1 / PHI, PHI])]),
  icosahedron: () => evenPS([0, 1, PHI]),

  truncated_tetrahedron: () => evenNeg(allPS([3, 1, 1])),
  cuboctahedron: () => allPS([1, 1, 0]),
  truncated_cube: () => allPS([S2 - 1, 1, 1]),
  truncated_octahedron: () => allPS([0, 1, 2]),
  rhombicuboctahedron: () => allPS([1, 1, 1 + S2]),
  truncated_cuboctahedron: () => allPS([1, 1 + S2, 1 + 2 * S2]),
  snub_cube: () => snub(octaGroup()),
  icosidodecahedron: () => evenPS([0, 0, PHI], [0.5, PHI / 2, (PHI * PHI) / 2]),
  truncated_dodecahedron: () => evenPS([0, 1 / PHI, 2 + PHI], [1 / PHI, PHI, 2 * PHI], [PHI, 2, PHI + 1]),
  truncated_icosahedron: () => evenPS([0, 1, 3 * PHI], [1, 2 + PHI, 2 * PHI], [PHI, 2, PHI ** 3]),
  rhombicosidodecahedron: () => evenPS([1, 1, PHI ** 3], [PHI ** 2, PHI, 2 * PHI], [2 + PHI, 0, PHI ** 2]),
  truncated_icosidodecahedron: () => evenPS(
    [1 / PHI, 1 / PHI, 3 + PHI], [2 / PHI, PHI, 1 + 2 * PHI], [1 / PHI, PHI ** 2, -1 + 3 * PHI],
    [2 * PHI - 1, 2, 2 + PHI], [PHI, 3, 2 * PHI]),
  snub_dodecahedron: () => snub(icosaGroup()),
};

const prism = (n) => () => [...ring(n, 0.5), ...ring(n, -0.5)];
const antiprism = (n) => () => {
  const h = antiprismH(n);
  return [...ring(n, h / 2), ...ring(n, -h / 2, Math.PI / n)];
};

const J = {
  square_pyramid: () => [...ring(4, 0), [0, 0, apexH(4)]],
  pentagonal_pyramid: () => [...ring(5, 0), [0, 0, apexH(5)]],
  triangular_cupola: () => [...cupolaBase(3, 0), ...cupolaTop(3, 0)],
  square_cupola: () => [...cupolaBase(4, 0), ...cupolaTop(4, 0)],
  pentagonal_cupola: () => [...cupolaBase(5, 0), ...cupolaTop(5, 0)],
  pentagonal_rotunda: () => {
    const pts = P.icosidodecahedron();
    const r = alignToZ(pts, faceNormalWithSides(pts, 5));
    return r.filter((p) => p[2] >= -1e-6);
  },
  elongated_square_pyramid: () => [...prism(4)(), [0, 0, 0.5 + apexH(4)]],
  triangular_bipyramid: () => [...ring(3, 0), [0, 0, apexH(3)], [0, 0, -apexH(3)]],
  pentagonal_bipyramid: () => [...ring(5, 0), [0, 0, apexH(5)], [0, 0, -apexH(5)]],
  elongated_square_bipyramid: () => [...prism(4)(), [0, 0, 0.5 + apexH(4)], [0, 0, -0.5 - apexH(4)]],
  gyroelongated_square_bipyramid: () => {
    const h = antiprismH(4) / 2 + apexH(4);
    return [...antiprism(4)(), [0, 0, h], [0, 0, -h]];
  },
  triangular_orthobicupola: () => [...cupolaBase(3, 0), ...cupolaTop(3, 0), ...cupolaTop(3, 0, -1)],
  square_orthobicupola: () => [...cupolaBase(4, 0), ...cupolaTop(4, 0), ...cupolaTop(4, 0, -1)],
  square_gyrobicupola: () => [...cupolaBase(4, 0), ...cupolaTop(4, 0), ...cupolaTop(4, 0, -1, Math.PI / 4)],
  pentagonal_orthobirotunda: () => {
    const top = J.pentagonal_rotunda();
    return uniq([...top, ...top.map(([x, y, z]) => [x, y, -z])]);
  },
  elongated_square_gyrobicupola: () => [
    ...cupolaBase(4, 0.5), ...cupolaBase(4, -0.5),
    ...cupolaTop(4, 0.5), ...cupolaTop(4, -0.5, -1, Math.PI / 4)],
  gyrate_rhombicosidodecahedron: () => {
    const pts = P.rhombicosidodecahedron();
    const r = alignToZ(pts, faceNormalWithSides(pts, 5));
    const zTop = zLevels(r)[0];
    const Rz = rot3([0, 0, 1], Math.PI / 5);
    return r.map((p) => (Math.abs(p[2] - zTop) < 1e-5 ? apply3(Rz, p) : p));
  },
};

// ---------- catalog ----------
const names = (s) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export const CATALOG = [
  { group: 'Platonic', items: ['tetrahedron', 'cube', 'octahedron', 'dodecahedron', 'icosahedron'].map((k) => ({ key: k, make: P[k] })) },
  { group: 'Archimedean', items: [
    'truncated_tetrahedron', 'cuboctahedron', 'truncated_cube', 'truncated_octahedron',
    'rhombicuboctahedron', 'truncated_cuboctahedron', 'snub_cube', 'icosidodecahedron',
    'truncated_dodecahedron', 'truncated_icosahedron', 'rhombicosidodecahedron',
    'truncated_icosidodecahedron', 'snub_dodecahedron'].map((k) => ({ key: k, make: P[k] })) },
  { group: 'Catalan', items: [
    ['triakis_tetrahedron', 'truncated_tetrahedron'],
    ['rhombic_dodecahedron', 'cuboctahedron'],
    ['triakis_octahedron', 'truncated_cube'],
    ['tetrakis_hexahedron', 'truncated_octahedron'],
    ['deltoidal_icositetrahedron', 'rhombicuboctahedron'],
    ['disdyakis_dodecahedron', 'truncated_cuboctahedron'],
    ['pentagonal_icositetrahedron', 'snub_cube'],
    ['rhombic_triacontahedron', 'icosidodecahedron'],
    ['triakis_icosahedron', 'truncated_dodecahedron'],
    ['pentakis_dodecahedron', 'truncated_icosahedron'],
    ['deltoidal_hexecontahedron', 'rhombicosidodecahedron'],
    ['disdyakis_triacontahedron', 'truncated_icosidodecahedron'],
    ['pentagonal_hexecontahedron', 'snub_dodecahedron'],
  ].map(([k, d]) => ({ key: k, dualOf: d })) },
  { group: 'Prisms & antiprisms', items: [
    ...[3, 5, 6, 8, 10].map((n) => ({ key: `prism_${n}`, name: `${['', '', '', 'Triangular', '', 'Pentagonal', 'Hexagonal', '', 'Octagonal', '', 'Decagonal'][n]} prism`, make: prism(n) })),
    ...[4, 5, 6, 8, 10].map((n) => ({ key: `antiprism_${n}`, name: `${['', '', '', '', 'Square', 'Pentagonal', 'Hexagonal', '', 'Octagonal', '', 'Decagonal'][n]} antiprism`, make: antiprism(n) })),
  ] },
  { group: 'Johnson', items: [
    ['square_pyramid', 'J1'], ['pentagonal_pyramid', 'J2'], ['triangular_cupola', 'J3'],
    ['square_cupola', 'J4'], ['pentagonal_cupola', 'J5'], ['pentagonal_rotunda', 'J6'],
    ['elongated_square_pyramid', 'J8'], ['triangular_bipyramid', 'J12'], ['pentagonal_bipyramid', 'J13'],
    ['elongated_square_bipyramid', 'J15'], ['gyroelongated_square_bipyramid', 'J17'],
    ['triangular_orthobicupola', 'J27'], ['square_orthobicupola', 'J28'], ['square_gyrobicupola', 'J29'],
    ['pentagonal_orthobirotunda', 'J34'], ['elongated_square_gyrobicupola', 'J37'],
    ['gyrate_rhombicosidodecahedron', 'J72'],
  ].map(([k, j]) => ({ key: k, name: `${names(k)} (${j})`, make: J[k] })) },
  { group: 'Random', items: [{ key: 'random', name: 'Random convex (points on sphere)', random: true }] },
];
for (const g of CATALOG) for (const it of g.items) it.name = it.name || names(it.key);

const BY_KEY = new Map(CATALOG.flatMap((g) => g.items.map((it) => [it.key, it])));
const cache = new Map();

function normalize(vertices) {
  const c = centroid(vertices);
  let R = 0;
  const shifted = vertices.map((v) => sub(v, c));
  for (const v of shifted) R = Math.max(R, len(v));
  return shifted.map((v) => scale(v, 1 / R));
}

function polarDual(vertices, faces) {
  return faces.map((f) => {
    const pts = f.map((i) => vertices[i]);
    // plane through face: n.x = d
    const c = centroid(pts);
    let n = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    n = norm(n);
    const d = dot(n, c);
    return scale(n, 1 / d);
  });
}

function rawPoints(key) {
  const it = BY_KEY.get(key);
  if (it.dualOf) {
    const base = hullOf(it.dualOf);
    return polarDual(base.vertices, base.faces);
  }
  return it.make();
}

function hullOf(key) {
  if (cache.has(key)) return cache.get(key);
  const pts = rawPoints(key);
  const c = centroid(pts);
  const h = convexHull(pts.map((p) => sub(p, c)));
  cache.set(key, h);
  return h;
}

export function getPolyhedron(key, opts = {}) {
  let h;
  let name = BY_KEY.get(key)?.name ?? key;
  if (key === 'random') {
    const n = opts.n ?? 24, seed = opts.seed ?? 1;
    const rnd = mulberry32(seed);
    const pts = [];
    for (let i = 0; i < n; i++) pts.push(randomUnitVector(rnd));
    h = convexHull(pts);
    name = `Random convex (${n} pts, seed ${seed})`;
  } else {
    h = hullOf(key);
  }
  return { key, name, vertices: normalize(h.vertices), faces: h.faces.map((f) => f.slice()) };
}

export const polyhedronName = (key) => BY_KEY.get(key)?.name ?? key;
