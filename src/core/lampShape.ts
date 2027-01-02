/**
 * The form of a lamp shade: a round or many-sided cross-section swept along a side view (straight,
 * tapered, vase or dome). The unrolled shade is a rectangle of the widest circumference by the
 * length of the wall; where the shade is narrower, everything on it is drawn narrower by `scale`.
 * Lengths in mm. "Radius" of a many-sided shade = from the axis to the middle of a side.
 */
import type { ReliefParams } from './params';

export interface WallPoint {
  /** inside radius and height */
  r: number;
  z: number;
  /** where the outside lies, per mm of thickness */
  ar: number;
  az: number;
}

export interface LampShape {
  /** 0 = round */
  sides: number;
  /** height, and length of the wall from bottom to top */
  H: number;
  S: number;
  /** inside radius: widest, at the bottom, at the top (0 for a dome) */
  R: number;
  rb: number;
  rt: number;
  /** closed at the top */
  dome: boolean;
  /** a dome that hangs closed end down: `at` still counts from its rim, pictures from its tip */
  hangs: boolean;
  /** the side view is one straight upright line */
  straight: boolean;
  /** steepest lean of the wall from upright (degrees), and for a dome the radius of the part leaning over 55° */
  lean: number;
  capR: number;
  /** the wall v mm along it from the bottom */
  at(v: number): WallPoint;
}

/** upright rim at each open end of a shaped shade: the base, lid or fitter goes on it */
const COLLAR = 5;
const N = 1200;
const DEG = Math.PI / 180;

export const isPolygon = (p: ReliefParams) => p.lampCross === 'polygon';
export const isDome = (p: ReliefParams) => p.lampForm === 'dome';
/** a dome under a ceiling bulb: open at the top, closed at the bottom */
export const isHangingDome = (p: ReliefParams) => isDome(p) && p.lampFitter === 'bulb';
/** one picture laid over the whole dome, seen from above */
export const isDomeOver = (p: ReliefParams) => isDome(p) && p.lampDomeMap === 'over';
export const lampSidesOf = (p: ReliefParams) => (isPolygon(p) ? Math.min(12, Math.max(3, Math.round(p.lampSides))) : 0);
/** how many panels the pictures are spread over: one a side, or one a picture */
export const lampPanels = (p: ReliefParams, pictures: number) => (isDomeOver(p) ? 1 : lampSidesOf(p) || Math.max(1, pictures));

export const perimeter = (sides: number, r: number) => (sides ? 2 * sides * Math.tan(Math.PI / sides) * r : 2 * Math.PI * r);

/** direction u (0..1) of the way round, counter-clockwise seen from above, from the front; length 1 to a side's middle */
export function around(sides: number, u: number): [number, number] {
  if (!sides) return [Math.sin(2 * Math.PI * u), -Math.cos(2 * Math.PI * u)];
  const q = (((u % 1) + 1) % 1) * sides;
  const near = Math.round(q);
  const k = Math.abs(q - near) < 1e-6 ? near % sides : Math.floor(q), f = Math.abs(q - near) < 1e-6 ? 0 : q - k;
  const a = ((k + 0.5) * 2 * Math.PI) / sides, t = Math.tan(Math.PI / sides) * (2 * f - 1);
  return [Math.sin(a) + t * Math.cos(a), -Math.cos(a) + t * Math.sin(a)];
}

