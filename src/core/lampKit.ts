import type { CrossSection, Manifold, ManifoldToplevel, SimplePolygon } from 'manifold-3d';
import type { Mesh } from './mesh';
import type { ReliefParams } from './params';
import { lithoRange } from './litho';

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

/** groove inside each end of the shade: [depth into the wall, distance from the end], end first */
export const SHADE_GROOVE: readonly [number, number][] = [[0, 0.55], [0.8, 1.6], [0.8, 2.0], [0, 3.05]];
/** solid band the shade needs at each end: as deep as it sits in the base and the lid */
export const KIT_GRIP = 4;
/** thinnest shade edge that still has a wall behind the groove */
export const KIT_MIN_WALL = 2;

const GAP = 0.35; // each side of the shade
const PUCK_GAP = 0.15;
const SQUEEZE = 0.3; // arm pads press this far into the puck's side
const HOOK = 0.6; // and hook over its rim by this much more
const SLOT = 1.6; // slot behind each arm
const FINGER_T = 1.2;
const FINGER_PIT = 14.2; // depth of the pit a base finger stands in: sets its springiness
const RING_T = 2.6;
const LID_H = 16;
const LID_PLATE = 4;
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

export interface KitDims {
  /** the base has a bearing: the shade and lid turn by hand */
  spin: boolean;
  bearing: ReliefParams['lampBearing'];
  /** shade inside / outside radius and height */
  ri: number;
  ro: number;
  shadeH: number;
  puckR: number;
  puckH: number;
  /** height of the puck's underside, height of the shade's seat, top of the base's rim */
  floor: number;
  deck: number;
  baseTop: number;
  /** outside radius of base and lid, and of the slim rim round the shade */
  r: number;
  rimR: number;
  ringR: number;
  armT: number;
  fingerW: number;
  baseSnaps: number;
  lidSnaps: number;
  /** how far each part's snaps reach into the groove */
  baseReach: number;
  lidReach: number;
  /** height of the whole lamp on the table */
  total: number;
}

const armThickness = (puckR: number, deck: number) =>
  Math.min(2.4, Math.max(1.2, 1.8 * (puckR / 29.76) * Math.cbrt(13 / deck)));

export const wantsKit = (p: ReliefParams) => p.mode === 'lithophane' && p.lithoShape === 'lamp' && (p.lampFitter === 'snap' || p.lampFitter === 'spin');
export const isSpinKit = (p: ReliefParams) => wantsKit(p) && p.lampFitter === 'spin';

