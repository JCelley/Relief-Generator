/**
 * Collar that hangs a lamp shade on a BR40 flood bulb in a recessed ceiling light. The bulb is
 * unscrewed, the shade goes over its screw end and rests on the slope just above the bulb's widest
 * part. A dome is closed at the bottom, so the bulb can't go in that way: its collar ends in springy
 * fingers instead, which snap over the widest part when the dome is pushed up onto the bulb,
 * or is a thin ring with two bumps that bends slightly oval as it goes over. Measured on one bulb with test rings (mm). Heights here are from the bulb's widest part,
 * which sits about level with the ceiling; + is up, into the can.
 */
import type { ReliefParams } from './params';
import type { Mesh } from './mesh';
import { lampShape, type LampShape } from './lampShape';

/** [height, radius, slope] of the bulb from its widest part up to the grip */
const BULB: [number, number, number][] = [
  [0, 62.5, 0],
  [10.2, 61.5, -0.17],
  [16.1, 60, -0.4],
  [18.98, 58.5, -0.6],
];
/** the bulb they belong to, and how far its face hangs below its widest part; other sizes are scaled from it */
export const BULB_D = 125;
const BULB_FACE = 27.7;
/** room round the bulb inside the shade, so it can go in from below (on the diameter) */
const ROOM = 5;
/** inside of the collar beyond the bulb's widest radius, and its thickness */
const CLEAR = 2, WALL = 2.5;
/** the grip touches the (125 mm) bulb between these heights */
const GRIP: [number, number] = [15.3, 18.98];
/** air slots through the grip: how many, half their width, how deep */
const SLOTS = 8, SLOT_HALF = 4, SLOT_DEEP = 1.45;
/**
 * Fingers of a dome: how many, their width as a part of the space for each, thickness, the heights
 * (on a 125 mm bulb) of the narrowest part of the grip and of its lower end, and where they grow out
 * of the collar. About 1.9 mm of bend at the tip on 25 mm of length: under 1 % stretch.
 */
const FINGERS = 16, F_PART = 0.506, F_WALL = 1.8, F_PEAK = 14, F_LOW = 10.5, F_ROOT = -15;
/** the grip flares out this far above its narrowest part, to guide the bulb in */
const FLARE = 2.6;
/**
 * Dome without fingers: two wide bumps on opposite sides of a thin collar. Passing the bulb bends the
 * collar slightly oval; worked out for PETG (125 mm bulb, 150 mm dome) at about 18 N to push on and
 * 33 N to pull off, 0.5 % stretch. Three bumps would take three to four times that.
 */
const X_CLEAR = 2.5, X_WALL = 2, X_PEAK = 13, X_LOW = 10, X_HALF = 0.4;
/** least collar below the bulb for a dome: room for it to bend */
export const DOME_DROP = 19;
/** the cone down to the shade: how much higher its outside starts, so it is as thick as the wall */
const STEP = 1.5;

export const wantsBulb = (p: ReliefParams) => p.mode === 'lithophane' && p.lithoShape === 'lamp' && p.lampFitter === 'bulb';
/** least inside diameter of a shade for this bulb */
export const bulbMinD = (p: ReliefParams) => p.bulbDiameter + ROOM;
/** outside diameter of the collar, which has to go up into the can */
export const COLLAR_D = (p: ReliefParams) => p.bulbDiameter + 2 * (CLEAR + WALL);

/** radius of a bulb `D` mm across, h mm above its widest part */
export function bulbRadius(h: number, D = BULB_D): number {
  const s = D / BULB_D;
  h /= s;
  let i = 0;
  while (i < BULB.length - 2 && h > BULB[i + 1][0]) i++;
  const [a, ra, ma] = BULB[i], [b, rb, mb] = BULB[i + 1], d = b - a, t = (h - a) / d;
  return s * ((2 * t ** 3 - 3 * t * t + 1) * ra + (t ** 3 - 2 * t * t + t) * d * ma + (3 * t * t - 2 * t ** 3) * rb + (t ** 3 - t * t) * d * mb);
}

