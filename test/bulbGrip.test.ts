import { beforeEach, describe, expect, it } from 'vitest';
import { bulbCrown, bulbFingers, bulbOutline, bulbProblem, bulbRadius } from '../src/core/bulbGrip';
import { lampShape, scaleAt } from '../src/core/lampShape';
import { asUsed, lampHeightOf, lithoMesh } from '../src/core/litho';
import { upsideDown } from '../src/core/mesh';
import { freshWasm, gridOf, lamp, openEdges, solid, wasm } from './lampHelpers';

beforeEach(freshWasm);

const B = { lampFitter: 'bulb', lampDiameter: 150, lampTopDiameter: 165, lampWaist: 130 } as const;
const shapes: [string, Parameters<typeof lamp>[0]][] = [
  ['straight', { ...B }],
  ['narrowest', { ...B, lampDiameter: 130 }],
  ['tapered', { ...B, lampForm: 'cone', lampDiameter: 130 }],
  ['hourglass', { ...B, lampForm: 'vase', lampDiameter: 165 }],
  ['six sides', { ...B, lampCross: 'polygon', lampSides: 6 }],
  ['five-sided hourglass', { ...B, lampCross: 'polygon', lampSides: 5, lampForm: 'vase', lampDiameter: 165 }],
  ['triangle', { ...B, lampCross: 'polygon', lampSides: 3 }],
];

