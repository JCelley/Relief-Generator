import { beforeAll, describe, expect, it } from 'vitest';
import loadManifold, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import { DEFAULT_PARAMS, type ReliefParams } from '../src/core/params';
import { buildKit, kitDims, kitIssue, kitPlacement, kitProblem, minKitDiameter, moved, PUCK_LIGHT } from '../src/core/lampKit';
import { lithophaneGrid, lithoMesh } from '../src/core/litho';
import { meshVolume, type Mesh } from '../src/core/mesh';

const lamp = (o: Partial<ReliefParams> = {}): ReliefParams => ({
  ...DEFAULT_PARAMS, mode: 'lithophane', lithoShape: 'lamp', lampFitter: 'snap', lampDiameter: 127, lampHeight: 120, lithoMax: 3, lithoGrid: 1, ...o,
});
let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
  wasm.setup();
});

/** directed edges without a matching reverse one */
function openEdges(m: Mesh): number {
  const n = m.h.length, seen = new Map<number, number>();
  for (let t = 0; t < m.idx.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const e = m.idx[t + k] * n + m.idx[t + ((k + 1) % 3)];
      seen.set(e, (seen.get(e) ?? 0) + 1);
    }
  let bad = 0;
  for (const [e, c] of seen) if (seen.get((e % n) * n + Math.floor(e / n)) !== c) bad++;
  return bad;
}
const solid = (m: Mesh): Manifold => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.idx }));
/** radius of a circle a part leaves free or fills, probed with a thin upright rod */
const filled = (s: Manifold, r: number, deg: number, z: number) => {
  const a = (deg * Math.PI) / 180;
  return s.intersect(wasm.Manifold.cube([0.02, 0.02, 0.02], true).translate(r * Math.cos(a), r * Math.sin(a), z)).volume() > 4e-6;
};
const bounds = (m: Mesh) => solid(m).boundingBox();
/** a strip with the lamp's proportions, half black and half white */
const strip = (p: ReliefParams) => {
  const w = Math.round((400 * Math.PI * p.lampDiameter) / p.lampHeight);
  return { w, h: 400, data: Float32Array.from({ length: w * 400 }, (_, i) => (i % w < w / 2 ? 0 : 1)) };
};
const shadeOf = (p: ReliefParams) => lithoMesh(lithophaneGrid(strip(p), p, 5), p).mesh;

