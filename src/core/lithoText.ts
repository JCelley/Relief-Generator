/**
 * Text on a lithophane: letters thinner (they glow) or thicker (they go dark) than the picture, with
 * an outline or a solid strip behind them so they read on a busy photo. On a lamp shade a text runs
 * round the whole shade, across the seam, or sits on chosen pictures. Lengths in mm.
 */
import type { MachGrid } from './resample';
import { distanceTransform } from './distance';
import { rasterKey, type TextBase, type TextField } from './text';

export interface LithoText extends TextBase {
  /** lamp shade: around the whole shade (x from the middle of the unrolled shade), or on pictures (x from each one's middle), or on a picture lid */
  place: 'wrap' | 'pics' | 'lid';
  /** which pictures, counted from 0 */
  pics: number[];
  /** around the shade: this many copies, evenly spaced */
  repeat: number;
  /** light = thin letters that glow, dark = thick letters */
  tone: 'light' | 'dark';
  /** what sets the letters off from the picture, in the opposite tone */
  back: 'none' | 'outline' | 'strip';
  /** width of the outline, or how far the strip reaches past the letters */
  edge: number;
}

export interface LithoTextSpace {
  W: number;
  H: number;
  lamp: boolean;
  panels: number;
  /** width of the dividers between a lamp's pictures: a text on pictures stays between them */
  divider: number;
  /** narrowing of a shaped shade at height y of the unrolled one (1 = widest) */
  scale?: (y: number) => number;
}

/** centre of each copy of a text, with the stretch along x it may fill */
export function lithoTextSpots(t: LithoText, s: LithoTextSpace): { cx: number; cy: number; x0: number; x1: number }[] {
  const cy = s.H / 2 + t.y;
  const k0 = s.scale?.(cy) ?? 1, tx = t.x / k0, half = s.divider / 2 / k0;
  if (!s.lamp) return [{ cx: s.W / 2 + t.x, cy, x0: 0, x1: s.W }];
  if (t.place === 'pics') {
    const n = Math.max(1, s.panels), pw = s.W / n;
    return [...new Set(t.pics)].filter((k) => k >= 0 && k < n).map((k) => ({ cx: (k + 0.5) * pw + tx, cy, x0: k * pw + half, x1: (k + 1) * pw - half }));
  }
  const n = Math.max(1, Math.round(t.repeat));
  return Array.from({ length: n }, (_, k) => {
    const cx = (((s.W / 2 + tx + (k * s.W) / n) % s.W) + s.W) % s.W;
    // a copy never runs into the next one, or a long text into its own start
    return { cx, cy, x0: cx - s.W / n / 2, x1: cx + s.W / n / 2 };
  });
}

/** signed distance to the edge of the letters (mm, + inside) and the box round their ink, centred like the text */
interface SignedField {
  f: TextField;
  w: number;
  h: number;
  pad: number;
  sd: Float32Array;
  ink: { x0: number; x1: number; y0: number; y1: number } | null;
}
const PAD = 6; // room for the widest outline
export const MAX_EDGE = 5;
const signed = new WeakMap<TextField, SignedField>();

function signedField(f: TextField): SignedField {
  const old = signed.get(f);
  if (old) return old;
  const pad = Math.ceil(PAD * f.pxPerMm), w = f.w + 2 * pad, h = f.h + 2 * pad;
  const at = (k: number) => {
    const i = (k % w) - pad, j = Math.floor(k / w) - pad;
    return i < 0 || j < 0 || i >= f.w || j >= f.h ? 0 : f.dist[j * f.w + i];
  };
  const out = distanceTransform(w, h, (k) => at(k) > 0);
  const sd = new Float32Array(w * h);
  let i0 = w, i1 = -1, j0 = h, j1 = -1;
  for (let k = 0; k < sd.length; k++) {
    const d = at(k);
    sd[k] = d > 0 ? d : -Math.min(1e3, (out.data[k] - 0.5) / f.pxPerMm);
    if (d > 0) {
      const i = k % w, j = Math.floor(k / w);
      i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
    }
  }
  const X = (i: number) => (i - w / 2) / f.pxPerMm, Y = (j: number) => (h / 2 - j) / f.pxPerMm;
  const r = { f, w, h, pad, sd, ink: i1 < 0 ? null : { x0: X(i0), x1: X(i1 + 1), y0: Y(j1 + 1), y1: Y(j0) } };
  signed.set(f, r);
  return r;
}

function sample(s: SignedField, u: number, v: number): number {
  if (u < 0 || v < 0 || u > s.w - 1 || v > s.h - 1) return -1e3;
  const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const i1 = Math.min(s.w - 1, i + 1), j1 = Math.min(s.h - 1, j + 1), D = s.sd, w = s.w;
  return (D[j * w + i] * (1 - a) + D[j * w + i1] * a) * (1 - b) + (D[j1 * w + i] * (1 - a) + D[j1 * w + i1] * a) * b;
}

