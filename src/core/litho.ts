import { Grid, mapGrid, normalizeRobust } from './grid';
import { toMachiningGrid, MachGrid } from './resample';
import { minLithoRadius, type ReliefParams } from './params';
import { applyLithoTexts } from './lithoText';
import type { TextField } from './text';
import { SHADE_GROOVE, wantsKit } from './lampKit';
import { isDomeOver, isHangingDome, lampColumns, lampShape, perimeter, scaleAt } from './lampShape';
import { bulbCrown, bulbFingers, wantsBulb } from './bulbGrip';
import { Mesh, cylinderMap, heightfieldMesh, maskedMesh, lampMesh, fitterMesh, mergeMeshes, upsideDown } from './mesh';

/**
 * Lithophane: a thin plate whose thickness follows the photo's darkness, so it shows the picture
 * when lit from behind. Lightest areas get `lithoMin`, darkest `lithoMax`; flat back at Z = 0, the
 * picture side on top. The photo is auto-levelled so the full thickness range is used, then the
 * brightness / contrast adjustments are applied.
 *
 * Lamp shade: `luminance` is the strip of all pictures side by side (`panels` of them), the width
 * is the inside circumference, and solid dividers separate the pictures. Texts go on last, over
 * frame and dividers.
 */
export function lithophaneGrid(luminance: Grid, p: ReliefParams, panels = 0, texts?: Map<string, TextField>, lid?: LidEdges): MachGrid {
  const lamp = p.lithoShape === 'lamp';
  const L = normalizeRobust(luminance, 0.005, 0.995);
  const g = Math.max(0.05, p.lithoGamma);
  const c = Math.max(0.05, p.lithoContrast ?? 1), b = p.lithoBrightness ?? 0;
  const dark = mapGrid(L, (v) => {
    const a = Math.min(1, Math.max(0, (v - 0.5) * c + 0.5 + b));
    return 1 - Math.pow(a, g);
  });
  const { tMin, tMax } = lithoRange(p);
  const shape = lamp ? lampShape(p) : null;
  const W = shape ? perimeter(shape.sides, shape.R) : p.widthMm;
  const spacing = Math.max(0.05, p.lithoGrid);
  const m = toMachiningGrid(dark, {
    ...p,
    widthMm: W,
    baseThickness: tMin,
    reliefHeight: tMax - tMin,
    invert: false,
    smoothing: 0,
    gridSpacing: shape && (shape.sides || shape.dome) ? W / lampColumns(shape, spacing) : spacing,
  });
  const X = (i: number) => (i === m.nx - 1 ? m.widthMm : i * m.dx);
  const Y = (j: number) => (j === m.ny - 1 ? m.heightMm : j * m.dy);
  const scales = shape && !shape.straight ? Float64Array.from({ length: m.ny }, (_, j) => scaleAt(shape, (Y(j) / m.heightMm) * shape.S)) : null;
  const scale = scales ? (y: number) => scales[Math.min(m.ny - 1, Math.max(0, Math.round(y / m.dy)))] : undefined;
  const setTexts = (solid: (x: number, y: number, strip: boolean) => boolean) => {
    if (p.lithoTexts?.length && texts) applyLithoTexts(m, p.lithoTexts.filter((t) => !lamp || t.place !== 'lid'), texts, { scale, tMin, tMax, lamp, panels, divider: p.lampDivider, solid });
  };
  if (lid) {
    for (let j = 0; j < m.ny; j++)
      for (let i = 0; i < m.nx; i++) m.z[j * m.nx + i] = lid.solid(X(i), Y(j)) ? tMax : (lid.flat ?? m.z[j * m.nx + i]);
    setTexts(lid.keep);
  } else if (shape) {
    // solid bands top and bottom, dividers between the pictures (the seam is one of them)
    // the band must hold the lip, the fitter's spokes, or the rims of the snap-on base and lid
    const band = Math.max(p.lithoBorder, lampRim(p));
    const n = Math.max(1, panels);
    const pw = m.widthMm / n;
    const top = shape.dome && !shape.hangs ? Infinity : m.heightMm, low = shape.hangs ? -Infinity : 0, div = isDomeOver(p) ? 0 : p.lampDivider / 2;
    for (let j = 0; j < m.ny; j++)
      for (let i = 0; i < m.nx; i++) {
        const x = X(i), y = Y(j);
        const dPanel = Math.abs(x - Math.round(x / pw) * pw) * (scales ? scales[j] : 1);
        if (y < low + band || y > top - band || dPanel < div) m.z[j * m.nx + i] = tMax;
      }
    const rim = Math.max(lampRim(p), Math.min(1, p.lithoBorder));
    setTexts((_, y) => y < low + rim || y > top - rim);
  } else {
    // solid frame following the outline (stiffens the plate, clean edge) and a ring round the hole
    const f = lithoOutline(p, m.widthMm, m.heightMm);
    const hole = holeOf(p, m.widthMm, m.heightMm, f.shape);
    for (let j = 0; j < m.ny; j++)
      for (let i = 0; i < m.nx; i++) {
        const x = X(i), y = Y(j);
        const d = distance(f.shape, x, y);
        const inFrame = p.lithoBorder > 0 && d > -p.lithoBorder;
        const inRing = hole && Math.hypot(x - hole.x, y - hole.y) < hole.r + hole.ring;
        if (inFrame || inRing) m.z[j * m.nx + i] = tMax;
      }
    const rim = Math.min(1, p.lithoBorder);
    setTexts((x, y, strip) => distance(f.shape, x, y) > -(strip ? p.lithoBorder : rim) || Boolean(hole && Math.hypot(x - hole.x, y - hole.y) < hole.r + hole.ring));
  }
  let zMin = Infinity, zMax = -Infinity;
  for (const v of m.z) {
    if (v < zMin) zMin = v;
    if (v > zMax) zMax = v;
  }
  return { ...m, zMin, zMax };
}

