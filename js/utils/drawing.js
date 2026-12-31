/* Shared canvas/geometry helpers. Art coordinates are 0–160; equipment is drawn 110 px wide on an 800 × 500 stage. */
export const S = 110 / 160;
export const BEAKER_CAP = 300; // mL represented by a full beaker polygon
export const BEAKER = [[42, 30], [118, 30], [118, 143], [42, 143]];
export const SAND = '#C8A46B';
export const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const SPECKS = (() => { const r = rng(7); return Array.from({ length: 80 }, () => [r(), r()]); })();

export function toStage(inst, ux, uy, o = {}) {
  const a = (inst.rot + (o.tilt ?? inst.tilt ?? 0)) * Math.PI / 180;
  const lx = ux * S - 55, ly = uy * S - 55;
  return { x: inst.x + (o.dx ?? inst.dx ?? 0) + lx * Math.cos(a) - ly * Math.sin(a), y: inst.y + (o.dy ?? inst.dy ?? 0) + lx * Math.sin(a) + ly * Math.cos(a) };
}
export const poly = (inst, pts) => pts.map(([x, y]) => { const p = toStage(inst, x, y); return [p.x, p.y]; });
export const area = (p) => Math.abs(p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + x * y2 - x2 * y; }, 0)) / 2;
export function clipBelow(p, L) {
  const out = [];
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], ai = a[1] >= L, bi = b[1] >= L;
    if (ai) out.push(a);
    if (ai !== bi) { const t = (L - a[1]) / (b[1] - a[1]); out.push([a[0] + t * (b[0] - a[0]), L]); }
  });
  return out;
}
/** Horizontal liquid surface that fills `frac` of the polygon's area. Returns { poly, level } or null. */
export function levelFill(p, frac) {
  if (frac <= 0.0005) return null;
  const ys = p.map((q) => q[1]);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const target = Math.min(1, frac) * area(p);
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (area(clipBelow(p, mid)) > target) lo = mid; else hi = mid; }
  const L = (lo + hi) / 2;
  return { poly: clipBelow(p, L), level: L };
}
export function trace(ctx, p) { ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
export const bbox = (p) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
/** Water-blue (t = 0) to sandy-brown (t = 1) liquid colour. */
export const mixRGBA = (t) => `rgba(${Math.round(25 + 175 * t)},${Math.round(118 + 46 * t)},${Math.round(210 - 103 * t)},${(0.55 + 0.25 * t).toFixed(2)})`;
/** Coordinates of art point (ux, uy) rotated about the item centre; no instance needed. */
export function rotateArt(ux, uy, deg) {
  const a = deg * Math.PI / 180, lx = ux * S - 55, ly = uy * S - 55;
  return [lx * Math.cos(a) - ly * Math.sin(a), lx * Math.sin(a) + ly * Math.cos(a)];
}
