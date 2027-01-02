/**
 * Collar that hangs a lamp shade on a BR40 flood bulb in a recessed ceiling light. The bulb is
 * unscrewed, the shade goes over its screw end and rests on the slope just above the bulb's widest
 * part. A dome is closed at the bottom, so the bulb can't go in that way: its collar ends in springy
 * fingers instead, which snap over the widest part when the dome is pushed up onto the bulb. Measured on one bulb with test rings (mm). Heights here are from the bulb's widest part,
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
/** the bulb's widest part, and how far its face hangs below that */
export const BULB_D = 125;
const BULB_FACE = 27.7;
/** everything below the grip must let the bulb in from below (inside diameter) */
export const BULB_MIN_D = 130;
/** collar: inside and outside radius, and its top above the bulb's widest part */
const IN = 64.5, OUT = 67, TOP = 19.5;
export const COLLAR_D = 2 * OUT;
/** the grip touches the bulb between these heights */
const GRIP: [number, number] = [15.3, 18.98];
/** air slots through the grip: how many, half their width, how deep */
const SLOTS = 8, SLOT_HALF = 4, SLOT_R = 61.7;
/**
 * Fingers of a dome: how many, half their width, inside and outside radius, the heights of their
 * tips, of the narrowest part of the grip and of its lower end, and where they grow out of the collar.
 * About 1.9 mm of bend at the tip on 25 mm of length and 1.8 mm of thickness: under 1 % stretch.
 */
const FINGERS = 16, F_HALF = 6.5, F_IN = 64.5, F_OUT = 66.3, F_TOP = 16.6, F_PEAK = 14, F_LOW = 10.5, F_ROOT = -15;
/** least collar below the bulb for a dome: room for the fingers and the ring they stand on */
export const FINGER_DROP = 19;
/** the cone down to the shade: how much higher its outside starts, so it is as thick as the wall */
const STEP = 1.5;

export const wantsBulb = (p: ReliefParams) => p.mode === 'lithophane' && p.lithoShape === 'lamp' && p.lampFitter === 'bulb';

/** radius of the bulb h mm above its widest part */
export function bulbRadius(h: number): number {
  let i = 0;
  while (i < BULB.length - 2 && h > BULB[i + 1][0]) i++;
  const [a, ra, ma] = BULB[i], [b, rb, mb] = BULB[i + 1], d = b - a, t = (h - a) / d;
  return (2 * t ** 3 - 3 * t * t + 1) * ra + (t ** 3 - 2 * t * t + t) * d * ma + (3 * t * t - 2 * t ** 3) * rb + (t ** 3 - t * t) * d * mb;
}

/** what is added on top of a shade: heights above the shade's top edge */
export interface BulbCrown {
  /** the bulb's widest part, and the top of the collar */
  widest: number;
  height: number;
  /** outline from the outside of the shade's top edge over the collar to its inside: [radius, height, air slots cut here] */
  rows: [number, number, boolean][];
}

export function bulbCrown(p: ReliefParams, s: LampShape = lampShape(p)): BulbCrown {
  const corner = s.sides ? 1 / Math.cos(Math.PI / s.sides) : 1;
  // no flatter than 45° even at the corners, so it prints without supports
  const rise = Math.max(2, ((s.hangs ? s.rb : s.rt) + p.lithoMax) * corner - OUT);
  if (s.hangs) {
    // a plain ring that thins out inside the roots of the fingers
    const widest = STEP + rise + Math.max(FINGER_DROP, p.bulbDrop), end = widest + F_ROOT;
    return { widest, height: widest + F_TOP, rows: [[OUT, STEP + rise, false], [OUT, end - 1.5, false], [F_OUT - 0.4, end, false], [F_IN + 0.4, end, false], [F_IN - 0.2, end - 0.6, false], [F_IN - 0.2, rise, false]] };
  }
  const widest = STEP + rise + Math.max(0, p.bulbDrop), height = widest + TOP;
  const fit = p.bulbFit / 2;
  const rows: BulbCrown['rows'] = [[OUT, STEP + rise, false], [OUT, height - 0.5, false], [OUT - 0.5, height, false]];
  // a little wider at the very end, where the first layer squeezes out
  rows.push([bulbRadius(GRIP[1]) + 0.4 + fit, height, true]);
  for (let k = 0; k <= 9; k++) {
    const h = GRIP[1] + ((GRIP[0] - GRIP[1]) * k) / 9;
    rows.push([bulbRadius(h) + fit, widest + h, true]);
  }
  rows.push([IN, widest + GRIP[0] - 5, false], [IN, rise, false]);
  return { widest, height, rows };
}

export const CROWN_STEP = STEP;

/** radius of a crown row in the direction a (radians) */
export function crownRadius([r, , slots]: BulbCrown['rows'][number], a: number): number {
  if (!slots) return r;
  const q = (2 * Math.PI) / SLOTS, off = Math.abs(a - Math.round(a / q) * q);
  return off * SLOT_R < SLOT_HALF ? Math.max(r, SLOT_R) : r;
}

/** the fingers of a hanging dome, standing on their tips as they print; they overlap the collar's ring */
export function bulbFingers(p: ReliefParams, s: LampShape = lampShape(p)): Mesh[] {
  const { widest, height } = bulbCrown(p, s), fit = p.bulbFit / 2;
  const mid = (F_IN + F_OUT) / 2, pitch = (Math.PI * mid) / FINGERS - 0.02; // half of one
  // [height, inside radius, half width], from the tip down
  const levels: [number, number, number][] = [[F_TOP, bulbRadius(F_PEAK) + F_TOP - F_PEAK, F_HALF]];
  for (let k = 0; k <= 6; k++) {
    const h = F_PEAK + ((F_LOW - F_PEAK) * k) / 6;
    levels.push([h, bulbRadius(h), F_HALF]);
  }
  for (const l of levels) l[1] = Math.min(F_IN, l[1] + fit);
  // wider toward the collar at 45°, so the gaps between them close without supports
  levels.push([F_LOW - 3.5, F_IN, F_HALF], [F_ROOT + pitch - F_HALF, F_IN, F_HALF], [F_ROOT, F_IN, pitch], [F_ROOT - 2.2, F_IN, pitch]);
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
  return 2 * r < BULB_MIN_D - 0.1 ? `the shade must be at least ${BULB_MIN_D} mm wide inside everywhere, so the bulb can get in` : null;
}

/** the bulb itself for the preview, as outlines [radius, height above its widest part]: body and glowing face */
export function bulbOutline(): { body: [number, number][]; face: [number, number][] } {
  const body: [number, number][] = [[0, 0], [BULB[0][1], 0]];
  for (let k = 1; k <= 12; k++) body.push([bulbRadius((18.98 * k) / 12), (18.98 * k) / 12]);
  // above the grip: a guess at the neck and the screw base, only for show
  body.push([45, 34], [30, 52], [18, 70], [13, 74], [13, 96], [0, 98]);
  const face: [number, number][] = [[0, -BULB_FACE]];
  for (let k = 1; k <= 12; k++) face.push([BULB[0][1] * Math.sin((Math.PI * k) / 24), -BULB_FACE * Math.cos((Math.PI * k) / 24)]);
  face.push([0, 0]);
  return { body, face };
}
