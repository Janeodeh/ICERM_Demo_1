// Canvas-2D view of the flat net, plus the shared drawing routine used for PNG export.
import { COLORS, css, faceRGB } from './colors.js';

export const SCREEN_STYLE = {
  background: '#0f1218',
  faceFill: (rgb) => css(rgb, 0.92),
  overlapFill: css(COLORS.overlap, 0.82),
  cut: css(COLORS.cut),
  fold: 'rgba(8,11,18,0.95)',
  tree: 'rgba(255,255,255,0.9)',
  label: '#f3f5f8',
  labelHalo: 'rgba(8,11,18,0.85)',
  root: '#ffffff',
  cutWidth: 1.8, foldWidth: 1.1, dash: [5, 4],
};

export const EXPORT_STYLES = {
  color: {
    background: '#ffffff',
    faceFill: (rgb) => css(rgb, 1),
    overlapFill: css(COLORS.overlap, 0.6),
    cut: '#111111', fold: '#333333', tree: '#ffffff',
    label: '#111111', labelHalo: 'rgba(255,255,255,0.8)', root: '#111111',
    cutWidth: 1.6, foldWidth: 1, dash: [6, 4],
  },
  print: {
    background: '#ffffff',
    faceFill: () => '#ffffff',
    overlapFill: css(COLORS.overlap, 0.45),
    cut: '#000000', fold: '#555555', tree: '#888888',
    label: '#444444', labelHalo: 'rgba(255,255,255,0.8)', root: '#000000',
    cutWidth: 1.4, foldWidth: 0.9, dash: [6, 4],
  },
};

// Collect everything a renderer needs, in net coordinates.
export function netDrawData(mesh, unf, net, overlapFaces, opts) {
  const faces = mesh.faces.map((face, fi) => ({
    poly: net.polys[fi],
    rgb: faceRGB(fi, unf, { ...opts, showOverlap: false }, overlapFaces),
    overlap: opts.showOverlap && overlapFaces.has(fi),
    centroid: net.centroids[fi],
  }));
  const cuts = [], folds = [];
  mesh.faces.forEach((face, fi) => {
    const P = net.polys[fi];
    for (let i = 0; i < P.length; i++) {
      const eid = mesh.faceEdges[fi][i];
      const seg = [P[i], P[(i + 1) % P.length]];
      if (!unf.keep.has(eid)) cuts.push(seg);
      else if (unf.parentEdge[fi] === eid) folds.push(seg);
    }
  });
  const tree = [];
  for (let fi = 0; fi < mesh.faces.length; fi++) {
    if (fi === unf.root) continue;
    const P = net.polys[fi];
    const i = mesh.faceEdges[fi].indexOf(unf.parentEdge[fi]);
    const a = P[i], b = P[(i + 1) % P.length];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    tree.push([net.centroids[unf.parent[fi]], mid, net.centroids[fi]]);
  }
  // inradius-ish size per face for label sizing
  const sizes = faces.map(({ poly, centroid }) => {
    let m = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const d = Math.abs((centroid[0] - a[0]) * ey - (centroid[1] - a[1]) * ex) / Math.hypot(ex, ey);
      m = Math.min(m, d);
    }
    return m;
  });
  return { faces, cuts, folds, tree, sizes, root: unf.root, bounds: net.bounds, opts };
}

