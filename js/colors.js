// Shared palette for the 3D view, 2D view and exports.
const STOPS = ['#1f3b73', '#2b6fa8', '#3aa3b5', '#6cc9a6', '#b5e3a1'];

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const STOP_RGB = STOPS.map(hex);

export const COLORS = {
  uniform: hex('#6f93c9'),
  overlap: hex('#e5484d'),
  cut: hex('#ffb224'),
  hinge: hex('#0b1020'),
  tree: hex('#ffffff'),
  grid: hex('#2a3140'),
};

export function depthRGB(k, maxDepth) {
  const t = maxDepth > 0 ? k / maxDepth : 0;
  const x = t * (STOP_RGB.length - 1);
  const i = Math.min(STOP_RGB.length - 2, Math.floor(x));
  const f = x - i;
  return STOP_RGB[i].map((v, j) => v + (STOP_RGB[i + 1][j] - v) * f);
}

export const css = (rgb, a = 1) =>
  `rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},${a})`;

// Fill colour of a face given display options.
export function faceRGB(fi, unf, opts, overlapFaces) {
  if (opts.showOverlap && overlapFaces.has(fi)) return COLORS.overlap;
  if (opts.colorDepth) return depthRGB(unf.depth[fi], unf.maxDepth);
  return COLORS.uniform;
}