describe('ceiling bulb grip', () => {
  it('follows the measured bulb', () => {
    for (const [d, h] of [[125, 27.7], [123, 37.9], [120, 43.8], [117, 46.68]]) expect(2 * bulbRadius(h - 27.7)).toBeCloseTo(d, 6);
    for (let h = 0; h < 18.9; h += 0.1) expect(bulbRadius(h + 0.1)).toBeLessThanOrEqual(bulbRadius(h) + 1e-9);
  });

  it.each(shapes)('%s: one closed solid that holds the bulb and lets it in', (_, o) => {
    const p = lamp({ ...o, lithoGrid: 0.6 }), g = gridOf(p), mesh = lithoMesh(g, p).mesh, c = bulbCrown(p), H = lampHeightOf(p, g);
    expect(bulbProblem(p)).toBeNull();
    expect(openEdges(mesh)).toBe(0);
    const printed = solid(mesh), b = printed.boundingBox();
    expect(printed.status()).toBe('NoError');
    expect(printed.decompose().length).toBe(1);
    expect(b.min[2]).toBeCloseTo(0, 3);
    expect(b.max[2]).toBeCloseTo(H, 3);
    // prints on the collar: nothing leans out more than 45°, and it stands on a full ring
    const bed = printed.slice(0.2);
    expect(bed.area()).toBeGreaterThan(1500);
    const { pos, idx } = mesh;
    // the collar and the cone; the wall above has the picture's own bumps
    let worst = 0;
    for (let t = 3 * mesh.topTris; t < idx.length; t += 3) {
      const v = [0, 1, 2].map((k) => [0, 1, 2].map((q) => pos[3 * idx[t + k] + q]));
      if (Math.min(...v.map((q) => q[2])) < 0.6 || Math.max(...v.map((q) => q[2])) > c.height + 0.01) continue;
      const [a, d] = [1, 2].map((k) => v[k].map((x, q) => x - v[0][q]));
      const n = [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
      if (Math.hypot(...n) > 1e-3) worst = Math.min(worst, n[2] / Math.hypot(...n));
    }
    expect(worst).toBeGreaterThan(-0.73);
    // as it hangs: the bulb touches the grip but does not go into it, and can't drop through
    const hung = solid(upsideDown(mesh, H)), up = H - c.height + c.widest, o2 = bulbOutline();
    const whole = [o2.body, o2.face].map((q) => wasm.Manifold.revolve(new wasm.CrossSection([q]), 360));
    const bulb = (dz: number) => whole.map((q) => q.translate([0, 0, up + dz]));
    const hit = (dz: number) => bulb(dz).reduce((a, q) => a + hung.intersect(q).volume(), 0);
    expect(bulb(0)[0].volume()).toBeGreaterThan(0);
    expect(hit(0)).toBeLessThan(25);
    expect(hit(1)).toBeGreaterThan(300);
    // on its way in from below it touches nothing
    const path = wasm.Manifold.cylinder(up + 40, 62.5, 62.5, 360).translate([0, 0, -40]); // everywhere its widest part goes
    expect(hung.intersect(path).volume()).toBeLessThan(1);
    // the collar fits the can
    const can = hung.slice(up + 1).bounds();
    expect(can.max[0]).toBeCloseTo(67, 1);
  });

  it.each([
    ['round dome', {}],
    ['narrowest dome', { lampDiameter: 130 }],
    ['pointed dome', { lampDomeTop: 'pointed', lampDomeWall: 10, lampHeight: 165 }],
    ['six-sided dome', { lampCross: 'polygon', lampSides: 6 }],
  ] as [string, Parameters<typeof lamp>[0]][])('%s: one solid whose fingers snap over the bulb', (_, o) => {
    const p = lamp({ ...B, lampForm: 'dome', ...o, lithoGrid: 0.8 }), g = gridOf(p), mesh = lithoMesh(g, p).mesh, c = bulbCrown(p), H = lampHeightOf(p, g);
    expect(bulbProblem(p)).toBeNull();
    expect(openEdges(mesh)).toBe(0);
    const shells = solid(mesh).decompose(); // the dome and its 16 fingers, which a slicer joins
    expect(shells.length).toBe(17);
    for (const s of shells) expect(s.volume()).toBeGreaterThan(100);
    const printed = wasm.Manifold.union(shells), b = printed.boundingBox();
    expect(printed.decompose().length).toBe(1);
    expect(b.min[2]).toBeCloseTo(0, 3);
    expect(b.max[2]).toBeGreaterThan(H);
    expect(printed.slice(0.2).area()).toBeGreaterThan(600);
    // gaps between the fingers up in the can, a closed ring below them
    expect(printed.slice(c.height - c.widest).decompose().length).toBe(16);
    expect(printed.slice(c.height - c.widest + 17).decompose().length).toBe(1);
    const o2 = bulbOutline(), up = H - c.height + c.widest, hung = printed.rotate([180, 0, 0]).translate([0, 0, H]);
    const whole = [o2.body, o2.face].map((q) => wasm.Manifold.revolve(new wasm.CrossSection([q]), 360));
    const hit = (dz: number) => whole.reduce((a, q) => a + hung.intersect(q.translate([0, 0, up + dz])).volume(), 0);
    expect(hit(0)).toBeLessThan(15);
    expect(hit(1)).toBeGreaterThan(50); // dropping 1 mm would already bend the fingers
    // they only have to bend about 2 mm for the widest part to pass, and only they are in its way
    const way = wasm.Manifold.cylinder(60, 62.5, 62.5, 360).translate([0, 0, up]);
    const inWay = hung.intersect(way).boundingBox();
    expect(inWay.min[2] - up).toBeGreaterThan(8);
    const tips = bulbFingers(p)[0].pos;
    let r = Infinity;
    for (let k = 0; k < tips.length; k += 3) r = Math.min(r, Math.hypot(tips[k], tips[k + 1]));
    expect(62.5 - r).toBeGreaterThan(1.5);
    expect(62.5 - r).toBeLessThan(2.2);
  });

  const flex: [string, Parameters<typeof lamp>[0]][] = [
    ['125 mm', {}],
    ['125 mm, six sides', { lampCross: 'polygon', lampSides: 6 }],
    ['95 mm', { bulbDiameter: 95, lampDiameter: 110 }],
    ['150 mm', { bulbDiameter: 150, lampDiameter: 180 }],
  ];
  it.each(flex)('flexing dome for a %s bulb: one plain ring with two bumps', (_, o) => {
    const p = lamp({ ...B, lampForm: 'dome', bulbSnap: 'flex', ...o, lithoGrid: 0.8 }), g = gridOf(p), mesh = lithoMesh(g, p).mesh, c = bulbCrown(p), H = lampHeightOf(p, g);
    const R = p.bulbDiameter / 2;
    expect(bulbProblem(p)).toBeNull();
    expect(openEdges(mesh)).toBe(0);
    const printed = solid(mesh);
    expect(printed.decompose().length).toBe(1);
    expect(printed.boundingBox().min[2]).toBeCloseTo(0, 3);
    const hung = printed.rotate([180, 0, 0]).translate([0, 0, H]), up = H - c.height + c.widest, o2 = bulbOutline(p.bulbDiameter);
    const whole = [o2.body, o2.face].map((q) => wasm.Manifold.revolve(new wasm.CrossSection([q]), 360));
    const hit = (dz: number) => whole.reduce((a, q) => a + hung.intersect(q.translate([0, 0, up + dz])).volume(), 0);
    expect(hit(0)).toBeLessThan(15);
    expect(hit(1.5)).toBeGreaterThan(5);
    // only the two bumps are in the widest part's way, on opposite sides, by about 1.6 mm
    const inWay = hung.intersect(wasm.Manifold.cylinder(60, R, R, 360).translate([0, 0, up])).decompose();
    expect(inWay.length).toBe(2);
    expect(inWay[0].boundingBox().min[0] * inWay[1].boundingBox().min[0]).toBeLessThan(0);
    const d = R - Math.min(...c.rows.map((r) => r.r));
    expect(d).toBeCloseTo((1.57 * p.bulbDiameter) / 125, 1);
    // beside them the ring has room to move in as it bends oval
    const side = hung.slice(up + 12).intersect(wasm.CrossSection.square([4, 400], true)).bounds();
    expect(side.max[1]).toBeCloseTo(R + 4.5, 1);
    expect(hung.slice(up + 12).intersect(wasm.CrossSection.circle(R + 2.3, 360)).intersect(wasm.CrossSection.square([4, 400], true)).area()).toBeLessThan(0.01);
  });

  it.each([95, 150])('other shades and fingers fit a %s mm bulb too', (bulbDiameter) => {
    for (const lampForm of ['straight', 'dome'] as const) {
      const p = lamp({ ...B, lampForm, bulbDiameter, lampDiameter: bulbDiameter + 20, lithoGrid: 0.8 }), g = gridOf(p), mesh = lithoMesh(g, p).mesh, c = bulbCrown(p), H = lampHeightOf(p, g);
      expect(openEdges(mesh)).toBe(0);
      const printed = wasm.Manifold.union(solid(mesh).decompose());
      expect(printed.decompose().length).toBe(1);
      const hung = printed.rotate([180, 0, 0]).translate([0, 0, H]), o2 = bulbOutline(bulbDiameter);
      const hit = (dz: number) => [o2.body, o2.face].reduce((a, q) => a + hung.intersect(wasm.Manifold.revolve(new wasm.CrossSection([q]), 360).translate([0, 0, H - c.height + c.widest + dz])).volume(), 0);
      expect(hit(0)).toBeLessThan(25);
      expect(hit(1)).toBeGreaterThan(40);
    }
    expect(bulbProblem(lamp({ ...B, lampDiameter: bulbDiameter + 3, bulbDiameter }))).toMatch(new RegExp(String(bulbDiameter + 5)));
  });

  it('a hanging dome has its pictures upright: bottom at the tip', () => {
    const p = lamp({ ...B, lampForm: 'dome' }), s = lampShape(p), g = gridOf(p);
    expect(scaleAt(s, 0)).toBeLessThan(0.01);
    expect(scaleAt(s, s.S)).toBeCloseTo(1);
    // solid band at the rim, which is the top row, and not at the tip
    const row = (j: number) => Array.from(g.z.subarray(j * g.nx, (j + 1) * g.nx));
    expect(Math.min(...row(g.ny - 1))).toBeCloseTo(3);
    expect(Math.min(...[30, 40, 50].flatMap(row))).toBeLessThan(1);
    // a mark low in the picture ends up near the tip, on the same side as in a shade that is open below
    const z = g.z.slice().fill(1), i0 = Math.round(g.nx * 0.2), j0 = Math.round(g.ny * 0.35);
    z[j0 * g.nx + i0] = 3;
    const spot = (q: typeof p) => {
      const m = asUsed(lithoMesh({ ...g, z }, q).mesh, q, g), v = m.h.indexOf(3);
      return { a: Math.atan2(m.pos[3 * v + 1], m.pos[3 * v]), z: m.pos[3 * v + 2] };
    };
    const dome = spot(p), open = spot(lamp({ ...B }));
    expect(dome.z).toBeLessThan(0.4 * s.H);
    expect(dome.a).toBeCloseTo(open.a, 1);
  });

  it('a shade the bulb can\'t get into is refused', () => {
    expect(bulbProblem(lamp({ ...B, lampForm: 'dome', lampDiameter: 120 }))).toMatch(/130/);
    expect(bulbProblem(lamp({ ...B, lampForm: 'vase', lampWaist: 110 }))).toMatch(/130/);
    expect(bulbProblem(lamp({ lampDiameter: 80 }))).toBeNull();
  });

  it('the picture is upright when it hangs, and the collar follows its settings', () => {
    const p = lamp(B), c = bulbCrown(p);
    expect(bulbCrown(lamp({ ...B, bulbDrop: 15 })).height).toBeCloseTo(c.height + 10);
    expect(Math.min(...bulbCrown(lamp({ ...B, bulbFit: 1 })).rows.map((r) => r.r))).toBeCloseTo(59);
    // the grid's first row is the picture's bottom: it must be the far end from the bed
    const g = gridOf(p), m = lithoMesh(g, p).mesh;
    expect(m.pos[2]).toBeCloseTo(lampHeightOf(p, g), 3);
    expect(lampShape(p).S).toBe(120);
  });
});
