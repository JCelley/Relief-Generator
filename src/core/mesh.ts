import type { MachGrid } from './resample';
import { around as aroundLamp, type LampShape } from './lampShape';
import { CROWN_STEP, crownRadius, type BulbCrown } from './bulbGrip';

/** Maps a flat-part point (x, y in the picture plane, h = height above the back) to 3D. */
export type PointMap = (x: number, y: number, h: number) => [number, number, number];

/**
 * Indexed, closed triangle mesh (mm). The first `topTris` triangles are the picture / relief
 * surface, and `h` holds each vertex's height above the back (−1 for vertices not on that
 * surface), so the preview can shade the picture side separately from walls and back.
 */
export interface Mesh {
  pos: Float32Array;
  idx: Uint32Array;
  h: Float32Array;
  topTris: number;
}

/** Growable mesh builder */
class MB {
  pos: number[] = [];
  h: number[] = [];
  idx: number[] = [];
  vert(p: [number, number, number], h = -1): number {
    this.pos.push(p[0], p[1], p[2]);
    this.h.push(h);
    return this.h.length - 1;
  }
  tri(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, a, c, d);
  }
  done(topTris: number): Mesh {
    return { pos: Float32Array.from(this.pos), idx: Uint32Array.from(this.idx), h: Float32Array.from(this.h), topTris };
  }
}

/**
 * Bends the part around a vertical cylinder of radius R (mm) for a curved lithophane, oriented to
 * print standing up: the picture's up direction becomes +Z (bottom edge on the bed), the back sits
 * on the cylinder and the picture side faces outward (−Y at the centre), reading left to right.
 * Arc length along the back equals the flat width.
 */
export function cylinderMap(widthMm: number, radius: number): PointMap {
  return (x, y, h) => {
    const th = (x - widthMm / 2) / radius;
    const r = radius + h;
    return [r * Math.sin(th), radius - r * Math.cos(th), y];
  };
}

const gridX = (g: MachGrid) => (i: number) => (i === g.nx - 1 ? g.widthMm : i * g.dx);
const gridY = (g: MachGrid) => (j: number) => (j === g.ny - 1 ? g.heightMm : j * g.dy);

/**
 * Closed mesh of a full rectangular heightfield: top = 2 triangles per grid cell, 4 side walls
 * down to the back (h = 0), back = one strip per grid column (only the edge columns carry every
 * row, so the back stays a valid closed surface when bent by `map`). Outward-facing triangles.
 */
export function heightfieldMesh(g: MachGrid, map?: PointMap): Mesh {
  const { nx, ny, z } = g;
  const X = gridX(g), Y = gridY(g);
  const P: PointMap = map ?? ((x, y, h) => [x, y, h]);
  const m = new MB();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) m.vert(P(X(i), Y(j), z[j * nx + i]), z[j * nx + i]);
  const T = (i: number, j: number) => j * nx + i;
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) m.quad(T(i, j), T(i + 1, j), T(i + 1, j + 1), T(i, j + 1));
  const topTris = m.idx.length / 3;

  // back vertices: only on the boundary
  const B = new Int32Array(nx * ny).fill(-1);
  const bot = (i: number, j: number) => {
    const k = j * nx + i;
    if (B[k] < 0) B[k] = m.vert(P(X(i), Y(j), 0));
    return B[k];
  };
  // boundary loop, counter-clockwise seen from the top side: bottom edge → right → top → left
  const loop: [number, number][] = [];
  for (let i = 0; i < nx - 1; i++) loop.push([i, 0]);
  for (let j = 0; j < ny - 1; j++) loop.push([nx - 1, j]);
  for (let i = nx - 1; i > 0; i--) loop.push([i, ny - 1]);
  for (let j = ny - 1; j > 0; j--) loop.push([0, j]);
  for (let k = 0; k < loop.length; k++) {
    const [ai, aj] = loop[k];
    const [bi, bj] = loop[(k + 1) % loop.length];
    m.quad(bot(ai, aj), bot(bi, bj), T(bi, bj), T(ai, aj));
  }
  // back (normal −h): zip each column strip between its left and right row lists
  const rowsOf = (i: number) => (i === 0 || i === nx - 1 ? Array.from({ length: ny }, (_, j) => j) : [0, ny - 1]);
  for (let i = 0; i < nx - 1; i++) {
    const A = rowsOf(i), Bc = rowsOf(i + 1);
    let pa = 0, pb = 0;
    while (pa < A.length - 1 || pb < Bc.length - 1) {
      const advA = pb >= Bc.length - 1 || (pa < A.length - 1 && A[pa + 1] <= Bc[pb + 1]);
      if (advA) {
        m.tri(bot(i, A[pa]), bot(i, A[pa + 1]), bot(i + 1, Bc[pb]));
        pa++;
      } else {
        m.tri(bot(i, A[pa]), bot(i + 1, Bc[pb + 1]), bot(i + 1, Bc[pb]));
        pb++;
      }
    }
  }
  return m.done(topTris);
}

