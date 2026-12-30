/**
 * Openings of the lamp's lid, and the lid as a lithophane: a thin picture plate set into it, with
 * small vents round the edge. Lengths in mm; "radius" of a many-sided lid = to the middle of a side.
 */
import type { Grid } from './grid';
import type { LidStyle, ReliefParams } from './params';
import type { MachGrid } from './resample';
import type { TextField } from './text';
import { lithophaneGrid, lithoRange } from './litho';
import { lampShape } from './lampShape';
import { flip, maskedMesh, meshVolume, type Mesh } from './mesh';

export const LID_STYLES: [LidStyle, string][] = [
  ['sunburst', 'Sunburst'], ['swirl', 'Swirl'], ['flower', 'Flower'], ['holes', 'Round holes'], ['honeycomb', 'Honeycomb'],
  ['stars', 'Stars'], ['hearts', 'Hearts'], ['litho', 'Picture or text (lithophane)'],
];

type Pt = [number, number];
const TAU = 2 * Math.PI;

/** distance from the axis measured square to the nearest side (corner at +y), or plain when round */
export function lidRadius(sides: number, x: number, y: number): number {
  if (!sides) return Math.hypot(x, y);
  let m = -Infinity;
  for (let k = 0; k < sides; k++) {
    const a = Math.PI / 2 + ((k + 0.5) * TAU) / sides;
    m = Math.max(m, x * Math.cos(a) + y * Math.sin(a));
  }
  return m;
}

const disc = (x: number, y: number, r: number, n = 32): Pt[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i * TAU) / n), y + r * Math.sin((i * TAU) / n)]);
/** strip along a centre line, wider toward the end, with round ends */
function ribbon(line: Pt[], w0: number, w1: number): Pt[] {
  const n = line.length - 1, left: Pt[] = [], right: Pt[] = [];
  const at = (i: number): [Pt, number, number] => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(n, i + 1)];
    return [line[i], Math.atan2(b[1] - a[1], b[0] - a[0]), (w0 + ((w1 - w0) * i) / n) / 2];
  };
  for (let i = 0; i <= n; i++) {
    const [p, a, h] = at(i);
    left.push([p[0] - h * Math.sin(a), p[1] + h * Math.cos(a)]);
    right.push([p[0] + h * Math.sin(a), p[1] - h * Math.cos(a)]);
  }
  const cap = ([p, a, h]: [Pt, number, number], from: number): Pt[] => Array.from({ length: 7 }, (_, i) => {
    const t = a + from + ((i + 1) * Math.PI) / 8;
    return [p[0] + h * Math.cos(t), p[1] + h * Math.sin(t)];
  });
  // counter-clockwise: out along the right, round the far end, back along the left, round the near end
  return [...right, ...cap(at(n), -Math.PI / 2), ...left.reverse(), ...cap(at(0), Math.PI / 2)];
}

/** the openings of a lid whose holes may reach `R` from the axis, as separate outlines that leave printable webs */
export function lidOpenings(style: LidStyle, R: number, sides = 0): Pt[][] {
  const out: Pt[][] = [];
  if (style === 'litho') {
    // vents round the picture: R is the vents' outer edge
    const r = R - 2;
    if (!sides) {
      const n = Math.floor((TAU * r) / 8);
      for (let i = 0; i < n; i++) out.push(disc(r * Math.cos((i * TAU) / n), r * Math.sin((i * TAU) / n), 2, 20));
    } else {
      const half = r * Math.tan(Math.PI / sides) - Math.max(5, 3.6 / Math.cos(Math.PI / sides)), n = Math.max(1, Math.floor((2 * half) / 8) + 1), step = n > 1 ? (2 * half) / (n - 1) : 0;
      for (let k = 0; k < sides; k++) {
        const a = Math.PI / 2 + ((k + 0.5) * TAU) / sides;
        for (let i = 0; i < n; i++) {
          const s = n > 1 ? -half + i * step : 0;
          out.push(disc(r * Math.cos(a) - s * Math.sin(a), r * Math.sin(a) + s * Math.cos(a), 2, 20));
        }
      }
    }
    return out;
  }
  if (style === 'sunburst' || style === 'swirl') {
    // as many as keep the webs between them printable
    const v1 = R - 3, v0 = v1 * 0.577, twist = style === 'swirl' ? 0.9 : 0;
    // slanted slots need more room beside each other at the inner end
    const n = Math.max(style === 'swirl' ? 5 : 8, Math.round((TAU * v0) / (style === 'swirl' ? 12.5 : 9.4)));
    for (let i = 0; i < n; i++) {
      const line: Pt[] = Array.from({ length: twist ? 17 : 2 }, (_, k, m = twist ? 16 : 1) => {
        const r = v0 + ((v1 - v0) * k) / m, a = (i * TAU) / n + (twist * k) / m;
        return [r * Math.cos(a), r * Math.sin(a)];
      });
      out.push(ribbon(line, 4, 6));
    }
    return out;
  }
  if (style === 'flower') {
    const n = 8, c = 0.7 * R, w = Math.min(0.55 * R, ((TAU * c) / n - 3) * 0.84);
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n + Math.PI / n, r0 = 0.32 * R;
      const petal: Pt[] = [];
      for (let k = 0; k < 48; k++) {
        // an oval, drawn in to a point toward the middle
        const t = (k * TAU) / 48, u = (1 - Math.cos(t)) / 2;
        const r = r0 + (R - r0) * u, h = ((-Math.sin(t) * w) / 2) * Math.sqrt(u);
        petal.push([r * Math.cos(a) - h * Math.sin(a), r * Math.sin(a) + h * Math.cos(a)]);
      }
      out.push(petal);
    }
    out.push(disc(0, 0, 0.13 * R));
    return out;
  }
  // a shape on a honeycomb of centres
  const q = style === 'holes' ? 3 : style === 'honeycomb' ? 5 : Math.min(8, Math.max(4, R / 5.5));
  const pitch = style === 'holes' ? 8.5 : style === 'honeycomb' ? q * Math.sqrt(3) + 2.2 : Math.max(2.25 * q, 2 * q + 2);
  const shape = (x: number, y: number): Pt[] => {
    if (style === 'holes') return disc(x, y, q);
    if (style === 'honeycomb') return Array.from({ length: 6 }, (_, i) => [x + q * Math.cos(((i + 0.5) * TAU) / 6), y + q * Math.sin(((i + 0.5) * TAU) / 6)]);
    if (style === 'stars') return Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.45 * q : q, a = Math.PI / 2 + (i * TAU) / 10; return [x + r * Math.cos(a), y + r * Math.sin(a)]; });
    return Array.from({ length: 40 }, (_, i) => {
      const t = ((i + 0.5) * TAU) / 40;
      return [x - (q / 17) * 16 * Math.sin(t) ** 3, y + (q / 17) * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2)];
    });
  };
  const far = R / Math.cos(sides ? Math.PI / sides : 0), n = Math.ceil(far / pitch) + 2;
  for (let j = -2 * n; j <= 2 * n; j++)
    for (let i = -2 * n; i <= 2 * n; i++) {
      const x = pitch * (i + j / 2), y = pitch * (Math.sqrt(3) / 2) * j;
      if (Math.hypot(x, y) < far + pitch && lidRadius(sides, x, y) + q <= R + 1e-6) out.push(shape(x, y));
    }
  return out;
}

