import { beforeAll, describe, expect, it } from 'vitest';
import loadManifold, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import { DEFAULT_PARAMS, type ReliefParams } from '../src/core/params';
import { buildKit, kitDims, kitIssue, kitPlacement, kitProblem, minKitDiameter, moved, PUCK_LIGHT, RUBBER_FEET } from '../src/core/lampKit';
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
    ['smallest for the puck', { lampDiameter: minKitDiameter(PUCK_LIGHT.diameter, PUCK_LIGHT.height, '6810') }],
    ['largest', { lampDiameter: 250, lampHeight: 250, lithoMax: 6 }],
    ['smallest puck', { puckDiameter: 52, puckHeight: 4 }],
    ['skate: 127 mm lamp', { lampBearing: '608' }],
    ['skate: smallest for the puck', { lampBearing: '608', lampDiameter: minKitDiameter(PUCK_LIGHT.diameter, PUCK_LIGHT.height, '608') }],
    ['skate: smallest puck and shade', { lampBearing: '608', puckDiameter: 52, puckHeight: 4, lampDiameter: minKitDiameter(52, 4, '608') }],
    ['skate: largest', { lampBearing: '608', lampDiameter: 250, lampHeight: 250, lithoMax: 6 }],
    ['tall wide puck', { puckDiameter: 90, puckHeight: 30, lampDiameter: 160 }],
  ];
  it.each(cases)('%s: turns freely and holds together', (_, o) => {
    const p = lamp(o);
    expect(kitProblem(p)).toBeNull();
    const d = kitDims(p), at = kitPlacement(d), kit = buildKit(wasm, d), sp = kit.spin!;
    const skate = d.bearing === '608', none = wasm.Manifold.union([]);
    for (const m of [kit.base, sp.foot, sp.tray, ...(sp.spacer ? [sp.spacer, sp.bearing] : [])]) {
      expect(solid(m).status()).toBe('NoError');
      expect(solid(m).decompose().length).toBe(1);
      expect(solid(m).boundingBox().min[2]).toBeCloseTo(0, 3);
    }
    expect(Boolean(sp.spacer)).toBe(!skate);
    expect(solid(sp.fit).decompose().length).toBe(skate ? 2 : 3);
    expect(solid(sp.bearing).decompose().length).toBe(skate ? 3 : 1);

    const turn = solid(moved(kit.base, at.base));
    const spacer = sp.spacer ? solid(moved(sp.spacer, at.spacer)) : none;
    const [foot, tray, bearing, puck] = [
      moved(sp.foot, at.foot), moved(sp.tray, at.tray), moved(sp.bearing, at.bearing), moved(kit.puck, at.puck),
    ].map(solid);
    // whatever way it is turned, the turntable stays clear of all that stands still
    const still = wasm.Manifold.union([foot, spacer, tray, puck]);
    for (const deg of [0, 13, 31, 45, 77]) expect(turn.rotate(0, 0, deg).minGap(still, 3)).toBeGreaterThan(0.6);
    // skate: prints rubbed on the foot with 1 mm between them
    if (skate) {
      expect(turn.minGap(foot, 3)).toBeGreaterThan(1.7);
      expect(turn.boundingBox().min[2] - foot.boundingBox().min[2]).toBeCloseTo(7.26, 2);
    }
    // it rests on the bearing's outer ring only, the clamped parts on the inner one only
    expect(hit(turn, bearing)).toBeLessThan(1);
    const rods = (r: number) => {
      const c = wasm.Manifold.cylinder(300, r, r, 64, true);
      return skate ? wasm.Manifold.union([90, 210, 330].map((g) => c.translate(27, 0, 0).rotate(0, 0, g))) : c;
    };
    const outer = rods(skate ? 9.5 : 30.9), inner = rods(skate ? 6 : 27.5);
    const grip = skate ? 0.02 : 5; // rollers touch the turntable at three small spots
    expect(hit(turn.translate(0, 0, -0.3), bearing)).toBeGreaterThan(grip);
    if (skate) for (const b of bearing.decompose()) expect(hit(turn.translate(0, 0, -0.3), b)).toBeGreaterThan(grip);
    expect(hit(turn.translate(0, 0, -0.3), bearing.intersect(outer))).toBeLessThan(0.01);
    for (const [part, dz] of skate ? ([[foot, 0.2]] as const) : ([[foot, 0.2], [spacer, -0.2]] as const)) {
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
    if (skate) {
      // the rollers can't climb off their posts, and turn clear of the hub
      expect(hit(tray, bearing)).toBe(0);
      expect(tray.minGap(bearing, 10)).toBeLessThan(6);
      expect(foot.subtract(inner).minGap(bearing.subtract(rods(9)), 3)).toBeGreaterThan(0.5);
    }
    const tray0 = tray.boundingBox().min[2];
    for (const deg of skate ? [30, 150, 270] : [45, 135, 225, 315]) {
      const at = (m: Manifold) => m.translate(20.5, 0, 0).rotate(0, 0, deg);
      const screw = at(wasm.Manifold.cylinder(200, 1.5, 1.5, 32, true));
      expect(hit(screw, tray) + hit(screw, spacer)).toBe(0);
      expect(hit(screw, foot)).toBeGreaterThan(8);
      // plastic all round under its head, and a 16 mm screw stays above the table and the foot's air path
      const seat = at(wasm.Manifold.cylinder(1.4, 2.8, 2.8, 32).subtract(wasm.Manifold.cylinder(1.4, 1.8, 1.8, 32))).translate(0, 0, tray0 + 0.1);
      expect(hit(seat, tray) / seat.volume()).toBeGreaterThan(0.99);
      expect(tray0 + 1.6 - 16 - foot.boundingBox().min[2]).toBeGreaterThan(skate ? 2.2 : 1);
    }
    // rubber feet drop into closed pockets under the foot, stand out and leave a solid floor above
    const fr = d.bottom.r - 2, z0 = foot.boundingBox().min[2], ring = (r0: number, r1: number, h: number) =>
      wasm.Manifold.cylinder(h, r1, r1, 48).subtract(wasm.Manifold.cylinder(h, r0, r0, 48));
    for (const deg of [45, 135, 225, 315]) {
      const at = (m: Manifold, z: number) => m.translate(fr - 8, 0, z0 + z).rotate(0, 0, deg);
      const pad = at(wasm.Manifold.cylinder(RUBBER_FEET.height, RUBBER_FEET.diameter / 2, RUBBER_FEET.diameter / 2, 48), 0.8 - RUBBER_FEET.height);
      expect(hit(pad, foot)).toBeLessThan(0.01);
      expect(hit(pad.translate(0, 0, 0.2), foot)).toBeGreaterThan(10);
      const wall = at(ring(4.7, 5.9, 0.7), 0.05), floor = at(wasm.Manifold.cylinder(3.5, 5, 5, 48), 0.85);
      expect(hit(wall, foot) / wall.volume()).toBeGreaterThan(0.99);
      expect(hit(floor, foot) / floor.volume()).toBeGreaterThan(0.99);
    }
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