/**
 * Closed mesh of the part of a heightfield inside an outline. `f(x, y)` is an implicit outline
 * (negative inside, roughly mm). A grid cell is kept when its centre is inside; vertices on the
 * kept region's edge are then slid onto the outline so it comes out smooth instead of stepped.
 */
export function maskedMesh(g: MachGrid, f: (x: number, y: number) => number, map?: PointMap): Mesh {
  const { nx, ny, z, dx, dy } = g;
  const X = gridX(g), Y = gridY(g);
  const P: PointMap = map ?? ((x, y, h) => [x, y, h]);
  const cx = nx - 1, cy = ny - 1;
  const keep = new Uint8Array(cx * cy);
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) keep[j * cx + i] = f((X(i) + X(i + 1)) / 2, (Y(j) + Y(j + 1)) / 2) < 0 ? 1 : 0;
  // two cells touching only at a corner would make a pinched (non-manifold) vertex: join them
  for (let j = 0; j < cy - 1; j++)
    for (let i = 0; i < cx - 1; i++) {
      const a = keep[j * cx + i], b = keep[j * cx + i + 1], c = keep[(j + 1) * cx + i], d = keep[(j + 1) * cx + i + 1];
      if (a && d && !b && !c) keep[j * cx + i + 1] = 1;
      else if (b && c && !a && !d) keep[j * cx + i] = 1;
    }
  const K = (i: number, j: number) => i >= 0 && j >= 0 && i < cx && j < cy && keep[j * cx + i] === 1;

  // vertex positions in the picture plane, with edge vertices projected onto the outline
  const vx = new Float32Array(nx * ny), vy = new Float32Array(nx * ny);
  const maxMove = 0.7 * Math.min(dx, dy);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let x = X(i), y = Y(j);
      const cells = [K(i - 1, j - 1), K(i, j - 1), K(i - 1, j), K(i, j)];
      const nIn = cells.filter(Boolean).length;
      if (nIn > 0 && nIn < 4) {
        const e = 1e-3;
        const v = f(x, y);
        const gx = (f(x + e, y) - f(x - e, y)) / (2 * e), gy = (f(x, y + e) - f(x, y - e)) / (2 * e);
        const g2 = gx * gx + gy * gy;
        if (g2 > 1e-12) {
          let mx = (-v * gx) / g2, my = (-v * gy) / g2;
          const l = Math.hypot(mx, my);
          if (l > maxMove) { mx *= maxMove / l; my *= maxMove / l; }
          x = Math.min(g.widthMm, Math.max(0, x + mx));
          y = Math.min(g.heightMm, Math.max(0, y + my));
        }
      }
      vx[j * nx + i] = x;
      vy[j * nx + i] = y;
    }

  const m = new MB();
  const Tv = new Int32Array(nx * ny).fill(-1), Bv = new Int32Array(nx * ny).fill(-1);
  const top = (i: number, j: number) => {
    const k = j * nx + i;
    if (Tv[k] < 0) Tv[k] = m.vert(P(vx[k], vy[k], z[k]), z[k]);
    return Tv[k];
  };
  const bot = (i: number, j: number) => {
    const k = j * nx + i;
    if (Bv[k] < 0) Bv[k] = m.vert(P(vx[k], vy[k], 0));
    return Bv[k];
  };
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) if (K(i, j)) m.quad(top(i, j), top(i + 1, j), top(i + 1, j + 1), top(i, j + 1));
  const topTris = m.idx.length / 3;
  for (let j = 0; j < cy; j++)
    for (let i = 0; i < cx; i++) {
      if (!K(i, j)) continue;
      m.quad(bot(i, j), bot(i, j + 1), bot(i + 1, j + 1), bot(i + 1, j));
      // cell edges counter-clockwise; a wall wherever the neighbour across the edge is not kept
      const edges: [number, number, number, number, number, number][] = [
        [i, j, i + 1, j, i, j - 1],
        [i + 1, j, i + 1, j + 1, i + 1, j],
        [i + 1, j + 1, i, j + 1, i, j + 1],
        [i, j + 1, i, j, i - 1, j],
      ];
      for (const [ai, aj, bi, bj, ni, nj] of edges)
        if (!K(ni, nj)) m.quad(bot(ai, aj), bot(bi, bj), top(bi, bj), top(ai, aj));
    }
  return m.done(topTris);
}