export interface LithoTextOpts {
  tMin: number;
  tMax: number;
  lamp: boolean;
  panels: number;
  divider: number;
  scale?: (y: number) => number;
  /** solid places the text must leave alone (rims that hold the lamp's hardware, the outer edge); a strip also stops at the frame */
  solid: (x: number, y: number, strip: boolean) => boolean;
}

/** how far left a box reaches where the shade narrows to `s` (never short of it when it lies to the right) */
const reach = (x: number, s: number) => (x < 0 ? x / s : x);

/** sets the texts into a lithophane's thickness map, in order: later ones lie on top */
export function applyLithoTexts(m: MachGrid, items: LithoText[], fields: Map<string, TextField>, o: LithoTextOpts): void {
  const W = m.widthMm, H = m.heightMm;
  // round a lamp the last column is the first one again
  const cols = o.lamp ? m.nx - 1 : m.nx;
  const soft = Math.max(m.dx, 0.15);
  const cover = (d: number) => Math.min(1, Math.max(0, d / soft + 0.5));
  for (const t of items) {
    const field = fields.get(rasterKey(t));
    if (!field || !t.text.trim()) continue;
    const s = signedField(field), ink = s.ink;
    if (!ink) continue;
    const front = t.tone === 'light' ? o.tMin : o.tMax, behind = t.tone === 'light' ? o.tMax : o.tMin;
    const edge = t.back === 'none' ? 0 : Math.min(MAX_EDGE, Math.max(0, t.edge));
    const th = (t.rotation * Math.PI) / 180, c = Math.cos(th), si = Math.sin(th);
    // box round the turned letters
    const pts = [[ink.x0, ink.y0], [ink.x1, ink.y0], [ink.x1, ink.y1], [ink.x0, ink.y1]].map(([x, y]) => [c * x - si * y, si * x + c * y]);
    const bx0 = Math.min(...pts.map((q) => q[0])), bx1 = Math.max(...pts.map((q) => q[0]));
    const by0 = Math.min(...pts.map((q) => q[1])), by1 = Math.max(...pts.map((q) => q[1]));
    const more = edge + soft, strip = t.back === 'strip';
    for (const spot of lithoTextSpots(t, { W, H, lamp: o.lamp, panels: o.panels, divider: o.divider, scale: o.scale })) {
      const j0 = Math.max(0, Math.floor((spot.cy + by0 - more) / m.dy)), j1 = Math.min(m.ny - 1, Math.ceil((spot.cy + by1 + more) / m.dy));
      const sc: number[] = [];
      let sMin = 1;
      for (let j = j0; j <= j1; j++) sMin = Math.min(sMin, (sc[j] = o.scale?.(j * m.dy) ?? 1));
      const xa = strip ? spot.x0 : Math.max(spot.x0, spot.cx + reach(bx0 - more, sMin)), xb = strip ? spot.x1 : Math.min(spot.x1, spot.cx - reach(-bx1 - more, sMin));
      for (let i = Math.ceil(xa / m.dx - 1e-6); i * m.dx < xb + 1e-6; i++) {
        const col = o.lamp ? ((i % cols) + cols) % cols : i;
        if (col < 0 || col >= cols) continue;
        for (let j = j0; j <= j1; j++) {
          const y = j === m.ny - 1 ? H : j * m.dy;
          if (o.solid(col * m.dx, y, strip)) continue;
          const px = (i * m.dx - spot.cx) * sc[j], py = y - spot.cy;
          const lx = c * px + si * py, ly = -si * px + c * py;
          const d = sample(s, lx * s.f.pxPerMm + s.w / 2 - 0.5, s.h / 2 - ly * s.f.pxPerMm - 0.5);
          const k = j * m.nx + col;
          const under = strip ? cover(Math.min(py - (by0 - edge), by1 + edge - py)) : t.back === 'outline' ? cover(d + edge) : 0;
          m.z[k] += (behind - m.z[k]) * under;
          m.z[k] += (front - m.z[k]) * cover(d);
        }
      }
    }
  }
  if (o.lamp) for (let j = 0; j < m.ny; j++) m.z[j * m.nx + cols] = m.z[j * m.nx];
}

/** after pictures were moved or taken out: the same texts on the same pictures (`to` = new place, or null when gone) */
export function remapPics(items: LithoText[], to: (k: number) => number | null): LithoText[] {
  return items.map((t) => ({ ...t, pics: t.pics.map(to).filter((k): k is number => k !== null) }));
}
