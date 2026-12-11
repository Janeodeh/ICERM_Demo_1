// SVG and PNG export of the flat net.
import { drawNet, fitTransform, EXPORT_STYLES } from './view2d.js';

const UNIT = 100; // SVG user units per unit of length (solids are scaled to circumradius 1)
const fmt = (x) => (Math.round(x * 100) / 100).toString();

export function netToSVG(data, styleName, meta) {
  const st = EXPORT_STYLES[styleName];
  const m = 0.15;
  const b = data.bounds;
  const W = (b.maxX - b.minX + 2 * m) * UNIT, H = (b.maxY - b.minY + 2 * m) * UNIT;
  const X = (p) => fmt((p[0] - b.minX + m) * UNIT);
  const Y = (p) => fmt((b.maxY - p[1] + m) * UNIT);
  const pts = (P) => P.map((p) => `${X(p)},${Y(p)}`).join(' ');
  const out = [];
  out.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(W)}" height="${fmt(H)}" viewBox="0 0 ${fmt(W)} ${fmt(H)}">`);
  out.push(`<!-- ${meta.replace(/--/g, '-')} -->`);
  out.push(`<rect width="100%" height="100%" fill="${st.background}"/>`);
  out.push(`<g id="faces" stroke="none">`);
  data.faces.forEach((f, i) => out.push(`<polygon id="face-${i}" points="${pts(f.poly)}" fill="${st.faceFill(f.rgb)}"/>`));
  out.push(`</g>`);
  const ov = data.faces.map((f, i) => [f, i]).filter(([f]) => f.overlap);
  if (ov.length) {
    out.push(`<g id="overlaps" stroke="none" fill="${st.overlapFill}">`);
    ov.forEach(([f, i]) => out.push(`<polygon data-face="${i}" points="${pts(f.poly)}"/>`));
    out.push(`</g>`);
  }
  const segs = (S) => S.map(([a, c]) => `M${X(a)} ${Y(a)}L${X(c)} ${Y(c)}`).join('');
  out.push(`<path id="fold-lines" d="${segs(data.folds)}" fill="none" stroke="${st.fold}" stroke-width="${st.foldWidth}" stroke-dasharray="${st.dash.join(' ')}" stroke-linecap="round"/>`);
  out.push(`<path id="cut-lines" d="${segs(data.cuts)}" fill="none" stroke="${st.cut}" stroke-width="${st.cutWidth}" stroke-linecap="round" stroke-linejoin="round"/>`);
  if (data.opts.showTree) {
    const d = data.tree.map(([a, mm, c]) => `M${X(a)} ${Y(a)}L${X(mm)} ${Y(mm)}L${X(c)} ${Y(c)}`).join('');
    out.push(`<path id="keep-tree" d="${d}" fill="none" stroke="${st.tree}" stroke-width="1.2"/>`);
  }
  if (data.opts.showLabels) {
    out.push(`<g id="labels" font-family="system-ui, sans-serif" font-weight="600" text-anchor="middle" dominant-baseline="central" fill="${st.label}">`);
    data.faces.forEach((f, i) => {
      const size = Math.max(6, Math.min(14, data.sizes[i] * UNIT * 0.75));
      out.push(`<text x="${X(f.centroid)}" y="${Y(f.centroid)}" font-size="${fmt(size)}">${i}</text>`);
    });
    out.push(`</g>`);
  }
  out.push(`</svg>`);
  return out.join('\n');
}

export function netToPNGBlob(data, styleName, maxSize = 2400) {
  const b = data.bounds;
  const w = b.maxX - b.minX, h = b.maxY - b.minY;
  const k = maxSize / Math.max(w, h);
  const margin = 40;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * k + 2 * margin);
  canvas.height = Math.ceil(h * k + 2 * margin);
  const ctx = canvas.getContext('2d');
  const st = EXPORT_STYLES[styleName];
  ctx.fillStyle = st.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawNet(ctx, data, fitTransform(b, canvas.width, canvas.height, margin), st, { pixelRatio: 2 });
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