// Draw with transform xf: canvas = (ox + s*x, oy - s*y)
export function drawNet(ctx, data, xf, style, { pixelRatio = 1 } = {}) {
  const X = (p) => xf.ox + xf.s * p[0];
  const Y = (p) => xf.oy - xf.s * p[1];
  const path = (P) => { ctx.beginPath(); P.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p)))); ctx.closePath(); };
  const pr = pixelRatio;
  const { opts } = data;

  for (const f of data.faces) {
    path(f.poly);
    ctx.fillStyle = style.faceFill(f.rgb);
    ctx.fill();
  }
  for (const f of data.faces) {
    if (!f.overlap) continue;
    path(f.poly);
    ctx.fillStyle = style.overlapFill;
    ctx.fill();
  }
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(style.dash.map((d) => d * pr));
  ctx.strokeStyle = style.fold;
  ctx.lineWidth = style.foldWidth * pr;
  ctx.beginPath();
  for (const [a, b] of data.folds) { ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = style.cut;
  ctx.lineWidth = style.cutWidth * pr;
  ctx.beginPath();
  for (const [a, b] of data.cuts) { ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); }
  ctx.stroke();

  if (opts.showTree) {
    ctx.strokeStyle = style.tree;
    ctx.lineWidth = 1.3 * pr;
    ctx.beginPath();
    for (const [a, m, b] of data.tree) { ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(m), Y(m)); ctx.lineTo(X(b), Y(b)); }
    ctx.stroke();
    ctx.fillStyle = style.tree;
    for (const f of data.faces) { ctx.beginPath(); ctx.arc(X(f.centroid), Y(f.centroid), 2 * pr, 0, Math.PI * 2); ctx.fill(); }
  }
  // root marker
  const rc = data.faces[data.root].centroid;
  ctx.strokeStyle = style.root;
  ctx.lineWidth = 1.5 * pr;
  ctx.beginPath();
  ctx.arc(X(rc), Y(rc), Math.max(4 * pr, Math.min(data.sizes[data.root] * xf.s * 0.45, 12 * pr)), 0, Math.PI * 2);
  ctx.stroke();

  if (opts.showLabels) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    data.faces.forEach((f, fi) => {
      const size = Math.max(7 * pr, Math.min(14 * pr, data.sizes[fi] * xf.s * 0.75));
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.lineWidth = 3 * pr;
      ctx.strokeStyle = style.labelHalo;
      ctx.strokeText(String(fi), X(f.centroid), Y(f.centroid));
      ctx.fillStyle = style.label;
      ctx.fillText(String(fi), X(f.centroid), Y(f.centroid));
    });
  }
}

export function fitTransform(bounds, width, height, margin) {
  const w = bounds.maxX - bounds.minX || 1, h = bounds.maxY - bounds.minY || 1;
  const s = Math.min((width - 2 * margin) / w, (height - 2 * margin) / h);
  return {
    s,
    ox: width / 2 - s * (bounds.minX + bounds.maxX) / 2,
    oy: height / 2 + s * (bounds.minY + bounds.maxY) / 2,
  };
}

function pointInPoly(p, P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export class View2D {
  constructor(canvas, { onPick } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPick = onPick;
    this.xf = { s: 100, ox: 0, oy: 0 };
    this.data = null;
    this._initInput();
    new ResizeObserver(() => this._resize()).observe(canvas);
    this._resize();
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    const first = this.canvas.width !== w || this.canvas.height !== h;
    this.canvas.width = w; this.canvas.height = h;
    this.dpr = dpr;
    if (first && this.data) this.fit();
    this.render();
  }

  setData(data, { refit = true } = {}) {
    this.data = data;
    if (refit) this.fit(); else this.render();
  }

  fit() {
    if (!this.data) return;
    this.xf = fitTransform(this.data.bounds, this.canvas.width, this.canvas.height, 28 * this.dpr);
    this.render();
  }

  render() {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SCREEN_STYLE.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.data) return;
    drawNet(ctx, this.data, this.xf, SCREEN_STYLE, { pixelRatio: this.dpr });
  }

  _toNet(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const cx = (clientX - r.left) * this.dpr, cy = (clientY - r.top) * this.dpr;
    return [(cx - this.xf.ox) / this.xf.s, (this.xf.oy - cy) / this.xf.s];
  }

  _initInput() {
    const c = this.canvas;
    let drag = null;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, moved: 0 };
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      this.xf.ox += dx * this.dpr; this.xf.oy += dy * this.dpr;
      this.render();
    });
    c.addEventListener('pointerup', (e) => {
      if (drag && drag.moved < 5 && this.data && this.onPick) {
        const p = this._toNet(e.clientX, e.clientY);
        for (let i = this.data.faces.length - 1; i >= 0; i--) {
          if (pointInPoly(p, this.data.faces[i].poly)) { this.onPick(i); break; }
        }
      }
      drag = null;
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const cx = (e.clientX - r.left) * this.dpr, cy = (e.clientY - r.top) * this.dpr;
      const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      this.xf.ox = cx - (cx - this.xf.ox) * k;
      this.xf.oy = cy - (cy - this.xf.oy) * k;
      this.xf.s *= k;
      this.render();
    }, { passive: false });
  }
}
