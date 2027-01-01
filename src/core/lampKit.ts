import type { CrossSection, Manifold, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import type { Mesh } from './mesh';
import type { LidStyle, ReliefParams } from './params';
import { lithoRange } from './litho';
import { isPolygon, lampShape } from './lampShape';
import { lidOpenings, lidPictureR, lidVentR } from './lampLid';

/**
 * Snap-together base and lid for a lithophane lamp shade, sized from the shade and lit by an LED
 * puck light. The base grips the puck with four spring arms; spring fingers on the base and the
 * lid click into a groove just inside each end of the shade (see SHADE_GROOVE).
 *
 * The spinning base is the same lamp with a ball bearing under the puck: see FOOT and below.
 *
 * All lengths in mm. The proportions come from a printed and tested lamp: 127 mm inside
 * diameter, 3 mm walls, 59.52 × 8.11 mm puck.
 */

/** the puck light the defaults are measured from */
export const PUCK_LIGHT = {
  name: '3DZWMAN LED Lamp Kit 001',
  asin: 'B0FKN4GW44',
  url: 'https://www.amazon.com/dp/B0FKN4GW44',
  diameter: 59.52,
  height: 8.11,
} as const;

/** ball bearings a spinning base can run on */
export const BEARINGS = {
  /** one thin ring under the puck, wide enough inside for the cord's plug */
  '6810': { name: '6810ZZ', count: 1, bore: 50, od: 65, width: 7, screws: 4 },
  /** skate bearings lying flat on posts, as rollers around the cord */
  '608': { name: '608', count: 3, bore: 8, od: 22, width: 7, screws: 3 },
} as const;
const BEARING = BEARINGS['6810'], SKATE = BEARINGS['608'];
/** screws that hold the spinning base together */
export const SPIN_SCREWS = 'M3×16 pan-head or socket-head screws';

/** a pack of those screws to order */
export const SCREW_PACK = {
  name: 'uxcell M3×16 Phillips pan-head screws, stainless, 100 pieces',
  asin: 'B07ML9VHRT',
  url: 'https://www.amazon.com/dp/B07ML9VHRT',
} as const;

/** a pack of 608 skate bearings to order */
export const SKATE_PACK = {
  name: '608ZZ metal-shielded ball bearings, 8 × 22 × 7 mm, 10 pieces',
  asin: 'B07DZDLB3N',
  url: 'https://www.amazon.com/dp/B07DZDLB3N',
} as const;

/** stick-on rubber feet the pockets under the spinning base's foot are made for */
export const RUBBER_FEET = {
  name: 'llxieym Clear Rubber Feet, 300 pieces',
  asin: 'B073W1B3G1',
  url: 'https://www.amazon.com/dp/B073W1B3G1',
  diameter: 8.5,
  height: 2.5,
  count: 4,
} as const;
/** their pockets: [diameter, depth]; the feet stand out 1.7 mm, more than a thin foot warps */
const FEET_POCKET = [RUBBER_FEET.diameter + 0.7, 0.8] as const;

/** groove inside each end of the shade: [depth into the wall, distance from the end], end first */
export const SHADE_GROOVE: readonly [number, number][] = [[0, 0.55], [0.8, 1.6], [0.8, 2.0], [0, 3.05]];
/** solid band the shade needs at each end: as deep as it sits in the base and the lid */
export const KIT_GRIP = 4;
/** thinnest shade edge that still has a wall behind the groove */
export const KIT_MIN_WALL = 2;

/** clearance each side of the shade, and how far the snaps of base and lid reach into the 0.8 mm groove */
const CLIP = {
  loose: { gap: 0.35, base: 0.4, lid: 0.55 },
  // the bumps fill the groove, so nothing rattles
  snug: { gap: 0.25, base: 0.7, lid: 0.8 },
  // and press against its bottom
  tight: { gap: 0.2, base: 0.9, lid: 0.95 },
} as const;
const PUCK_GAP = 0.15;
const SQUEEZE = 0.3; // arm pads press this far into the puck's side
const HOOK = 0.6; // and hook over its rim by this much more
const SLOT = 1.6; // slot behind each arm
const FINGER_T = 1.2;
const FINGER_PIT = 14.2; // depth of the pit a base finger stands in: sets its springiness
const RING_T = 2.6;
export const LID_H = 16;
const LID_PLATE = 4;
const MIN_TOP = 60;
const CORD_W = 3.4;
const SEGS = 192;

/**
 * Spinning base, heights above the table. The foot, the bearing's inner ring, a spacer and the
 * puck tray are screwed together and stand still, with the cord going down through the middle. The
 * turntable rests on the bearing's outer ring and carries the shade. Lifted by the lid, it
 * rises until it catches under the tray, and so takes the foot along.
 *
 * On skate bearings the turntable's cone rests on the outer edges of three rollers instead. They
 * drop onto posts and stay loose; the tray is screwed straight to a taller hub between them.
 */
const FOOT = 5.5;
const BEAR0 = 6.3; // bearing's lower face
const BEAR1 = BEAR0 + BEARING.width;
const TURN0 = 6.5; // turntable's lower face
const CONE0 = BEAR1 - 0.4; // 45° cone that sits on the outer ring's rounded edge
/** skate: bearings, hub and all above them sit this much higher, or the turntable can rub on the foot */
const SKATE_UP = 0.76;
const SKATE_R = 27; // the rollers' centres: leaves a 26 mm hole for the cord's plug
/** the turntable's pocket (loose: the cone above it does the centring) and hole (clear of the bearing's shield) */
const RACE = {
  '6810': { pocket: BEARING.od / 2 + 0.2, web: 31 },
  '608': { pocket: SKATE_R + SKATE.od / 2 + 0.2, web: SKATE_R + SKATE.od / 2 - 1.5 },
} as const;
const WEB1 = 15.5;
const TRAY0 = 16.2;
const TRAY_FLOOR = 4.6;
const TRAY_GAP = 1; // between the tray and the turntable around it
const HUB_R = BEARING.bore / 2 - 0.1;
const CLAMP_R = 26.5; // touches the inner ring only
const SCREW_R = 20.5;
const TUBE_R = 21.9;
const SPIN_MIN_PUCK = 52; // the screws sit under the puck, inside its spring arms

/** one end of the shade and the part that clicks onto it; radii of a many-sided one run to the middle of a side */
export interface KitEnd {
  /** the shade's inside and outside radius there */
  ri: number;
  ro: number;
  /** outside radius of the part, and of its slim rim round the shade */
  r: number;
  rimR: number;
  ringR: number;
  fingerW: number;
  snaps: number;
  /** how far its snaps reach into the groove */
  reach: number;
}

export interface KitDims {
  /** the base has a bearing: the shade and lid turn by hand */
  spin: boolean;
  bearing: ReliefParams['lampBearing'];
  /** added to the heights above the foot's plate (BEAR0 to TRAY0) */
  up: number;
  /** many-sided shade: its number of sides (0 = round) */
  sides: number;
  /** clearance each side of the shade */
  gap: number;
  /** bottom of the shade, for the base */
  bottom: KitEnd;
  /** its top, for the lid; null = closed (a dome) */
  top: KitEnd | null;
  shadeH: number;
  puckR: number;
  puckH: number;
  /** height of the puck's underside, height of the shade's seat, top of the base's rim */
  floor: number;
  deck: number;
  baseTop: number;
  armT: number;
  lidStyle: LidStyle;
  /** height of the whole lamp on the table */
  total: number;
}

const armThickness = (puckR: number, deck: number) =>
  Math.min(2.4, Math.max(1.2, 1.8 * (puckR / 29.76) * Math.cbrt(13 / deck)));

export const wantsKit = (p: ReliefParams) => p.mode === 'lithophane' && p.lithoShape === 'lamp' && (p.lampFitter === 'snap' || p.lampFitter === 'spin');
export const isSpinKit = (p: ReliefParams) => wantsKit(p) && p.lampFitter === 'spin' && !isPolygon(p);

export function kitDims(p: ReliefParams): KitDims {
  const s = lampShape(p), t = lithoRange(p).tMax, clip = CLIP[p.lampClip] ?? CLIP.snug, sides = s.sides;
  const end = (ri: number, lid: boolean): KitEnd => {
    const ro = ri + t, side = sides ? 2 * ri * Math.tan(Math.PI / sides) : 0;
    // round: multiples of 4 keep the base's fingers clear of the cord channel and the air path
    const snaps = sides
      ? sides * (sides < (lid ? 6 : 4) ? 2 : 1)
      : lid ? Math.min(12, Math.max(6, 2 * Math.round((Math.PI * ri) / 66))) : ri >= 95 ? 8 : 4;
    return {
      ri, ro, r: ro + 7.5, rimR: ro + clip.gap + 3.4, ringR: ri - clip.gap, snaps,
      // flat finger faces must clear the round inside wall at their corners
      fingerW: sides ? Math.min(12, 0.4 * side) : Math.min(12, 2 * Math.sqrt(0.3 * (2 * ri - 0.7))),
      // the lid carries the whole lamp when it is picked up by the top
      reach: lid ? clip.lid : clip.base,
    };
  };
  const puckR = p.puckDiameter / 2, puckH = p.puckHeight;
  // the lit face ends up 0.11 mm above the deck; a thin puck gets a thicker floor instead of a
  // lower base, so the fingers keep their length
  const spin = isSpinKit(p);
  const up = spin && p.lampBearing === '608' ? SKATE_UP : 0;
  const floor = spin ? TRAY0 + up + TRAY_FLOOR : Math.max(5, 13.11 - puckH);
  const deck = floor + puckH - 0.11;
  return {
    spin, bearing: p.lampBearing, up, puckR, puckH, floor, deck,
    sides, gap: clip.gap, bottom: end(s.rb, false), top: s.dome ? null : end(s.rt, true),
    shadeH: p.lampHeight, lidStyle: p.lampLid,
    baseTop: deck + KIT_GRIP,
    armT: armThickness(puckR, spin ? deck - TRAY0 - up : deck),
    total: deck + p.lampHeight + (s.dome ? t : LID_H - KIT_GRIP),
  };
}

/** smallest shade (inside diameter) whose base has room for this puck, its arms and the fingers */
export function minKitDiameter(puckDiameter: number, puckHeight: number, spin: ReliefParams['lampBearing'] | null = null): number {
  if (spin) {
    const arms = puckDiameter / 2 + PUCK_GAP + armThickness(puckDiameter / 2, TRAY_FLOOR + puckHeight - 0.11) + SLOT + 2;
    // 10: room beside the puck for the cord to bend down
    return Math.ceil(2 * (Math.max(puckDiameter / 2 + 10, arms, RACE[spin].web + 2.5) + TRAY_GAP + 5.7));
  }
  const deck = Math.max(5, 13.11 - puckHeight) + puckHeight - 0.11;
  return Math.ceil(2 * (puckDiameter / 2 + PUCK_GAP + armThickness(puckDiameter / 2, deck) + SLOT + 2 + 3.7));
}

export interface KitIssue {
  title: string;
  text: string;
  /** the setting at fault and the smallest value that works */
  key: 'lampDiameter' | 'lampTopDiameter' | 'lithoMax' | 'puckDiameter';
  value: number;
}

/** what stops a base and lid from being made with these settings, or null */
export function kitIssue(p: ReliefParams, len: (mm: number) => string = (mm) => `${mm} mm`): KitIssue | null {
  const spin = isSpinKit(p);
  if (spin && p.puckDiameter < SPIN_MIN_PUCK)
    return {
      title: 'Puck light too small for the spinning base',
      text: `The screws of the spinning base sit under the puck, so it needs to be at least ${len(SPIN_MIN_PUCK)} across. Yours is ${len(p.puckDiameter)}. For a smaller light use the snap-on base.`,
      key: 'puckDiameter',
      value: SPIN_MIN_PUCK,
    };
  const min = minKitDiameter(p.puckDiameter, p.puckHeight, spin ? p.lampBearing : null);
  if (p.lampDiameter < min)
    return {
      title: 'Lamp diameter too small for this puck light',
      text: `A ${len(p.puckDiameter)} puck light${spin ? ' on a spinning base' : ''} needs a lamp diameter of at least ${len(min)}. Yours is ${len(p.lampDiameter)}, so the base and lid can't be made.`,
      key: 'lampDiameter',
      value: min,
    };
  const s = lampShape(p);
  if (!s.dome && !s.straight && 2 * s.rt < MIN_TOP)
    return {
      title: 'Shade too narrow at the top for the lid',
      text: `The lid needs a top diameter of at least ${len(MIN_TOP)}. Yours is ${len(2 * s.rt)}.`,
      key: 'lampTopDiameter',
      value: MIN_TOP,
    };
  if (lithoRange(p).tMax < KIT_MIN_WALL)
    return {
      title: 'Shade too thin for the base and lid',
      text: `They need a max thickness of at least ${len(KIT_MIN_WALL)}, because their groove is cut into the shade's edge.`,
      key: 'lithoMax',
      value: KIT_MIN_WALL,
    };
  return null;
}

export function kitProblem(p: ReliefParams): string | null {
  const i = kitIssue(p);
  return i && `${i.title}. ${i.text}`;
}

type Pt = [number, number];
const D = Math.PI / 180;

/** points of an arc from a to b (both left out) with radius rad; ccw = turning left */
function arc(a: Pt, b: Pt, rad: number, ccw: boolean, n = 12): Pt[] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const c = Math.hypot(dx, dy);
  const h = Math.sqrt(Math.max(0, rad * rad - (c * c) / 4)) * (ccw ? 1 : -1);
  const ox = (a[0] + b[0]) / 2 - (dy / c) * h, oy = (a[1] + b[1]) / 2 + (dx / c) * h;
  const t0 = Math.atan2(a[1] - oy, a[0] - ox);
  let sweep = Math.atan2(b[1] - oy, b[0] - ox) - t0;
  if (ccw && sweep < 0) sweep += 2 * Math.PI;
  if (!ccw && sweep > 0) sweep -= 2 * Math.PI;
  const out: Pt[] = [];
  for (let k = 1; k < n; k++) out.push([ox + rad * Math.cos(t0 + (sweep * k) / n), oy + rad * Math.sin(t0 + (sweep * k) / n)]);
  return out;
}

