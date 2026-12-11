// App controller: state, UI wiring, animation, search, export.
import { CATALOG, getPolyhedron } from './polyhedra.js';
import { buildMesh } from './mesh.js';
import { METHODS, buildKeepTree } from './trees.js';
import { buildUnfolding, computeNet, findOverlaps } from './unfold.js';
import { mulberry32, randomUnitVector, randomSeed } from './rng.js';
import { View2D, netDrawData } from './view2d.js';
import { netToSVG, netToPNGBlob, download } from './export.js';

const $ = (id) => document.getElementById(id);
const cFromSeed = (seed) => randomUnitVector(mulberry32((seed ^ 0xc0ffee) >>> 0));
const round4 = (x) => Math.round(x * 1e4) / 1e4;

const state = {
  poly: 'truncated_icosahedron',
  randN: 24,
  randSeed: 1,
  method: 'steepest',
  seed: 2026,
  c: null,
  root: 0,
  t: 0,
  dir: 1,
  playing: false,
  loop: true,
  speed: 1,
  foldMode: 'leaves',
  opts: { colorDepth: true, showCut: true, showTree: false, showOverlap: true, showLabels: false },
};

let mesh, unf, net, overlaps;
let view3d = null;

// ---------- URL hash (shareable state) ----------
function readHash() {
  try {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('p')) state.poly = h.get('p');
    if (h.get('m') && METHODS[h.get('m')]) state.method = h.get('m');
    if (h.get('s')) state.seed = parseInt(h.get('s'), 10) || 0;
    if (h.get('r')) state.root = parseInt(h.get('r'), 10) || 0;
    if (h.get('n')) state.randN = parseInt(h.get('n'), 10) || 24;
    if (h.get('rs')) state.randSeed = parseInt(h.get('rs'), 10) || 1;
    if (h.get('c')) {
      const c = h.get('c').split(',').map(Number);
      if (c.length === 3 && c.every(Number.isFinite) && Math.hypot(...c) > 0) state.c = c;
    }
  } catch { /* ignore */ }
}
function writeHash() {
  try {
    const h = new URLSearchParams({ p: state.poly, m: state.method, s: state.seed, r: state.root });
    if (METHODS[state.method].usesC) h.set('c', state.c.map(round4).join(','));
    if (state.poly === 'random') { h.set('n', state.randN); h.set('rs', state.randSeed); }
    history.replaceState(null, '', '#' + h.toString());
  } catch { /* sandboxed frames may refuse */ }
}

