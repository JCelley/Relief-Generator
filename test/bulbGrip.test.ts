import { beforeEach, describe, expect, it } from 'vitest';
import { bulbCrown, bulbOutline, bulbProblem, bulbRadius } from '../src/core/bulbGrip';
import { lampShape } from '../src/core/lampShape';
import { lampHeightOf, lithoMesh } from '../src/core/litho';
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

  it('a shade the bulb can\'t get into is refused', () => {
    expect(bulbProblem(lamp({ ...B, lampForm: 'dome' }))).toMatch(/dome/);
    expect(bulbProblem(lamp({ ...B, lampForm: 'vase', lampWaist: 110 }))).toMatch(/130/);
    expect(bulbProblem(lamp({ lampDiameter: 80 }))).toBeNull();
  });

  it('the picture is upright when it hangs, and the collar follows its settings', () => {
    const p = lamp(B), c = bulbCrown(p);
    expect(bulbCrown(lamp({ ...B, bulbDrop: 15 })).height).toBeCloseTo(c.height + 10);
    expect(Math.min(...bulbCrown(lamp({ ...B, bulbFit: 1 })).rows.map((r) => r[0]))).toBeCloseTo(59);
    // the grid's first row is the picture's bottom: it must be the far end from the bed
    const g = gridOf(p), m = lithoMesh(g, p).mesh;
    expect(m.pos[2]).toBeCloseTo(lampHeightOf(p, g), 3);
    expect(lampShape(p).S).toBe(120);
  });
});