export interface LampKit {
  /** snap-on: the base; spinning: the turntable the shade clicks into */
  base: Mesh;
  /** none on a dome; a lithophane lid still needs its picture plate (joinLid) */
  lid: Mesh | null;
  puck: Mesh;
  lens: Mesh;
  /** the parts of a spinning base that stand still; `fit` = the bearing's seats alone, to test print */
  spin?: { foot: Mesh; spacer?: Mesh; tray: Mesh; bearing: Mesh; fit: Mesh };
}

/** solids of the kit in their own coordinates (all parts: bottom at Z = 0; lid: open face at Z = 0, plate up) */
export function buildKit(wasm: ManifoldToplevel, d: KitDims): LampKit {
  const { CrossSection: CS, Manifold: MF } = wasm;
  // WASM objects are not garbage collected: keep every one and free them at the end
  const bin: { delete(): void }[] = [];
  const k = <T extends { delete(): void }>(o: T): T => {
    bin.push(o);
    return o;
  };
  const poly = (pts: Pt[]) => k(CS.nonZero([pts as SimplePolygon]));
  const circle = (r: number) => k(CS.circle(r, SEGS));
  // parts that follow a many-sided shade have its sides, with a corner at +y where the cord comes out
  const N = d.sides, cos = N ? Math.cos(Math.PI / N) : 1;
  const like = (r: number) => (N ? k(k(CS.circle(r / cos, N)).rotate(90)) : circle(r));
  const turnedLike = (pts: Pt[]) => (N ? k(k(poly(pts.map(([r, z]): Pt => [r / cos, z])).revolve(N)).rotate(0, 0, 90)) : turned(pts));
  const ringOf = (a: number, b: number) => k(circle(a).subtract(circle(b)));
  const rect = (w: number, h: number, x: number, y: number) => poly([[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]]);
  /** prism from z0 to z1 */
  const prism = (c: CrossSection, z0: number, z1: number) => k(k(c.extrude(z1 - z0)).translate(0, 0, z0));
  const turned = (pts: Pt[]) => k(poly(pts).revolve(SEGS));
  /** (r, z) outline, `w` wide, standing at `deg` around the axis */
  const blade = (pts: Pt[], w: number, deg: number) => k(k(k(poly(pts).extrude(w, 0, 0, 1, true)).rotate(90, 0, 0)).rotate(0, 0, deg));
  const around = (n: number, f: (i: number) => Manifold) => Array.from({ length: n }, (_, i) => f(i));
  const wedge = (a: number, b: number, R: number) => poly([[0, 0], [R * Math.cos(a * D), R * Math.sin(a * D)], [R * Math.cos(b * D), R * Math.sin(b * D)]]);
  const slot = (x0: number, x1: number, w0: number, w1 = w0) => k(CS.hull([k(circle(w0 / 2).translate(x0, 0)), k(circle(w1 / 2).translate(x1, 0))]));
  const make = (body: Manifold, cuts: Manifold[], adds: Manifold[]) => {
    const cut = k(body.subtract(k(MF.union(cuts))));
    return k(MF.union([cut, ...adds]));
  };

  /**
   * Spring finger rooted at zRoot with its tip at zTip (either way up). The bump sits 2.2 mm from
   * the tip, level with the shade's groove, and its leading slope starts `lead` from the tip; everything is placed from the shade's inside wall.
   */
  const finger = (e: KitEnd, zRoot: number, zTip: number, lead: number, at: Snap) => {
    const { fingerW: w, reach, ri } = e, deg = 0;
    const up = zTip > zRoot ? 1 : -1;
    const f = ri - 0.5; // front face
    const b = f - FINGER_T;
    const t = (v: number) => zTip - up * v;
    const stem = blade([[b - 0.6, zRoot - up * 0.8], [b - 0.6, zRoot], [b, zRoot + up * 0.8], [b, zTip], [f - 0.4, zTip], [f, t(0.5)], [f, zRoot + up * 0.8], [f + 0.6, zRoot], [f + 0.6, zRoot - up * 0.8]], w, deg);
    const bump = blade([[f - 0.4, t(lead)], [f, t(lead)], [ri + reach, t(2.05)], [ri + reach, t(2.35)], [f, t(3.7)], [f - 0.4, t(3.7)]], w / 2, deg);
    return at(k(stem.add(bump)));
  };
  const pit = (e: KitEnd, z0: number, z1: number, at: Snap) => at(prism(rect(4.25, e.fingerW + 1.8, e.ri - 1.575, 0), z0, z1));

  const B0 = d.bottom;
  const out = (B0.r + 5) / cos; // past the outside
  const over = 1; // cuts run this far past open faces
  const seatOf = (e: KitEnd) => k(like(e.ro + d.gap).subtract(like(e.ringR)));
  const wellOf = (e: KitEnd) => like(e.ringR - RING_T);
  const seat = seatOf(B0), well = wellOf(B0);
  const inner = B0.ri - 5.7; // cuts through the deck stay inside the finger pits

  // ---- base ------------------------------------------------------------------------------------
  // z of the turntable or the base: from its own underside; the puck's holder likewise
  const lift = d.spin ? TURN0 + d.up : 0;
  const T = d.baseTop - lift, seatZ = d.deck - lift;
  const grip = d.spin ? 12 : 4.5; // height of the upright band at the bottom
  const a: Pt = [B0.r - 1.5, grip + 1.5], b: Pt = [B0.rimR, seatZ - 1];
  const hollow = Math.max(9, 1.4 * Math.hypot(a[0] - b[0], a[1] - b[1]));
  const baseBody = turnedLike([
    [0, 0], [B0.r - 0.6, 0], [B0.r, 0.6], [B0.r, grip], ...arc([B0.r, grip], a, 1.5, true), a, ...arc(a, b, hollow, false), b,
    [B0.rimR, T - 1.2], ...arc([B0.rimR, T - 1.2], [B0.rimR - 1.2, T], 1.2, true), [B0.rimR - 1.2, T], [0, T],
  ]);
  const trayR = inner - TRAY_GAP;
  const holderR = d.spin ? trayR - 1.5 : inner; // the puck's cut-outs stay inside this
  const inR = d.puckR + PUCK_GAP, outR = inR + d.armT;
  const nw = 14 * Math.min(1, d.puckR / 29.76);
  const n1 = Math.min(d.puckR + 6.24, holderR - nw / 2), n0 = Math.min(d.puckR - 1.76, n1 - 0.01);
  const notch = slot(n0, n1, nw);
  const relief0 = d.puckR - 2.76, relief1 = Math.min(d.puckR + 11.24, holderR);
  const big = 2 * outR + 10;
  const armSlits = k(CS.union([
    k(ringOf(outR + SLOT, outR).intersect(wedge(24, 68, big))),
    k(ringOf(outR + SLOT, inR - 1.2).intersect(wedge(66, 68, big))),
    k(ringOf(inR, inR - 1.2).intersect(wedge(24, 68, big))),
  ]));
  const holder0 = d.spin ? TRAY0 + d.up : 0;
  const floor = d.floor - holder0, deck = d.deck - holder0;
  const topP = floor + d.puckH, pr = d.puckR;
  const hook: Pt[] = [
    [outR, floor + 0.5], [outR, topP + 2.5], [pr + 0.6, topP + 2.5], [pr - SQUEEZE - HOOK, topP + 1], [pr - SQUEEZE - HOOK, topP - 0.1 + HOOK],
    [pr - SQUEEZE, topP - 0.1], [pr - SQUEEZE, floor + 1.1], [inR + 0.15, floor + 0.5],
  ];
  type Snap = (m: Manifold) => Manifold;
  /** where snap i of an end goes: spread evenly, or one or two to a side */
  const snapAt = (e: KitEnd, i: number, from: number): Snap => {
    if (!N) return (m) => k(m.rotate(0, 0, from + ((i + 0.5) * 360) / e.snaps));
    const two = e.snaps > N, w = 2 * e.ri * Math.tan(Math.PI / N);
    const deg = 90 + ((i % N) + 0.5) * (360 / N), shift = two ? (i < N ? -w / 4 : w / 4) : 0;
    return (m) => k(k(m.translate(0, shift, 0)).rotate(0, 0, deg));
  };
  const pitZ = T - FINGER_PIT;
  const hooks = around(4, (i) => blade(hook, 5, 61 + 90 * i));
  const baseFingers = around(B0.snaps, (i) => finger(B0, pitZ, T, 0.7, snapAt(B0, i, 90)));
  /** cut-outs that hold the puck, its cord and the arms, in a holder with its top at `top` */
  const puckCuts = (top: number) => [
    prism(circle(inR), floor, top),
    prism(notch, -over, top),
    prism(k(notch.rotate(180)), -over, top),
    prism(circle(d.spin ? 13 : Math.min(13, 0.45 * pr)), -over, top), // spinning: the cord's plug goes down here,
    ...around(4, (i) => k(prism(armSlits, -over, top).rotate(0, 0, 90 * i))),
  ];
  const shadeCuts = [
    prism(seat, seatZ, T + over),
    prism(well, seatZ, T + over),
    ...around(B0.snaps, (i) => pit(B0, pitZ, T + over, snapAt(B0, i, 90))),
  ];
  const cordRelief = rect(7, relief1 - relief0, 0, (relief0 + relief1) / 2);

  let base: Manifold;
  let spin: LampKit['spin'];
  if (!d.spin) {
    base = make(
      baseBody,
      [
        ...shadeCuts,
        ...puckCuts(T),
        // air path under the base; under two corners of a many-sided one, clear of the fingers
        ...(N
          ? [-1, 1].map((s) => k(prism(rect(out, 10, out / 2, 0), -over, 2.2).rotate(0, 0, 90 + (s * 360 * Math.max(1, Math.round(N / 4))) / N)))
          : [prism(rect(2 * out, 10, 0, 0), -over, 2.2)]),
        prism(rect(CORD_W, out, 0, out / 2), floor, T + over),
        prism(cordRelief, floor, T),
      ],
      [...hooks, ...baseFingers],
    );
  } else {
    // turntable: pocket for the bearing below, tray well above, flutes to push it by
    const skate = d.bearing === '608', { pocket: POCKET_R, web: WEB_R } = RACE[d.bearing];
    const c0 = CONE0 - TURN0, web = WEB1 - TURN0;
    const flutes = Math.round((2 * Math.PI * B0.r) / 9);
    base = make(
      baseBody,
      [
        ...shadeCuts,
        prism(circle(inner), web, T + over),
        turned([[0, -over], [POCKET_R + 0.6 + over, -over], [POCKET_R, 0.6], [POCKET_R, c0], [WEB_R, c0 + POCKET_R - WEB_R], [WEB_R, web + over], [0, web + over]]),
        ...around(flutes, (i) => k(prism(k(circle(5).translate(B0.r + 3.8, 0)), -over, T).rotate(0, 0, (360 * i) / flutes))),
      ],
      baseFingers,
    );

    // under the puck, clear of its finger notches and the cord; between the rollers
    const screwDeg = (i: number) => (skate ? 30 + 120 * i : 45 + 90 * i);
    const atScrews = (r: number, z0: number, z1: number) => around(BEARINGS[d.bearing].screws, (i) => k(prism(k(circle(r).translate(SCREW_R, 0)), z0, z1).rotate(0, 0, screwDeg(i))));
    // foot: a plate with a tube through the bearing; the shoulder lifts the inner ring only
    const atRollers = (f: () => Manifold) => around(3, (i) => k(k(f().translate(SKATE_R, 0, 0)).rotate(0, 0, 90 + 120 * i)));
    const fr = B0.r - 2, hubTop = skate ? TRAY0 + d.up : BEAR1 - 0.4, post0 = BEAR0 + d.up, post1 = BEAR1 + d.up;
    const plate: Pt[] = [[0, 0], [fr - 0.6, 0], [fr, 0.6], [fr, FOOT - 1], [fr - 1, FOOT]];
    // skate: the hub is scooped out around the rollers, which sit on shouldered posts
    const footBody = skate
      ? k(MF.union([
          turned([...plate, [0, FOOT]]),
          k(prism(circle(24.5), 1, hubTop).subtract(k(MF.union(atRollers(() => prism(circle(SKATE.od / 2 + 0.7), FOOT, hubTop + over)))))),
          ...atRollers(() => turned([[0, 1], [5.5, 1], [5.5, post0], [3.93, post0], [3.93, post1 - 1], [3.43, post1 - 0.5], [0, post1 - 0.5]])),
        ]))
      : turned([
      ...plate, [CLAMP_R, FOOT], [CLAMP_R, BEAR0], [HUB_R, BEAR0], [HUB_R, hubTop - 0.6], [HUB_R - 0.6, hubTop], [0, hubTop],
    ]);
    const tubeR = skate ? 13.3 : TUBE_R;
    const tube = k(prism(circle(tubeR), -over, hubTop + over).subtract(k(MF.union(atScrews(4, -2 * over, hubTop + 2 * over)))));
    const cordY = [fr - 8, (fr + tubeR) / 2, tubeR + 8];
    const foot = make(
      footBody,
      [
        tube,
        ...atScrews(1.35, 1, hubTop + over),
        prism(rect(2 * out, 10, 0, 0), -over, 2.2), // air path
        prism(rect(CORD_W, out, 0, out / 2), -over, 3.6),
        // rubber feet near the edge, between the cord and the air path
        ...around(RUBBER_FEET.count, (i) => k(prism(k(circle(FEET_POCKET[0] / 2).translate(fr - 8, 0)), -over, FEET_POCKET[1]).rotate(0, 0, 45 + 90 * i))),
      ],
      // nibs that keep the cord in its channel
      cordY.flatMap((y) => [-1, 1].map((s) => prism(rect(0.9, 4, s * (CORD_W / 2 + 0.05), y), 0, 0.8))),
    );
    const spacerH = TRAY0 - BEAR1;
    const spacer = skate ? null : make(prism(ringOf(CLAMP_R, 16), 0, spacerH), atScrews(1.75, -over, spacerH + over), []);
    const tray = make(
      prism(circle(trayR), 0, deck),
      [
        ...puckCuts(deck + over),
        prism(cordRelief, floor - CORD_W, deck + over),
        prism(rect(CORD_W, relief1, 0, relief1 / 2), floor - CORD_W, deck + over), // the cord doubles back under the puck
        ...atScrews(1.75, -over, floor),
        ...atScrews(3.3, floor - 3, deck + over),
      ],
      hooks,
    );
    // the bearing with its shields set back: e = inner ring's outside, f = outer ring's inside radius
    const B = BEARINGS[d.bearing], bo = B.od / 2, bi = B.bore / 2, [e, f] = skate ? [6, 9.5] : [27.5, 30.9];
    const ring = turned([
      [bi, 0.3], [bi + 0.3, 0], [e, 0], [e, 0.3], [f, 0.3], [f, 0], [bo - 0.3, 0], [bo, 0.3],
      [bo, B.width - 0.3], [bo - 0.3, B.width], [f, B.width], [f, B.width - 0.3], [e, B.width - 0.3], [e, B.width], [bi + 0.3, B.width], [bi, B.width - 0.3],
    ]);
    const ball = skate ? k(MF.union(atRollers(() => ring))) : ring;
    const fit = k(MF.union([
      k(base.intersect(prism(circle(POCKET_R + 3.3), 0, web))),
      k(foot.intersect(prism(circle(WEB_R - 2), 0, hubTop))),
      ...(spacer ? [k(spacer.translate(POCKET_R + 3.3 + CLAMP_R + 4, 0, 0))] : []),
    ]));
    spin = { foot: toMesh(foot), spacer: spacer ? toMesh(spacer) : undefined, tray: toMesh(tray), bearing: toMesh(ball), fit: toMesh(fit) };
  }

  // ---- lid -------------------------------------------------------------------------------------
  const L = LID_H, E = d.top;
  let lid: Manifold | null = null;
  if (E) {
    const lidBody = turnedLike([
      [0, 0], [E.rimR - 1.2, 0], ...arc([E.rimR - 1.2, 0], [E.rimR, 1.2], 1.2, true), [E.rimR, 1.2], [E.rimR, 1.5],
      ...arc([E.rimR, 1.5], [E.r - 1.5, L - 4], 9, false), [E.r - 1.5, L - 4], ...arc([E.r - 1.5, L - 4], [E.r, L - 2.5], 1.5, true), [E.r, L - 2.5],
      [E.r, L - 0.6], [E.r - 0.6, L], [0, L],
    ]);
    const litho = d.lidStyle === 'litho';
    const holes = lidOpenings(d.lidStyle, litho ? lidVentR(E.ri) : E.ri - 8.5, N).map(poly);
    if (litho) holes.push(like(lidPictureR(E.ri)));
    const lidPit = L - 2.4;
    lid = make(
      lidBody,
      [
        prism(seatOf(E), -over, KIT_GRIP),
        prism(wellOf(E), -over, L - LID_PLATE),
        prism(k(CS.union(holes)), 0, L + over),
        ...around(E.snaps, (i) => pit(E, -over, lidPit, snapAt(E, i, 0))),
      ],
      around(E.snaps, (i) => finger(E, lidPit, 0, 0.3, snapAt(E, i, 0))),
    );
  }

  // ---- the puck light, for the picture only ------------------------------------------------------
  const lensR = pr * 0.8;
  const puck = k(prism(circle(pr), 0, d.puckH).subtract(prism(circle(lensR), d.puckH - 0.4, d.puckH + over)));
  const lens = prism(circle(lensR - 0.05), d.puckH - 0.39, d.puckH - 0.1);

  const res = { base: toMesh(base), lid: lid && toMesh(lid), puck: toMesh(puck), lens: toMesh(lens), spin };
  for (const o of bin) o.delete();
  return res;
}