/** a lamp lid's picture plate: its solid edge, what texts leave alone, and its thickness without a picture */
export interface LidEdges {
  solid: (x: number, y: number) => boolean;
  keep: (x: number, y: number, strip: boolean) => boolean;
  flat?: number;
}

/** height of the shade's rims that must stay solid for its hardware (mm) */
export const lampRim = (p: ReliefParams) => (p.lampFitter === 'lip' ? 2.5 : p.lampFitter === 'ring' || wantsBulb(p) || wantsKit(p) ? 4 : 0);

export function lithoRange(p: ReliefParams): { tMin: number; tMax: number } {
  const tMin = Math.max(0.1, Math.min(p.lithoMin, p.lithoMax - 0.1));
  return { tMin, tMax: Math.max(p.lithoMax, tMin + 0.1) };
}

/** Simulated backlit view: light transmitted through `t` mm (Beer–Lambert), 0..1. */
export function backlitBrightness(t: number, tMin: number, tMax: number): number {
  const alpha = Math.log(12) / Math.max(0.1, tMax - tMin);
  return Math.exp(-alpha * (t - tMin));
}

type Implicit = (x: number, y: number) => number;

/** approximate signed distance (mm) from an implicit outline: f / |∇f| */
function distance(f: Implicit, x: number, y: number): number {
  const e = 1e-3;
  const v = f(x, y);
  const gx = (f(x + e, y) - f(x - e, y)) / (2 * e), gy = (f(x, y + e) - f(x, y - e)) / (2 * e);
  return v / Math.max(1e-6, Math.hypot(gx, gy));
}

/**
 * Outline of a flat lithophane in the W × H picture box (negative inside):
 * `shape` without the hanging hole, `full` with it.
 */
export function lithoOutline(p: ReliefParams, W: number, H: number): { shape: Implicit; full: Implicit } {
  let shape: Implicit;
  const s = p.lithoShape;
  if (s === 'oval') {
    const a = W / 2, b = H / 2;
    shape = (x, y) => (Math.hypot((x - a) / a, (y - b) / b) - 1) * Math.min(a, b);
  } else if (s === 'heart') {
    // Inigo Quilez's heart (tip at 0, lobes up to ~1.104, half-width ~0.604), stretched to the box
    const hw = 0.25 + Math.SQRT2 / 4, ht = 0.75 + Math.SQRT2 / 4;
    const k = Math.min(W / (2 * hw), H / ht);
    shape = (x, y) => sdHeart(((x - W / 2) / (W / 2)) * hw, (y / H) * ht) * k;
  } else {
    const rc = s === 'rounded' ? Math.min(Math.max(0, p.lithoCorner), W / 2, H / 2) : 0;
    shape = (x, y) => sdRoundBox(x - W / 2, y - H / 2, W / 2, H / 2, rc);
  }
  const hole = holeOf(p, W, H, shape);
  const full: Implicit = hole ? (x, y) => Math.max(shape(x, y), hole.r - Math.hypot(x - hole.x, y - hole.y)) : shape;
  return { shape, full };
}