/**
 * Lamp shade standing upright, centred on its axis, picture outside. The grid is the unrolled
 * shade: its last column is the seam, the same place as column 0. The shade's surface is one band
 * of rows from the bottom of the outside over the top and down the inside; a dome's rows close on
 * the axis instead. `lip` = ledge at the bottom reaching `lip` mm inward; `groove` = [depth, distance
 * from the end] of a groove inside both ends; `crown` = collar on the top edge that grips a bulb.
 */
export function lampMesh(g: MachGrid, shape: LampShape, lip = 0, lipT = 2, groove: readonly (readonly [number, number])[] = [], crown?: BulbCrown): Mesh {
  const { nx, ny, z } = g;
  const cols = nx - 1, Y = gridY(g);
  const kz = g.heightMm / shape.S; // whole pixels round the height by a few hundredths
  const S = shape.S, H = shape.H * kz;
  const rim = shape.dome && crown ? crown.height : 0; // a hanging dome stands on its collar
  const dirs = Array.from({ length: cols }, (_, i) => aroundLamp(shape.sides, (i * g.dx) / g.widthMm));
  const m = new MB();
  /** a row of vertices round the shade, every `st` columns; st = 0: one point on the axis */
  interface Row { st: number; v0: number }
  const row = (st: number, f: (i: number) => [number, number, number]): Row => {
    const v0 = m.h.length;
    if (!st) {
      const [, zz, h] = f(0);
      m.vert([0, 0, zz], h);
    } else
      for (let i = 0; i < cols; i += st) {
        const [r, zz, h] = f(i);
        m.vert([dirs[i][0] * r, dirs[i][1] * r, zz], h);
      }
    return { st, v0 };
  };
  const V = (r: Row, i: number) => r.v0 + (r.st ? (i % cols) / r.st : 0);
  const join = (a: Row, b: Row) => {
    const step = Math.max(a.st, b.st);
    for (let i = 0; i < cols; i += step) {
      const e = i + step, mid = i + step / 2;
      if (a.st === b.st) m.quad(V(a, i), V(a, e), V(b, e), V(b, i));
      else if (!b.st) m.tri(V(a, i), V(a, e), V(b, 0));
      else if (!a.st) m.tri(V(a, 0), V(b, e), V(b, i));
      else if (a.st < b.st) {
        for (let k = i; k < e; k += a.st) m.tri(V(a, k), V(a, k + a.st), V(b, k < mid ? i : e));
        m.tri(V(a, mid), V(b, e), V(b, i));
      } else {
        for (let k = i; k < e; k += b.st) m.tri(V(a, k < mid ? i : e), V(b, k + b.st), V(b, k));
        m.tri(V(a, i), V(a, e), V(b, mid));
      }
    }
  };
  // toward the top of a dome the columns crowd together: keep every 2nd, 4th, 8th…
  let most = 1;
  if (shape.dome) while ((cols / (shape.sides || 1)) % (2 * most) === 0 && cols / (2 * most) >= 12 && most < 64) most *= 2;
  const stride = (r: number) => {
    let st = 1;
    while (2 * st <= most && (2 * st * r) / shape.R <= 1) st *= 2;
    return st;
  };

  // outer (picture) surface
  let prev: Row | null = null;
  const next = (r: Row) => {
    if (prev) join(prev, r);
    prev = r;
    return r;
  };
  let first: Row | null = null;
  for (let j = 0; j < ny; j++) {
    const w = shape.at(Y(j) / kz);
    let r: Row;
    if (shape.dome && j === ny - 1) {
      let t = 0;
      for (let i = 0; i < cols; i++) t += z[(j - 1) * nx + i] / cols;
      // where the slanted outside meets the axis
      r = row(0, () => [0, rim + H + t / Math.max(0.3, w.az), t]);
    } else {
      r = row(shape.dome ? stride(w.r) : 1, (i) => {
        const t = z[j * nx + i];
        return [w.r + t * w.ar, rim + (w.z + t * w.az) * kz, t];
      });
    }
    next(r);
    first ??= r;
  }
  const topTris = m.idx.length / 3;

  if (crown && !shape.dome) {
    // from the shade's own cross-section to the round collar; r is from the axis, whatever the direction's length
    next(row(1, (i) => [shape.rt + z[(ny - 1) * nx + i], H + CROWN_STEP, -1]));
    for (const c of crown.rows) next(row(1, (i) => [crownRadius(c, Math.atan2(dirs[i][1], dirs[i][0])) / Math.hypot(...dirs[i]), H + c.z, -1]));
  }

  // the inside, from the top down
  const wall: [number, number][] = [];
  if (!shape.straight) {
    // a cone's inside is straight between its rims; curves get a point every 2 mm or so
    const n = Math.max(8, Math.ceil(S / 2));
    const c = Math.min(5, shape.H / 6);
    const lo = c, hi = shape.dome ? S : S - c;
    for (let k = 0; k <= n; k++) {
      const w = shape.at(hi + ((lo - hi) * k) / n);
      wall.push([w.r, w.z * kz]);
    }
  }
  const rb = shape.rb, rt = shape.rt;
  const lipOn = lip > 0 && lipT < H;
  const prof: [number, number][] = [
    ...(shape.dome ? [] : lipOn ? [[rt, H] as [number, number]] : [[rt, H] as [number, number], ...groove.map(([d, e]): [number, number] => [rt + d, H - e])]),
    ...wall,
    ...(lipOn
      ? ([[rb, lipT], [rb - lip, lipT], [rb - lip, 0]] as [number, number][])
      : [...[...groove].reverse().map(([d, e]): [number, number] => [rb + d, e]), [rb, 0] as [number, number]]),
  ];
  prof.forEach(([r, y], k) => {
    const pole = shape.dome && k === 0;
    const q = row(pole ? 0 : shape.dome ? stride(r) : 1, () => [r, rim + y, -1]);
    if (pole) prev = q; // the inside of a dome is a surface of its own up there
    else next(q);
  });
  if (crown && shape.dome) {
    for (const c of [...crown.rows].reverse()) next(row(1, (i) => [crownRadius(c, Math.atan2(dirs[i][1], dirs[i][0])) / Math.hypot(...dirs[i]), rim - c.z, -1]));
    next(row(1, (i) => [shape.rb + z[i], rim - CROWN_STEP, -1]));
  }
  join(prev!, first!);
  const mesh = m.done(topTris);
  if (meshVolume(mesh) < 0) flip(mesh);
  return mesh;
}