function toMesh(m: Manifold): Mesh {
  const g = m.getMesh();
  const n = g.vertProperties.length / g.numProp;
  const pos = new Float32Array(3 * n);
  for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) pos[3 * v + c] = g.vertProperties[v * g.numProp + c];
  const idx = new Uint32Array(g.triVerts);
  // join vertices the library split
  const from = g.mergeFromVert, to = g.mergeToVert;
  if (from?.length && to) {
    const map = new Map<number, number>();
    for (let i = 0; i < from.length; i++) map.set(from[i], to[i]);
    for (let i = 0; i < idx.length; i++) idx[i] = map.get(idx[i]) ?? idx[i];
  }
  return { pos, idx, h: new Float32Array(n).fill(-1), topTris: 0 };
}

export function moved(m: Mesh, dz: number): Mesh {
  const pos = new Float32Array(m.pos);
  for (let i = 2; i < pos.length; i += 3) pos[i] += dz;
  return { ...m, pos };
}

/** sets the picture plate into a lithophane lid */
export function joinLid(wasm: ManifoldToplevel, lid: Mesh, plate: Mesh): Mesh {
  const [a, b] = [lid, plate].map((m) => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.idx })));
  const u = a.add(b), out = toMesh(u);
  for (const o of [a, b, u]) o.delete();
  return out;
}

/** heights of the parts on the assembled lamp, with the shade's bottom edge at 0 */
export function kitPlacement(d: KitDims) {
  return {
    base: (d.spin ? TURN0 + d.up : 0) - d.deck,
    puck: d.floor - d.deck,
    lid: d.shadeH - KIT_GRIP,
    foot: -d.deck,
    bearing: BEAR0 + d.up - d.deck,
    spacer: BEAR1 + d.up - d.deck,
    tray: TRAY0 + d.up - d.deck,
  };
}