export function kitDims(p: ReliefParams): KitDims {
  const ri = p.lampDiameter / 2;
  const ro = ri + lithoRange(p).tMax;
  const puckR = p.puckDiameter / 2, puckH = p.puckHeight;
  // the lit face ends up 0.11 mm above the deck; a thin puck gets a thicker floor instead of a
  // lower base, so the fingers keep their length
  const spin = p.lampFitter === 'spin';
  const floor = spin ? TRAY0 + TRAY_FLOOR : Math.max(5, 13.11 - puckH);
  const deck = floor + puckH - 0.11;
  return {
    spin, bearing: p.lampBearing, ri, ro, puckR, puckH, floor, deck,
    shadeH: p.lampHeight,
    baseTop: deck + KIT_GRIP,
    r: ro + 7.5,
    rimR: ro + GAP + 3.4,
    ringR: ri - GAP,
    armT: armThickness(puckR, spin ? deck - TRAY0 : deck),
    // flat finger faces must clear the round inside wall at their corners
    fingerW: Math.min(12, 2 * Math.sqrt(0.3 * (2 * ri - 0.7))),
    // multiples of 4 keep the base's fingers clear of the cord channel and the air path
    baseSnaps: ri >= 95 ? 8 : 4,
    lidSnaps: Math.min(12, Math.max(6, 2 * Math.round((Math.PI * ri) / 66))),
    baseReach: 0.4,
    // the lid carries the whole lamp when it is picked up by the top
    lidReach: 0.55,
    total: deck + p.lampHeight + LID_H - KIT_GRIP,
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
  key: 'lampDiameter' | 'lithoMax' | 'puckDiameter';
  value: number;
}

/** what stops a base and lid from being made with these settings, or null */
export function kitIssue(p: ReliefParams, len: (mm: number) => string = (mm) => `${mm} mm`): KitIssue | null {
  const spin = p.lampFitter === 'spin';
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
  lid: Mesh;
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
  const finger = (zRoot: number, zTip: number, w: number, reach: number, lead: number, deg: number) => {
    const up = zTip > zRoot ? 1 : -1;
    const f = d.ri - 0.5; // front face
    const b = f - FINGER_T;
    const t = (v: number) => zTip - up * v;
    const stem = blade([[b - 0.6, zRoot - up * 0.8], [b - 0.6, zRoot], [b, zRoot + up * 0.8], [b, zTip], [f - 0.4, zTip], [f, t(0.5)], [f, zRoot + up * 0.8], [f + 0.6, zRoot], [f + 0.6, zRoot - up * 0.8]], w, deg);
    const bump = blade([[f - 0.4, t(lead)], [f, t(lead)], [d.ri + reach, t(2.05)], [d.ri + reach, t(2.35)], [f, t(3.7)], [f - 0.4, t(3.7)]], w / 2, deg);
    return k(stem.add(bump));
  };
  const pit = (w: number, z0: number, z1: number, deg: number) => k(prism(rect(4.25, w + 1.8, d.ri - 1.575, 0), z0, z1).rotate(0, 0, deg));

  const out = d.r + 5; // past the outside
  const over = 1; // cuts run this far past open faces
  const seat = ringOf(d.ro + GAP, d.ringR);
  const well = circle(d.ringR - RING_T);
  const inner = d.ri - 5.7; // cuts through the deck stay inside the finger pits

  // ---- base ------------------------------------------------------------------------------------
  // z of the turntable or the base: from its own underside; the puck's holder likewise
  const lift = d.spin ? TURN0 : 0;
  const T = d.baseTop - lift, seatZ = d.deck - lift;
  const grip = d.spin ? 12 : 4.5; // height of the upright band at the bottom
  const a: Pt = [d.r - 1.5, grip + 1.5], b: Pt = [d.rimR, seatZ - 1];
  const hollow = Math.max(9, 1.4 * Math.hypot(a[0] - b[0], a[1] - b[1]));
  const baseBody = turned([
    [0, 0], [d.r - 0.6, 0], [d.r, 0.6], [d.r, grip], ...arc([d.r, grip], a, 1.5, true), a, ...arc(a, b, hollow, false), b,
    [d.rimR, T - 1.2], ...arc([d.rimR, T - 1.2], [d.rimR - 1.2, T], 1.2, true), [d.rimR - 1.2, T], [0, T],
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
  const holder0 = d.spin ? TRAY0 : 0;
  const floor = d.floor - holder0, deck = d.deck - holder0;
  const topP = floor + d.puckH, pr = d.puckR;
  const hook: Pt[] = [
    [outR, floor + 0.5], [outR, topP + 2.5], [pr + 0.6, topP + 2.5], [pr - SQUEEZE - HOOK, topP + 1], [pr - SQUEEZE - HOOK, topP - 0.1 + HOOK],
    [pr - SQUEEZE, topP - 0.1], [pr - SQUEEZE, floor + 1.1], [inR + 0.15, floor + 0.5],
  ];
  const baseDeg = (i: number) => 90 + ((i + 0.5) * 360) / d.baseSnaps;
  const pitZ = T - FINGER_PIT;
  const hooks = around(4, (i) => blade(hook, 5, 61 + 90 * i));
  const baseFingers = around(d.baseSnaps, (i) => finger(pitZ, T, d.fingerW, d.baseReach, 0.7, baseDeg(i)));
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
    ...around(d.baseSnaps, (i) => pit(d.fingerW, pitZ, T + over, baseDeg(i))),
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
        prism(rect(2 * out, 10, 0, 0), -over, 2.2), // air path under the base
        prism(rect(CORD_W, out, 0, out / 2), floor, T + over),
        prism(cordRelief, floor, T),
      ],
      [...hooks, ...baseFingers],
    );
  } else {
    // turntable: pocket for the bearing below, tray well above, flutes to push it by
    const skate = d.bearing === '608', { pocket: POCKET_R, web: WEB_R } = RACE[d.bearing];
    const c0 = CONE0 - TURN0, web = WEB1 - TURN0;
    const flutes = Math.round((2 * Math.PI * d.r) / 9);
    base = make(
      baseBody,
      [
        ...shadeCuts,
        prism(circle(inner), web, T + over),
        turned([[0, -over], [POCKET_R + 0.6 + over, -over], [POCKET_R, 0.6], [POCKET_R, c0], [WEB_R, c0 + POCKET_R - WEB_R], [WEB_R, web + over], [0, web + over]]),
        ...around(flutes, (i) => k(prism(k(circle(5).translate(d.r + 3.8, 0)), -over, T).rotate(0, 0, (360 * i) / flutes))),
      ],
      baseFingers,
    );

    // under the puck, clear of its finger notches and the cord; between the rollers
    const screwDeg = (i: number) => (skate ? 30 + 120 * i : 45 + 90 * i);
    const atScrews = (r: number, z0: number, z1: number) => around(BEARINGS[d.bearing].screws, (i) => k(prism(k(circle(r).translate(SCREW_R, 0)), z0, z1).rotate(0, 0, screwDeg(i))));
    // foot: a plate with a tube through the bearing; the shoulder lifts the inner ring only
    const atRollers = (f: () => Manifold) => around(3, (i) => k(k(f().translate(SKATE_R, 0, 0)).rotate(0, 0, 90 + 120 * i)));
    const fr = d.r - 2, hubTop = skate ? TRAY0 : BEAR1 - 0.4;
    const plate: Pt[] = [[0, 0], [fr - 0.6, 0], [fr, 0.6], [fr, FOOT - 1], [fr - 1, FOOT]];
    // skate: the hub is scooped out around the rollers, which sit on shouldered posts
    const footBody = skate
      ? k(MF.union([
          turned([...plate, [0, FOOT]]),
          k(prism(circle(24.5), 1, hubTop).subtract(k(MF.union(atRollers(() => prism(circle(SKATE.od / 2 + 0.7), FOOT, hubTop + over)))))),
          ...atRollers(() => turned([[0, 1], [5.5, 1], [5.5, BEAR0], [3.93, BEAR0], [3.93, BEAR1 - 1], [3.43, BEAR1 - 0.5], [0, BEAR1 - 0.5]])),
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
  const L = LID_H;
  const lidBody = turned([
    [0, 0], [d.rimR - 1.2, 0], ...arc([d.rimR - 1.2, 0], [d.rimR, 1.2], 1.2, true), [d.rimR, 1.2], [d.rimR, 1.5],
    ...arc([d.rimR, 1.5], [d.r - 1.5, L - 4], 9, false), [d.r - 1.5, L - 4], ...arc([d.r - 1.5, L - 4], [d.r, L - 2.5], 1.5, true), [d.r, L - 2.5],
    [d.r, L - 0.6], [d.r - 0.6, L], [0, L],
  ]);
  // sunburst of vents, as many as keep the webs between them printable
  const v1 = d.ri - 11.5, v0 = v1 * 0.577;
  const ray = slot(v0, v1, 4, 6);
  const vents = Math.max(8, Math.round((2 * Math.PI * v0) / 9.4));
  const lidPit = L - 2.4;
  const lidDeg = (i: number) => ((i + 0.5) * 360) / d.lidSnaps;
  const lid = make(
    lidBody,
    [
      prism(seat, -over, KIT_GRIP),
      prism(well, -over, L - LID_PLATE),
      ...around(vents, (i) => k(prism(ray, 0, L + over).rotate(0, 0, (360 * i) / vents))),
      ...around(d.lidSnaps, (i) => pit(d.fingerW, -over, lidPit, lidDeg(i))),
    ],
    around(d.lidSnaps, (i) => finger(lidPit, 0, d.fingerW, d.lidReach, 0.3, lidDeg(i))),
  );

  // ---- the puck light, for the picture only ------------------------------------------------------
  const lensR = pr * 0.8;
  const puck = k(prism(circle(pr), 0, d.puckH).subtract(prism(circle(lensR), d.puckH - 0.4, d.puckH + over)));
  const lens = prism(circle(lensR - 0.05), d.puckH - 0.39, d.puckH - 0.1);

  const res = { base: toMesh(base), lid: toMesh(lid), puck: toMesh(puck), lens: toMesh(lens), spin };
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

/** heights of the parts on the assembled lamp, with the shade's bottom edge at 0 */
export function kitPlacement(d: KitDims) {
  return {
    base: (d.spin ? TURN0 : 0) - d.deck,
    puck: d.floor - d.deck,
    lid: d.shadeH - KIT_GRIP,
    foot: -d.deck,
    bearing: BEAR0 - d.deck,
    spacer: BEAR1 - d.deck,
    tray: TRAY0 - d.deck,
  };
}