/**
 * Stand for a flat lithophane: a block with a slot tilted 10° back, extruded along X.
 * `slotW` = plate thickness + clearance. Printed lying on its bottom.
 */
export function standMesh(length: number, slotW: number, opts: { depth?: number; height?: number; slotDepth?: number; tilt?: number } = {}): Mesh {
  const D = opts.depth ?? Math.max(30, slotW * 8);
  const Hb = opts.height ?? 12;
  const sd = opts.slotDepth ?? Math.min(8, Hb - 3);
  const tilt = ((opts.tilt ?? 10) * Math.PI) / 180;
  const c = D * 0.45;
  const off = sd * Math.tan(tilt);
  // cross-section in (y, z), counter-clockwise
  const poly: [number, number][] = [
    [0, 0], [D, 0], [D, Hb],
    [c + slotW / 2, Hb], [c + slotW / 2 + off, Hb - sd], [c - slotW / 2 + off, Hb - sd], [c - slotW / 2, Hb],
    [0, Hb],
  ];
  const m = new MB();
  const n = poly.length;
  for (const [y, zz] of poly) m.vert([0, y, zz]);
  for (const [y, zz] of poly) m.vert([length, y, zz]);
  const caps = earClip(poly);
  // x = 0 cap faces −X, x = L cap faces +X
  for (const [a, b, cc] of caps) {
    m.tri(a, cc, b);
    m.tri(n + a, n + b, n + cc);
  }
  for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n;
    m.quad(k, k2, n + k2, n + k);
  }
  const mesh = m.done(0);
  if (meshVolume(mesh) < 0) flip(mesh);
  return mesh;
}