// ---------- UI construction ----------
function buildPolySelect() {
  const sel = $('poly');
  for (const g of CATALOG) {
    const og = document.createElement('optgroup');
    og.label = g.group;
    for (const it of g.items) {
      const o = document.createElement('option');
      o.value = it.key; o.textContent = it.name;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
}

function buildMethodRadios() {
  const box = $('methods');
  for (const [key, m] of Object.entries(METHODS)) {
    const lab = document.createElement('label');
    lab.className = 'method';
    lab.innerHTML = `<span><input type="radio" name="method" value="${key}"> ${m.label}</span><span class="tag">${m.kind === 'keep' ? 'keep-tree' : 'cut-tree'}</span>`;
    box.appendChild(lab);
  }
  box.addEventListener('change', (e) => {
    if (e.target.name !== 'method') return;
    state.method = e.target.value;
    syncControls();
    recompute({ refit: true });
  });
}

function syncControls() {
  $('poly').value = state.poly;
  $('random-opts').hidden = state.poly !== 'random';
  $('rand-n').value = state.randN;
  $('rand-seed').value = state.randSeed;
  const m = METHODS[state.method];
  document.querySelectorAll('input[name="method"]').forEach((r) => { r.checked = r.value === state.method; });
  $('method-desc').textContent = m.description;
  $('seed').value = state.seed;
  $('seed-label').textContent = m.usesC ? 'Seed → c' : 'Tie-break seed';
  $('c-row').hidden = !m.usesC;
  [$('cx').value, $('cy').value, $('cz').value] = state.c.map(round4);
  $('root-label').textContent = state.root;
}

// ---------- pipeline ----------
function loadPolyhedron() {
  mesh = buildMesh(getPolyhedron(state.poly, { n: state.randN, seed: state.randSeed }));
  if (state.root >= mesh.faces.length) state.root = 0;
  const F = mesh.faces.length;
  const counts = {};
  mesh.faces.forEach((f) => { counts[f.length] = (counts[f.length] || 0) + 1; });
  const faceTypes = Object.entries(counts).map(([k, v]) => `${v}×${k}-gon`).join(', ');
  $('poly-stats').textContent = `V ${mesh.vertices.length} · E ${mesh.edges.length} · F ${F}  (${faceTypes})`;
}

function computeFor(params) {
  const keep = buildKeepTree(mesh, state.method, params);
  const u = buildUnfolding(mesh, keep, params.root);
  const n = computeNet(mesh, u);
  return { unf: u, net: n, overlaps: findOverlaps(n.polys) };
}

function recompute({ refit = true } = {}) {
  ({ unf, net, overlaps } = computeFor({ root: state.root, seed: state.seed, c: state.c }));
  refreshViews({ refit });
  const badge = $('overlap-badge');
  const k = overlaps.pairs.length;
  badge.className = 'badge ' + (k ? 'bad' : 'ok');
  badge.textContent = k ? `${k} overlapping pair${k > 1 ? 's' : ''} · ${overlaps.faces.size} faces` : 'No overlaps';
  $('root-label').textContent = state.root;
  writeHash();
}

function refreshViews({ refit = false } = {}) {
  if (view3d) {
    view3d.setData(mesh, unf, overlaps.faces, state.opts);
    view3d.setPose(state.t, state.foldMode);
    if (refit) view3d.frame();
  }
  view2d.setData(netDrawData(mesh, unf, net, overlaps.faces, state.opts), { refit });
}

// ---------- animation ----------
function setT(t) {
  state.t = Math.max(0, Math.min(1, t));
  $('t').value = Math.round(state.t * 1000);
  $('t-label').textContent = Math.round(state.t * 100) + '%';
  if (view3d) view3d.setPose(state.t, state.foldMode);
}
function setPlaying(p) {
  state.playing = p;
  $('play').textContent = p ? '❚❚' : '▶';
  $('play').setAttribute('aria-label', p ? 'Pause' : 'Play');
}
function duration() {
  const levels = Math.max(1, unf ? unf.maxDepth : 1);
  const base = state.foldMode === 'all' ? 3 : Math.max(3, levels * 0.75);
  return base / state.speed;
}
let lastTime = null;
function tick(now) {
  if (state.playing && lastTime !== null) {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    let t = state.t + (state.dir * dt) / duration();
    if (t >= 1) {
      t = 1;
      if (state.loop) state.dir = -1; else setPlaying(false);
    } else if (t <= 0) {
      t = 0;
      if (state.loop) state.dir = 1; else setPlaying(false);
    }
    setT(t);
  }
  lastTime = now;
  requestAnimationFrame(tick);
}
function togglePlay() {
  if (!state.playing) {
    if (state.t >= 1) state.dir = -1;
    else if (state.t <= 0) state.dir = 1;
    if (!state.loop && state.t >= 1) { state.dir = 1; setT(0); }
  }
  setPlaying(!state.playing);
}

// ---------- search ----------
let searching = false;
async function runSearch() {
  if (searching) { searching = false; return; }
  const tries = Math.max(1, Math.min(100000, parseInt($('tries').value, 10) || 500));
  const usesC = METHODS[state.method].usesC;
  const btn = $('search'), status = $('search-status');
  searching = true;
  btn.textContent = 'Stop';
  const rnd = mulberry32(randomSeed());
  let best = null;
  const t0 = performance.now();
  for (let k = 0; k < tries && searching; k++) {
    const seed = Math.floor(rnd() * 1e9);
    const c = usesC ? cFromSeed(seed) : state.c;
    const r = computeFor({ root: state.root, seed, c });
    const n = r.overlaps.pairs.length;
    if (!best || n < best.n) best = { seed, c, n, k: k + 1 };
    if (n === 0) break;
    if (k % 20 === 19) {
      status.textContent = `Searching… ${k + 1}/${tries} (best so far: ${best.n} overlapping pair${best.n === 1 ? '' : 's'})`;
      await new Promise((res) => setTimeout(res, 0));
    }
  }
  const stopped = !searching;
  searching = false;
  btn.textContent = 'Find overlap-free net';
  if (!best) return;
  state.seed = best.seed;
  state.c = best.c;
  syncControls();
  recompute({ refit: true });
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  status.textContent = best.n === 0
    ? `Found an overlap-free net on try ${best.k} (${secs}s).`
    : `${stopped ? 'Stopped' : `No overlap-free net in ${tries} tries`}; showing the best (${best.n} overlapping pair${best.n === 1 ? '' : 's'}).`;
}

// ---------- wiring ----------
function setRoot(f) {
  state.root = f;
  recompute({ refit: true });
}

function wire() {
  $('poly').addEventListener('change', (e) => {
    state.poly = e.target.value;
    state.root = 0;
    syncControls();
    loadPolyhedron();
    recompute({ refit: true });
  });
  const randChange = () => {
    state.randN = Math.max(5, Math.min(80, parseInt($('rand-n').value, 10) || 24));
    state.randSeed = Math.max(0, parseInt($('rand-seed').value, 10) || 0);
    state.root = 0;
    syncControls();
    loadPolyhedron();
    recompute({ refit: true });
  };
  $('rand-n').addEventListener('change', randChange);
  $('rand-seed').addEventListener('change', randChange);
  $('rand-new').addEventListener('click', () => { $('rand-seed').value = randomSeed(); randChange(); });

  const applySeed = (seed) => {
    state.seed = seed;
    if (METHODS[state.method].usesC) state.c = cFromSeed(seed);
    syncControls();
    recompute({ refit: true });
  };
  $('seed').addEventListener('change', (e) => applySeed(Math.max(0, parseInt(e.target.value, 10) || 0)));
  $('reseed').addEventListener('click', () => applySeed(randomSeed()));
  for (const id of ['cx', 'cy', 'cz']) {
    $(id).addEventListener('change', () => {
      const c = ['cx', 'cy', 'cz'].map((k) => parseFloat($(k).value) || 0);
      if (Math.hypot(...c) < 1e-9) { syncControls(); return; }
      const l = Math.hypot(...c);
      state.c = c.map((x) => x / l);
      syncControls();
      recompute({ refit: true });
    });
  }
  $('root-random').addEventListener('click', () => setRoot(Math.floor(Math.random() * mesh.faces.length)));
  $('search').addEventListener('click', runSearch);

  const opt = (id, key) => $(id).addEventListener('change', (e) => {
    state.opts[key] = e.target.checked;
    refreshViews({ refit: false });
  });
  opt('opt-depth', 'colorDepth'); opt('opt-cut', 'showCut'); opt('opt-tree', 'showTree');
  opt('opt-overlap', 'showOverlap'); opt('opt-labels', 'showLabels');

  $('play').addEventListener('click', togglePlay);
  $('t').addEventListener('input', (e) => { setPlaying(false); setT(e.target.value / 1000); });
  $('fold-mode').addEventListener('change', (e) => { state.foldMode = e.target.value; setT(state.t); });
  $('speed').addEventListener('change', (e) => { state.speed = parseFloat(e.target.value); });
  $('loop').addEventListener('change', (e) => { state.loop = e.target.checked; });
  $('reset-view').addEventListener('click', () => view3d && view3d.resetView());
  $('fit2d').addEventListener('click', () => view2d.fit());

  const fileBase = () => `${state.poly}_${state.method}_seed${state.seed}_root${state.root}`;
  const meta = () => `Polyhedral net: ${state.poly}, method ${METHODS[state.method].label}, seed ${state.seed}, root face ${state.root}` +
    (METHODS[state.method].usesC ? `, c = (${state.c.map(round4).join(', ')})` : '') +
    `, overlapping pairs: ${overlaps.pairs.length}`;
  const exportData = () => netDrawData(mesh, unf, net, overlaps.faces, state.opts);
  $('export-svg').addEventListener('click', () => {
    const svg = netToSVG(exportData(), $('export-style').value, meta());
    download(new Blob([svg], { type: 'image/svg+xml' }), fileBase() + '.svg');
  });
  $('export-png').addEventListener('click', async () => {
    const blob = await netToPNGBlob(exportData(), $('export-style').value);
    download(blob, fileBase() + '.png');
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    e.preventDefault();
    togglePlay();
  });
}

// ---------- boot ----------
const view2d = new View2D($('c2d'), { onPick: setRoot });

async function boot() {
  readHash();
  buildPolySelect();
  buildMethodRadios();
  if (![...$('poly').options].some((o) => o.value === state.poly)) state.poly = 'truncated_icosahedron';
  if (!state.c) state.c = cFromSeed(state.seed);
  try {
    const { View3D } = await import('./view3d.js');
    view3d = new View3D($('c3d'), { onPick: setRoot });
  } catch (err) {
    $('err3d').hidden = false;
    $('err3d').textContent = `3D view unavailable: ${err.message}`;
  }
  syncControls();
  wire();
  loadPolyhedron();
  recompute({ refit: true });
  requestAnimationFrame(tick);
  window.__polynets = { state, get mesh() { return mesh; }, get unf() { return unf; }, get overlaps() { return overlaps; }, get view3d() { return view3d; }, setT, setRoot };
}
boot();