/** one outline point of the collar: radius, height, and what differs round it: air slots to `to`, or bumps rising from `to` */
export interface CrownRow {
  r: number;
  z: number;
  cut?: 'slots' | 'bumps';
  to?: number;
}

/** what is added on top of a shade: heights above the shade's top edge */
export interface BulbCrown {
  /** the bulb's widest part, and the top of the collar */
  widest: number;
  height: number;
  /** outline from the outside of the shade's top edge over the collar to its inside */
  rows: CrownRow[];
}

/** the inside of a snap-on grip, [height above the bulb's widest part, radius] from the top down: a flare, then along the bulb */
function snapGrip(p: ReliefParams, peak: number, low: number, inside: number): [number, number][] {
  const D = p.bulbDiameter, s = D / BULB_D, fit = p.bulbFit / 2;
  const out: [number, number][] = [[peak * s + FLARE, bulbRadius(peak * s, D) + FLARE]];
  for (let k = 0; k <= 6; k++) {
    const h = (peak + ((low - peak) * k) / 6) * s;
    out.push([h, bulbRadius(h, D)]);
  }
  return out.map(([h, r]) => [h, Math.min(inside, r + fit)]);
}

export function bulbCrown(p: ReliefParams, s: LampShape = lampShape(p)): BulbCrown {
  const D = p.bulbDiameter, k = D / BULB_D, IN = D / 2 + CLEAR, OUT = IN + WALL;
  const corner = s.sides ? 1 / Math.cos(Math.PI / s.sides) : 1;
  // no flatter than 45° even at the corners, so it prints without supports
  const rise = Math.max(2, ((s.hangs ? s.rb : s.rt) + p.lithoMax) * corner - OUT);
  const row = (r: number, z: number): CrownRow => ({ r, z });
  if (s.hangs) {
    const widest = STEP + rise + Math.max(DOME_DROP, p.bulbDrop);
    if (p.bulbSnap === 'flex') {
      const to = D / 2 + X_CLEAR, out = to + X_WALL, grip = snapGrip(p, X_PEAK, X_LOW, to), height = widest + grip[0][0];
      return {
        widest, height,
        rows: [row(out, STEP + rise), row(out, height), ...grip.map(([h, r]): CrownRow => ({ r, z: widest + h, cut: 'bumps', to })), row(to, widest + X_LOW * k - 4), row(to, rise)],
      };
    }
    // a plain ring that thins out inside the roots of the fingers
    const end = widest + F_ROOT;
    return { widest, height: widest + F_PEAK * k + FLARE, rows: [row(OUT, STEP + rise), row(OUT, end - 1.5), row(IN + F_WALL - 0.4, end), row(IN + 0.4, end), row(IN - 0.2, end - 0.6), row(IN - 0.2, rise)] };
  }
  const widest = STEP + rise + Math.max(0, p.bulbDrop), height = widest + GRIP[1] * k + 0.52;
  const fit = p.bulbFit / 2, to = bulbRadius(GRIP[0] * k, D) + SLOT_DEEP;
  const slot = (r: number, z: number): CrownRow => ({ r: r + fit, z, cut: 'slots', to });
  const rows = [row(OUT, STEP + rise), row(OUT, height - 0.5), row(OUT - 0.5, height)];
  // a little wider at the very end, where the first layer squeezes out
  rows.push(slot(bulbRadius(GRIP[1] * k, D) + 0.4, height));
  for (let q = 0; q <= 9; q++) {
    const h = (GRIP[1] + ((GRIP[0] - GRIP[1]) * q) / 9) * k;
    rows.push(slot(bulbRadius(h, D), widest + h));
  }
  rows.push(row(IN, widest + GRIP[0] * k - 5), row(IN, rise));
  return { widest, height, rows };
}

export const CROWN_STEP = STEP;

/** radius of a crown row in the direction a (radians) */
export function crownRadius({ r, cut, to = r }: CrownRow, a: number): number {
  if (!cut) return r;
  const q = (2 * Math.PI) / (cut === 'slots' ? SLOTS : 2), off = Math.abs(a - Math.round(a / q) * q);
  if (cut === 'slots') return off * to < SLOT_HALF ? Math.max(r, to) : r;
  return off < X_HALF ? to + (r - to) * Math.cos((Math.PI / 2) * (off / X_HALF)) ** 2 : to;
}

