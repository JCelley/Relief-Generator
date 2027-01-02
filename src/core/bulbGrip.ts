/**
 * Collar that hangs a lamp shade on a BR40 flood bulb in a recessed ceiling light. The bulb is
 * unscrewed, the shade goes over its screw end and rests on the slope just above the bulb's widest
 * part. Measured on one bulb with test rings (mm). Heights here are from the bulb's widest part,
 * which sits about level with the ceiling; + is up, into the can.
 */
import type { ReliefParams } from './params';
import { isDome, lampShape, type LampShape } from './lampShape';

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
/** the cone down to the shade: how much higher its outside starts, so it is as thick as the wall */
const STEP = 1.5;

export const wantsBulb = (p: ReliefParams) => p.mode === 'lithophane' && p.lithoShape === 'lamp' && p.lampFitter === 'bulb' && !isDome(p);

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
  const rise = Math.max(2, (s.rt + p.lithoMax) * corner - OUT);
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

/** why this shade can't go on the bulb, or null */
export function bulbProblem(p: ReliefParams): string | null {
  if (p.lampFitter !== 'bulb') return null;
  if (isDome(p)) return 'a dome is closed at the bottom, so the bulb can\'t get in';
  const s = lampShape(p);
  let r = Infinity;
  for (let k = 0; k <= 400; k++) r = Math.min(r, s.at((s.S * k) / 400).r);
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