describe('lamp base and lid', () => {
  it('matches the CAD parts for the lamp it was designed on', () => {
    const { base, lid } = buildKit(wasm, kitDims(lamp({ lampClip: 'loose' }))) as { base: Mesh; lid: Mesh };
    // volumes and sizes of models/lithophane-lamp, from the CAD program
    expect(meshVolume(base) / 184704).toBeCloseTo(1, 2);
    expect(meshVolume(lid) / 96653).toBeCloseTo(1, 2);
    expect(bounds(base).max[2]).toBeCloseTo(17, 2);
    expect(bounds(lid).max[2]).toBeCloseTo(16, 2);
    expect(bounds(base).max[0]).toBeCloseTo(74, 1);
  });

  const cases: [string, Partial<ReliefParams>][] = [
    ['as printed', {}],
    ['app default', { lampDiameter: 100 }],
    ['smallest for the puck', { lampDiameter: minKitDiameter(PUCK_LIGHT.diameter, PUCK_LIGHT.height) }],
    ['largest', { lampDiameter: 250, lampHeight: 250, lithoMax: 6 }],
    ['thin wall', { lithoMax: 2 }],
    ['thin puck', { puckHeight: 4 }],
    ['tall wide puck', { puckDiameter: 90, puckHeight: 30, lampDiameter: 140 }],
    ['tiny puck and shade', { puckDiameter: 30, lampDiameter: minKitDiameter(30, 8), puckHeight: 8 }],
  ];
  it.each(cases)('%s: closed solids that fit together', (_, o) => {
    const p = lamp(o);
    expect(kitProblem(p)).toBeNull();
    // whole pixels round the shade's height by a few hundredths
    const d = kitDims({ ...p, lampHeight: lithophaneGrid(strip(p), p, 5).heightMm }), at = kitPlacement(d);
    expect(Math.abs(d.shadeH - p.lampHeight)).toBeLessThan(0.15);
    const kit = buildKit(wasm, d);
    for (const m of [kit.base, kit.lid!, kit.puck]) {
      expect(openEdges(m)).toBe(0);
      expect(solid(m).decompose().length).toBe(1);
      expect(meshVolume(m)).toBeGreaterThan(0);
    }
    const shadeMesh = shadeOf(p);
    expect(openEdges(shadeMesh)).toBe(0);
    const shade = solid(shadeMesh), base = solid(moved(kit.base, at.base)), lid = solid(moved(kit.lid!, at.lid)), puck = solid(moved(kit.puck, at.puck));
    // clicked together, nothing cuts into the shade: the bumps sit inside its grooves
    expect(shade.intersect(base).volume()).toBeLessThan(1);
    expect(shade.intersect(lid).volume()).toBeLessThan(2.5);
    expect(shade.minGap(base, 5)).toBeLessThan(0.01); // stands on its seat
    // pulled 1 mm up, the bumps catch on the groove's edge, and more on the lid than on the base
    const pull = (part: Manifold, dz: number) => shade.intersect(part.translate(0, 0, dz)).volume();
    expect(pull(base, -1)).toBeGreaterThan(0.2);
    expect(pull(lid, 1)).toBeGreaterThan(pull(base, -1) * (d.top!.snaps / d.bottom.snaps));
    // the arms squeeze the puck and hook over it; nothing else touches it
    const grab = puck.intersect(base).volume();
    expect(grab).toBeGreaterThan(5);
    expect(grab).toBeLessThan(200);
    expect(puck.translate(0, 0, 1.5).intersect(base).volume()).toBeGreaterThan(grab);
  });

  it('fits the pocket to the puck size typed in', () => {
    for (const [dia, h] of [[59.52, 8.11], [65, 10], [50, 12]]) {
      const d = kitDims(lamp({ puckDiameter: dia, puckHeight: h }));
      const s = solid(buildKit(wasm, d).base);
      // halfway up the pocket wall, between an arm and the cord channel
      const z = d.floor + h / 2;
      expect(filled(s, dia / 2 + 0.1, 76, z)).toBe(false);
      expect(filled(s, dia / 2 + 0.2, 76, z)).toBe(true);
      expect(filled(s, dia / 2 - 3, 76, d.floor - 0.1)).toBe(true);
      expect(d.deck).toBeCloseTo(d.floor + h - 0.11);
    }
  });

  it('says why a base cannot be made', () => {
    expect(kitProblem(lamp({ lampDiameter: 60 }))).toMatch(/at least 79 mm/);
    expect(kitProblem(lamp({ lithoMax: 1.5 }))).toMatch(/max thickness/);
    // the value the warning's button sets does clear it
    for (const o of [{ lampDiameter: 60 }, { lithoMax: 1.5 }, { lampDiameter: 40, puckDiameter: 150, puckHeight: 30 }]) {
      const i = kitIssue(lamp(o))!;
      expect(kitIssue(lamp({ ...o, [i.key]: i.value }))).toBeNull();
    }
  });

  it('cuts the grooves only for the snap-on parts, inside a solid band', () => {
    const p = lamp({ lithoBorder: 0 });
    const v = (f: ReliefParams['lampFitter']) => meshVolume(shadeOf({ ...p, lampFitter: f, lithoBorder: 4 }));
    // two grooves: cross-section 0.8 × (2.5 + 0.4) / 2 round a 127 mm bore
    expect(v('none') - v('snap')).toBeCloseTo(2 * 1.16 * Math.PI * 127.8, -1);
    const g = lithophaneGrid(strip(p), p, 5);
    for (let j = 0; j < g.ny; j++) if (j * g.dy < 4) for (let i = 0; i < g.nx; i++) expect(g.z[j * g.nx + i]).toBeCloseTo(3);
  });
});