/** ear-clipping triangulation of a simple counter-clockwise polygon */
function earClip(poly: [number, number][]): [number, number, number][] {
  const idx = poly.map((_, i) => i);
  const out: [number, number, number][] = [];
  const cross = (a: number, b: number, c: number) =>
    (poly[b][0] - poly[a][0]) * (poly[c][1] - poly[a][1]) - (poly[b][1] - poly[a][1]) * (poly[c][0] - poly[a][0]);
  const inside = (p: number, a: number, b: number, c: number) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (cross(a, b, c) <= 1e-12) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      out.push([a, b, c]);
      idx.splice(k, 1);
      break;
    }
  }
  out.push([idx[0], idx[1], idx[2]]);
  return out;
}

export function meshVolume(m: Mesh): number {
  const { pos, idx } = m;
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    v +=
      (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) -
        pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) +
        pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) /
      6;
  }
  return v;
}

export function flip(m: Mesh) {
  for (let t = 0; t < m.idx.length; t += 3) {
    const b = m.idx[t + 1];
    m.idx[t + 1] = m.idx[t + 2];
    m.idx[t + 2] = b;
  }
}

/** Shifts the mesh so its lowest point is at Z = 0 and its footprint starts at X = Y = 0. */
export function placeOnBed(m: Mesh): Mesh {
  const lo = [Infinity, Infinity, Infinity];
  for (let k = 0; k < m.pos.length; k++) lo[k % 3] = Math.min(lo[k % 3], m.pos[k]);
  const pos = new Float32Array(m.pos.length);
  for (let k = 0; k < pos.length; k++) pos[k] = m.pos[k] - lo[k % 3];
  return { ...m, pos };
}

/** Binary STL (mm, outward-facing CCW triangles). */
export function meshToStl(m: Mesh): Uint8Array {
  const { pos, idx } = m;
  const triCount = idx.length / 3;
  const buf = new ArrayBuffer(84 + 50 * triCount);
  const dv = new DataView(buf);
  const headerText = 'Relief Generator binary STL (mm)';
  for (let i = 0; i < headerText.length; i++) dv.setUint8(i, headerText.charCodeAt(i));
  dv.setUint32(80, triCount, true);
  let off = 84;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    dv.setFloat32(off, nx, true); dv.setFloat32(off + 4, ny, true); dv.setFloat32(off + 8, nz, true);
    for (let k = 0; k < 3; k++) {
      const p = idx[t + k] * 3;
      dv.setFloat32(off + 12 + 12 * k, pos[p], true);
      dv.setFloat32(off + 16 + 12 * k, pos[p + 1], true);
      dv.setFloat32(off + 20 + 12 * k, pos[p + 2], true);
    }
    dv.setUint16(off + 48, 0, true);
    off += 50;
  }
  return new Uint8Array(buf);
}

/** Every-other-row/column subsample of a grid (keeps the last row/column) for a lighter preview. */
export function decimateGrid(g: MachGrid, maxPoints: number, steps?: readonly number[]): MachGrid {
  const want = Math.ceil(Math.sqrt((g.nx * g.ny) / maxPoints));
  const s = steps ? (steps.find((k) => k >= want) ?? steps[steps.length - 1]) : want;
  if (s <= 1) return g;
  const pick = (n: number) => {
    const out: number[] = [];
    for (let i = 0; i < n - 1; i += s) out.push(i);
    if (out[out.length - 1] !== n - 1) out.push(n - 1);
    // the last gap may be short; drop the one before it if it is tiny so spacing stays even
    return out;
  };
  const cols = pick(g.nx), rows = pick(g.ny);
  const nx = cols.length, ny = rows.length;
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = g.z[rows[j] * g.nx + cols[i]];
  return { ...g, nx, ny, dx: g.dx * s, dy: g.dy * s, z };
}

/** Appends the triangles of `b` after those of `a` (a's picture surface stays first). */
export function mergeMeshes(a: Mesh, b: Mesh): Mesh {
  const nv = a.h.length;
  const pos = new Float32Array(a.pos.length + b.pos.length);
  pos.set(a.pos);
  pos.set(b.pos, a.pos.length);
  const h = new Float32Array(nv + b.h.length);
  h.set(a.h);
  h.set(b.h, nv);
  const idx = new Uint32Array(a.idx.length + b.idx.length);
  idx.set(a.idx);
  for (let k = 0; k < b.idx.length; k++) idx[a.idx.length + k] = b.idx[k] + nv;
  return { pos, h, idx, topTris: a.topTris };
}