/** the fingers of a hanging dome, standing on their tips as they print; they overlap the collar's ring (none for a grip that flexes) */
export function bulbFingers(p: ReliefParams, s: LampShape = lampShape(p)): Mesh[] {
  if (p.bulbSnap === 'flex') return [];
  const { widest, height } = bulbCrown(p, s), IN = p.bulbDiameter / 2 + CLEAR, F_OUT = IN + F_WALL;
  const mid = (IN + F_OUT) / 2, pitch = (Math.PI * mid) / FINGERS - 0.02, half = pitch * F_PART; // pitch: half of one's space
  // [height, inside radius, half width], from the tip down
  const levels = snapGrip(p, F_PEAK, F_LOW, IN).map(([h, r]): [number, number, number] => [h, r, half]);
  // wider toward the collar at 45°, so the gaps between them close without supports
  levels.push([(F_LOW * p.bulbDiameter) / BULB_D - 3.5, IN, half], [F_ROOT + pitch - half, IN, half], [F_ROOT, IN, pitch], [F_ROOT - 2.2, IN, pitch]);
  const n = 8, per = 2 * (n + 1);
  return Array.from({ length: FINGERS }, (_, f) => {
    const pos: number[] = [], idx: number[] = [], quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
    for (const [h, r, w] of levels)
      for (const R of [r, F_OUT])
        for (let i = 0; i <= n; i++) {
          const a = ((f + 0.5) * 2 * Math.PI) / FINGERS + ((2 * i) / n - 1) * (w / mid);
          pos.push(R * Math.cos(a), R * Math.sin(a), height - widest - h);
        }
    const last = (levels.length - 1) * per, o = n + 1;
    for (let i = 0; i < n; i++) {
      quad(i, i + 1, o + i + 1, o + i);
      quad(last + i, last + o + i, last + o + i + 1, last + i + 1);
      for (let l = 0; l < last; l += per) {
        quad(l + i, l + per + i, l + per + i + 1, l + i + 1);
        quad(l + o + i, l + o + i + 1, l + per + o + i + 1, l + per + o + i);
      }
    }
    for (let l = 0; l < last; l += per) {
      quad(l, l + o, l + per + o, l + per);
      quad(l + n, l + per + n, l + per + o + n, l + o + n);
    }
    return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx), h: new Float32Array(pos.length / 3).fill(-1), topTris: 0 };
  });
}

/** why this shade can't go on the bulb, or null */
export function bulbProblem(p: ReliefParams): string | null {
  if (p.lampFitter !== 'bulb') return null;
  const s = lampShape(p);
  let r = s.hangs ? s.rb : Infinity;
  if (!s.hangs) for (let k = 0; k <= 400; k++) r = Math.min(r, s.at((s.S * k) / 400).r);
  const least = bulbMinD(p);
  return 2 * r < least - 0.1 ? `the shade must be at least ${+least.toFixed(1)} mm (${(least / 25.4).toFixed(2)}") wide inside everywhere, so the bulb can get in` : null;
}

/** the bulb itself for the preview, as outlines [radius, height above its widest part]: body and glowing face */
export function bulbOutline(D = BULB_D): { body: [number, number][]; face: [number, number][] } {
  const body: [number, number][] = [[0, 0], [BULB[0][1], 0]];
  for (let k = 1; k <= 12; k++) body.push([bulbRadius((18.98 * k) / 12), (18.98 * k) / 12]);
  // above the grip: a guess at the neck and the screw base, only for show
  body.push([45, 34], [30, 52], [18, 70], [13, 74], [13, 96], [0, 98]);
  const face: [number, number][] = [[0, -BULB_FACE]];
  for (let k = 1; k <= 12; k++) face.push([BULB[0][1] * Math.sin((Math.PI * k) / 24), -BULB_FACE * Math.cos((Math.PI * k) / 24)]);
  face.push([0, 0]);
  const k = D / BULB_D, size = (q: [number, number][]) => q.map(([r, h]): [number, number] => [r * k, h * k]);
  return { body: size(body), face: size(face) };
}