const smooth = (t: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2;

export function lampShape(p: ReliefParams): LampShape {
  const H = Math.max(10, p.lampHeight), rb = p.lampDiameter / 2;
  const form = p.lampForm, dome = form === 'dome';
  const rt = dome ? 0 : form === 'straight' ? rb : p.lampTopDiameter / 2;
  const sides = lampSidesOf(p), hangs = isHangingDome(p);
  const C = Math.min(COLLAR, H / 6);
  if (form === 'straight')
    return { sides, H, S: H, R: rb, rb, rt, dome, hangs, straight: true, lean: 0, capR: 0, at: (v) => ({ r: rb, z: v, ar: 1, az: 0 }) };

  // the side view as a fine line, then evenly spaced along its length
  const pts: [number, number][] = [];
  if (dome) {
    const h0 = Math.min(H * 0.8, Math.max(C, (H * p.lampDomeWall) / 100)), hd = H - h0;
    pts.push([rb, 0]);
    // pointed: an arc that starts upright and meets the axis at an angle; round (or too low for that): an ellipse
    const Rc = p.lampDomeTop === 'pointed' && hd > rb ? (rb * rb + hd * hd) / (2 * rb) : 0;
    const end = Rc ? Math.asin(hd / Rc) : Math.PI / 2;
    for (let i = 0; i <= 2 * N; i++) {
      const a = (end * i) / (2 * N);
      pts.push(Rc ? [rb - Rc + Rc * Math.cos(a), h0 + Rc * Math.sin(a)] : [rb * Math.cos(a), h0 + hd * Math.sin(a)]);
    }
    pts[pts.length - 1] = [0, H];
  } else if (form === 'vase') {
    const rw = p.lampWaist / 2, zw = C + ((H - 2 * C) * Math.min(90, Math.max(10, p.lampWaistAt))) / 100;
    pts.push([rb, 0]);
    for (let i = 0; i <= 2 * N; i++) {
      const z = C + ((H - 2 * C) * i) / (2 * N);
      pts.push([z < zw ? rb + (rw - rb) * smooth((z - C) / (zw - C)) : rw + (rt - rw) * smooth((z - zw) / (H - C - zw)), z]);
    }
    pts.push([rt, H]);
  } else pts.push([rb, 0], [rb, C], [rt, H - C], [rt, H]);

  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const S = len[len.length - 1];
  const r = new Float64Array(N + 1), z = new Float64Array(N + 1), ar = new Float64Array(N + 1), az = new Float64Array(N + 1);
  let i = 1, R = 0, lean = 0, capR = 0;
  for (let k = 0; k <= N; k++) {
    const v = (S * k) / N;
    while (i < pts.length - 1 && len[i] < v) i++;
    const f = Math.min(1, Math.max(0, (v - len[i - 1]) / Math.max(1e-9, len[i] - len[i - 1])));
    r[k] = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f;
    z[k] = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f;
    const dr = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], l = Math.hypot(dr, dz) || 1;
    const a = Math.atan2(Math.abs(dr), dz) / DEG;
    lean = Math.max(lean, a);
    if (dome && a > 55) capR = Math.max(capR, r[k]);
    if (dome) { ar[k] = dz / l; az[k] = -dr / l; }
    else {
      // measured level, so the outside can never fold over itself; eased in past the upright rims
      const ease = smooth(Math.min(v - C, S - C - v) / 3);
      ar[k] = 1 + (l / Math.max(0.2 * l, dz) - 1) * ease;
    }
    R = Math.max(R, r[k]);
  }
  const at = (v: number): WallPoint => {
    const q = Math.min(N, Math.max(0, (v / S) * N)), k = Math.min(N - 1, Math.floor(q)), f = q - k;
    const mix = (a: Float64Array) => a[k] + (a[k + 1] - a[k]) * f;
    return { r: mix(r), z: mix(z), ar: mix(ar), az: mix(az) };
  };
  return { sides, H, S, R, rb, rt, dome, hangs, straight: false, lean, capR, at };
}

/** narrowing of the shade v mm up the wall as it is used (1 = its widest) */
export const scaleAt = (s: LampShape, v: number) => Math.max(1e-3, s.at(s.hangs ? s.S - v : v).r / s.R);

/**
 * Columns round the shade for a wanted spacing. A many-sided shade has one on every corner, and a
 * dome's can be thinned out by halves toward its top; both still hold when every 2nd, 3rd, 4th,
 * 6th or 12th is kept for the preview (THIN).
 */
export function lampColumns(s: LampShape, spacing: number): number {
  const W = perimeter(s.sides, s.R), n = s.sides || 1;
  if (!s.sides && !s.dome) return Math.max(2, Math.round(W / spacing));
  let unit = 12;
  if (s.dome) while (unit < 768 && 2 * unit * n <= W / spacing) unit *= 2;
  return n * unit * Math.max(1, Math.round(W / spacing / n / unit));
}
export const THIN = [1, 2, 3, 4, 6, 12];