/** Closed solid of revolution about Z from a closed (r, z) profile. */
function revolve(prof: [number, number][], segs: number): Mesh {
  const m = new MB();
  const np = prof.length;
  for (let s = 0; s < segs; s++) {
    const th = (2 * Math.PI * s) / segs;
    for (const [r, zz] of prof) m.vert([r * Math.sin(th), -r * Math.cos(th), zz]);
  }
  const V = (s: number, k: number) => (s % segs) * np + (k % np);
  for (let s = 0; s < segs; s++) for (let k = 0; k < np; k++) m.quad(V(s, k), V(s + 1, k), V(s + 1, k + 1), V(s, k + 1));
  const mesh = m.done(0);
  if (meshVolume(mesh) < 0) flip(mesh);
  return mesh;
}

/** Closed box from 8 corners: 0-3 bottom loop, 4-7 the same loop on top. */
function box(c: [number, number, number][]): Mesh {
  const m = new MB();
  for (const p of c) m.vert(p);
  m.quad(0, 3, 2, 1);
  m.quad(4, 5, 6, 7);
  for (let k = 0; k < 4; k++) m.quad(k, (k + 1) % 4, 4 + ((k + 1) % 4), 4 + k);
  const mesh = m.done(0);
  if (meshVolume(mesh) < 0) flip(mesh);
  return mesh;
}

/**
 * Ring fitter on the bed (Z = 0 … T) inside a lamp shade of inside radius R: a hub with a centre
 * hole (harp spider washer, or the shade ring of an E14 / E27 socket) held by three spokes that
 * run into the shade's solid band. Separate overlapping shells; slicers merge them.
 */
export function fitterMesh(R: number, hole: number, T = 3, sides = 0, flipped = false): Mesh {
  const rh = Math.max(1, hole / 2);
  const ro = Math.min(R - 2, rh + Math.max(6, hole * 0.2));
  let m = revolve([[rh, 0], [ro, 0], [ro, T], [rh, T]], 96);
  const w = 6;
  // round: spokes on picture boundaries 0°, 120°, 240° (seen from above); many-sided: to the
  // middle of evenly spread sides
  let n = 3;
  while (sides && sides % n) n++;
  for (let k = 0; k < n; k++) {
    const a = 2 * Math.PI * (sides ? ((k * sides) / n + 0.5) / sides : k / n), f = flipped ? -1 : 1;
    const u = [Math.sin(a), -f * Math.cos(a)], v = [f * Math.cos(a), Math.sin(a)];
    const r0 = ro - 1, r1 = R + 0.4;
    const pt = (r: number, s: number, zz: number): [number, number, number] => [u[0] * r + v[0] * s, u[1] * r + v[1] * s, zz];
    m = mergeMeshes(m, box([pt(r0, -w / 2, 0), pt(r1, -w / 2, 0), pt(r1, w / 2, 0), pt(r0, w / 2, 0), pt(r0, -w / 2, T), pt(r1, -w / 2, T), pt(r1, w / 2, T), pt(r0, w / 2, T)]));
  }
  return m;
}

/** Turns a standing part upside down (180° about X), keeping it on the bed between Z = 0 and H. */
export function upsideDown(m: Mesh, H: number): Mesh {
  const pos = new Float32Array(m.pos.length);
  for (let k = 0; k < pos.length; k += 3) {
    pos[k] = m.pos[k];
    pos[k + 1] = -m.pos[k + 1];
    pos[k + 2] = H - m.pos[k + 2];
  }
  return { ...m, pos };
}

/** a closed round body from its outline [radius, height] listed bottom to top, moved up by dz (both ends on the axis) */
export function roundBody(outline: [number, number][], dz = 0, n = 96): { pos: Float32Array; idx: Uint32Array } {
  const pos: number[] = [], idx: number[] = [], last = outline.length - 1;
  for (const [r, z] of outline) for (let i = 0; i < n; i++) pos.push(r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n), z + dz);
  for (let j = 0; j < last; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i, b = j * n + ((i + 1) % n);
      if (outline[j][0]) idx.push(a, b, b + n);
      if (outline[j + 1][0]) idx.push(a, b + n, a + n);
    }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}
