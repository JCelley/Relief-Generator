import { beforeAll, describe, expect, it } from 'vitest';
import loadManifold, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import { DEFAULT_PARAMS, type ReliefParams } from '../src/core/params';
import { buildKit, kitDims, kitIssue, kitPlacement, kitProblem, minKitDiameter, moved, PUCK_LIGHT } from '../src/core/lampKit';
import type { Mesh } from '../src/core/mesh';

const lamp = (o: Partial<ReliefParams> = {}): ReliefParams => ({
  ...DEFAULT_PARAMS, mode: 'lithophane', lithoShape: 'lamp', lampFitter: 'spin', lampDiameter: 127, lampHeight: 120, lithoMax: 3, ...o,
});
let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
  wasm.setup();
});
const solid = (m: Mesh): Manifold => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.idx }));
const hit = (a: Manifold, b: Manifold) => a.intersect(b).volume();

describe('spinning lamp base', () => {
  const cases: [string, Partial<ReliefParams>][] = [
    ['127 mm lamp', {}],
    ['app default', { lampDiameter: 100 }],
    ['smallest for the puck', { lampDiameter: minKitDiameter(PUCK_LIGHT.diameter, PUCK_LIGHT.height, true) }],
    ['largest', { lampDiameter: 250, lampHeight: 250, lithoMax: 6 }],
    ['smallest puck', { puckDiameter: 52, puckHeight: 4 }],
    ['tall wide puck', { puckDiameter: 90, puckHeight: 30, lampDiameter: 160 }],
  ];
  it.each(cases)('%s: turns freely and holds together', (_, o) => {
    const p = lamp(o);
    expect(kitProblem(p)).toBeNull();
    const d = kitDims(p), at = kitPlacement(d), kit = buildKit(wasm, d), sp = kit.spin!;
    for (const m of [kit.base, sp.foot, sp.spacer, sp.tray, sp.bearing]) {
      expect(solid(m).status()).toBe('NoError');
      expect(solid(m).decompose().length).toBe(1);
      expect(solid(m).boundingBox().min[2]).toBeCloseTo(0, 3);
    }
    expect(solid(sp.fit).decompose().length).toBe(3);

    const turn = solid(moved(kit.base, at.base));
    const [foot, spacer, tray, bearing, puck] = [
      moved(sp.foot, at.foot), moved(sp.spacer, at.spacer), moved(sp.tray, at.tray), moved(sp.bearing, at.bearing), moved(kit.puck, at.puck),
    ].map(solid);
    // whatever way it is turned, the turntable stays clear of all that stands still
    const still = wasm.Manifold.union([foot, spacer, tray, puck]);
    for (const deg of [0, 13, 31, 45, 77]) expect(turn.rotate(0, 0, deg).minGap(still, 3)).toBeGreaterThan(0.6);
    // it rests on the bearing's outer ring only, the clamped parts on the inner one only
    expect(hit(turn, bearing)).toBeLessThan(1);
    const outer = wasm.Manifold.cylinder(300, 30.9, 30.9, 64, true), inner = wasm.Manifold.cylinder(300, 27.5, 27.5, 64, true);
    expect(hit(turn.translate(0, 0, -0.3), bearing)).toBeGreaterThan(5);
    expect(hit(turn.translate(0, 0, -0.3), bearing.intersect(outer))).toBeLessThan(0.01);
    for (const [part, dz] of [[foot, 0.2], [spacer, -0.2]] as const) {
      expect(hit(part, bearing)).toBeLessThan(0.01);
      expect(hit(part.translate(0, 0, dz), bearing)).toBeGreaterThan(5);
      expect(hit(part.translate(0, 0, dz), bearing.subtract(inner))).toBeLessThan(0.01);
    }
    // lifted by the shade, it catches under the tray
    expect(hit(turn.translate(0, 0, 1), tray)).toBeGreaterThan(20);
    // stationary parts do not overlap; the tray's arms grip the puck
    expect(hit(tray, spacer) + hit(spacer, foot) + hit(foot, bearing)).toBeLessThan(0.01);
    expect(hit(tray, puck)).toBeGreaterThan(5);
    expect(hit(tray, puck)).toBeLessThan(200);
    // a screw of 3 mm passes tray and spacer and bites the foot
    const a = Math.PI / 4;
    const screw = wasm.Manifold.cylinder(200, 1.5, 1.5, 32, true).translate(20.5 * Math.cos(a), 20.5 * Math.sin(a), 0);
    expect(hit(screw, tray) + hit(screw, spacer)).toBe(0);
    expect(hit(screw, foot)).toBeGreaterThan(8);
    // the cord's plug (16 × 20 mm) drops from the tray down through the foot
    const plug = wasm.Manifold.cube([16, 20, 60], true).translate(0, 0, -20);
    expect(hit(plug, wasm.Manifold.union([foot, spacer, tray, bearing]))).toBe(0);
  });

  it('says what does not fit, with a value that does', () => {
    for (const o of [{ lampDiameter: 80 }, { puckDiameter: 40 }, { lithoMax: 1.5 }]) {
      const i = kitIssue(lamp(o))!;
      expect(kitIssue(lamp({ ...o, [i.key]: i.value }))).toBeNull();
    }
  });
});