/** hanging hole near the top centre, below the outline, with a solid ring around it */
function holeOf(p: ReliefParams, W: number, H: number, shape: Implicit) {
  if (!(p.lithoHole > 0) || p.lithoShape === 'lamp') return null;
  const r = p.lithoHole / 2;
  const ring = Math.max(2, p.lithoBorder);
  // top of the outline above the centre (the dip of a heart, the top edge otherwise)
  let yTop = H;
  for (let y = H; y > 0; y -= H / 400) if (shape(W / 2, y) < 0) { yTop = y; break; }
  const y = yTop - ring - r;
  if (y - r < H * 0.3) return null;
  return { x: W / 2, y, r, ring };
}

function sdRoundBox(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - bx + r, qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdHeart(x: number, y: number): number {
  x = Math.abs(x);
  if (y + x > 1) return Math.hypot(x - 0.25, y - 0.75) - Math.SQRT2 / 4;
  const t = 0.5 * Math.max(x + y, 0);
  return Math.sqrt(Math.min(x * x + (y - 1) * (y - 1), (x - t) * (x - t) + (y - t) * (y - t))) * Math.sign(x - y);
}

/** true when the flat lithophane is not a plain rectangle (needs the outline-following mesh) */
export function hasOutline(p: ReliefParams): boolean {
  return p.lithoShape === 'rounded' || p.lithoShape === 'oval' || p.lithoShape === 'heart' || p.lithoHole > 0;
}

/** the fitter is at the top, so the shade prints upside down (a dome only has an opening there when it hangs) */
export const topFitter = (p: ReliefParams) => wantsBulb(p) || p.lampFitter === 'ring' && p.lampFitterEnd === 'top' && p.lampForm !== 'dome';
/** height of the shade made from a grid, whose own height is the length of the wall, with its bulb collar */
export const lampHeightOf = (p: ReliefParams, m: MachGrid) => {
  const s = lampShape(p);
  return (s.H * m.heightMm) / s.S + (wantsBulb(p) ? bulbCrown(p, s).height : 0);
};

/** a shade that prints upside down, turned the way it is used, its first picture where the grid has it */
export function asUsed(mesh: Mesh, p: ReliefParams, m: MachGrid): Mesh {
  const r = upsideDown(mesh, lampHeightOf(p, m));
  // a hanging dome's strip was turned over about the other axis
  if (isHangingDome(p)) for (let k = 0; k < r.pos.length; k += 3) { r.pos[k] = -r.pos[k]; r.pos[k + 1] = -r.pos[k + 1]; }
  return r;
}

/**
 * Printable mesh of a lithophane grid. Flat shapes lie on their back (Z = 0, picture up); curved
 * ones and lamp shades stand upright (bottom edge at Z = 0) with the picture facing outward.
 */
export function lithoMesh(m: MachGrid, p: ReliefParams): { mesh: Mesh; upright: boolean } {
  if (p.lithoShape === 'lamp') {
    const shape = lampShape(p);
    // a hanging dome is built the way it prints, standing on its collar: its pictures are the other way up
    if (shape.hangs) m = { ...m, z: m.z.slice().reverse() };
    let mesh = lampMesh(m, shape, p.lampFitter === 'lip' ? p.lampLip : 0, 2, wantsKit(p) ? SHADE_GROOVE : [], wantsBulb(p) ? bulbCrown(p, shape) : undefined);
    if (shape.hangs) for (const f of bulbFingers(p, shape)) mesh = mergeMeshes(mesh, f);
    else if (wantsBulb(p)) mesh = upsideDown(mesh, lampHeightOf(p, m));
    if (p.lampFitter === 'ring') {
      // the fitter is printed on the bed; a top fitter means printing the shade upside down
      const top = topFitter(p);
      if (top) mesh = upsideDown(mesh, lampHeightOf(p, m));
      mesh = mergeMeshes(mesh, fitterMesh(top ? shape.rt : shape.rb, p.lampHole, 3, shape.sides, top));
    }
    return { mesh, upright: true };
  }
  if (p.lithoShape === 'curved') {
    const map = cylinderMap(m.widthMm, Math.max(p.lithoRadius, minLithoRadius(m.widthMm)));
    return { mesh: p.lithoHole > 0 ? maskedMesh(m, lithoOutline(p, m.widthMm, m.heightMm).full, map) : heightfieldMesh(m, map), upright: true };
  }
  if (hasOutline(p)) return { mesh: maskedMesh(m, lithoOutline(p, m.widthMm, m.heightMm).full), upright: false };
  return { mesh: heightfieldMesh(m), upright: false };
}