/** where a lithophane lid's vents end, and radius of the picture inside them */
export const lidVentR = (ri: number) => ri - 6;
export const lidPictureR = (ri: number) => ri - 12.5;
const LAP = 0.6; // the picture plate reaches this far into the lid
const PLATE_MAX = 4;

export interface LidPicture {
  mach: MachGrid;
  sides: number;
  /** a point of the picture (from its middle) in the lid's coordinates */
  toLid: (x: number, y: number) => Pt;
  /** the picture's turn on the lid, degrees counter-clockwise */
  turn: number;
  /** half the width of the square the picture lies in; radius of its edge */
  half: number;
  r: number;
}

export const lidPictureHalf = (p: ReliefParams) => {
  const s = lampShape(p), r = lidPictureR(s.rt) + LAP;
  return s.sides ? r / Math.cos(Math.PI / s.sides) : r;
};

/** thickness map of the lid's picture; without a picture the plate sets off the texts */
export function lidPicture(lum: Grid | null, p: ReliefParams, texts?: Map<string, TextField>, spacing = p.lithoGrid): LidPicture {
  const s = lampShape(p), r = lidPictureR(s.rt) + LAP, half = lidPictureHalf(p);
  const items = p.lithoTexts.filter((t) => t.place === 'lid');
  const bare = items.length && items[0].tone === 'dark' ? 1 : 0;
  const { tMin, tMax } = lithoRange({ ...p, lithoMax: Math.min(PLATE_MAX, p.lithoMax) });
  const grid = lum ?? { w: 64, h: 64, data: new Float32Array(4096) };
  const q: ReliefParams = { ...p, lithoShape: 'flat', lithoHole: 0, lithoBorder: 0, widthMm: 2 * half, lithoMin: tMin, lithoMax: tMax, lithoGrid: Math.max(0.1, spacing), lithoTexts: [] };
  const edge = LAP + Math.max(0.8, Math.min(p.lithoBorder, 4));
  // the picture's bottom edge runs along a side, the first one when the lid is on as the app shows it
  const turn = s.sides ? 180 / s.sides - (s.sides % 2 ? 180 : 0) : 0;
  const c = Math.cos((turn * Math.PI) / 180), si = Math.sin((turn * Math.PI) / 180);
  const toLid = (x: number, y: number): Pt => [c * x - si * y, si * x + c * y];
  const solid = (x: number, y: number, rim: number) => lidRadius(s.sides, ...toLid(x - half, y - half)) > r - rim;
  const mach = lithophaneGrid(grid, { ...q, lithoTexts: items }, 0, texts, {
    solid: (x, y) => solid(x, y, edge),
    keep: (x, y, strip) => solid(x, y, strip ? edge : LAP + 0.6),
    flat: lum ? undefined : bare ? tMin : tMax,
  });
  return { mach, sides: s.sides, toLid, turn, half, r };
}

/** the picture plate in the lid's coordinates: its flat outside level with the lid's top at height `top`, the picture on the inside */
export function lidPlate(l: LidPicture, top: number): Mesh {
  const m = maskedMesh(l.mach, (x, y) => lidRadius(l.sides, ...l.toLid(x - l.half, y - l.half)) - l.r, (x, y, h) => [...l.toLid(x - l.half, y - l.half), top - h]);
  if (meshVolume(m) < 0) flip(m);
  return m;
}
