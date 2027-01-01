import { beforeAll, describe, expect, it } from 'vitest';
import loadManifold, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import { DEFAULT_PARAMS, type ReliefParams } from '../src/core/params';
import { buildKit, isMotorKit, kitDims, kitPlacement, kitProblem, minKitDiameter, moved, MOTOR_TURN_S, PUCK_LIGHT, RUBBER_FEET } from '../src/core/lampKit';
import type { Mesh } from '../src/core/mesh';

const lamp = (o: Partial<ReliefParams> = {}): ReliefParams => ({
  ...DEFAULT_PARAMS, mode: 'lithophane', lithoShape: 'lamp', lampFitter: 'spin', lampBearing: '608', lampTurn: 'motor', lampDiameter: 127, lithoMax: 3, ...o,
});
let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await loadManifold();
  wasm.setup();
});
const solid = (m: Mesh): Manifold => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.idx }));
const hit = (a: Manifold, b: Manifold) => a.intersect(b).volume();
const DEG = 288;

describe('motor under a lamp on skate bearings', () => {
  const smallest = minKitDiameter(PUCK_LIGHT.diameter, PUCK_LIGHT.height, '608');
  const cases: [string, Partial<ReliefParams>][] = [
    ['127 mm lamp', {}],
    ['smallest lamp, thin shade', { lampDiameter: smallest, lithoMax: 2 }],
    ['largest', { lampDiameter: 250, lampHeight: 250, lithoMax: 6 }],
    ['smallest, shaft far off', { lampDiameter: smallest, lithoMax: 2, motorOffset: 10, motorShaft: 6, motorEar: 5 }],
    ['shaft near the middle, thin ears', { motorOffset: 6, motorShaft: 4, motorEar: 1.5 }],
  ];
  it.each(cases)('%s: fits, presses and lets the cord through', (_, o) => {
    const p = lamp(o);
    expect(kitProblem(p)).toBeNull();
    const d = kitDims(p), at = kitPlacement(d), kit = buildKit(wasm, d), sp = kit.spin!, mo = sp.motor!;
    for (const m of [sp.foot, mo.box, mo.holder, mo.wheel]) {
      expect(solid(m).status()).toBe('NoError');
      expect(solid(m).decompose().length).toBe(1);
    }
    expect(solid(mo.print).decompose().length).toBe(2);
    expect(solid(mo.print).boundingBox().min[2]).toBeCloseTo(0, 3);
    const [turn, foot, tray, bearing] = [moved(kit.base, at.base), moved(sp.foot, at.foot), moved(sp.tray, at.tray), moved(sp.bearing, at.bearing)].map(solid);
    const [box, holder, wheel, motor, tire] = [mo.box, mo.holder, mo.wheel, mo.motor, mo.tire].map((m) => solid(moved(m, at.motor)));
    const z0 = box.boundingBox().min[2];

    // the foot stands on the box; nothing overlaps
    expect(foot.boundingBox().min[2] - z0).toBeCloseTo(32, 3);
    expect(hit(foot, box)).toBeLessThan(0.01);
    expect(hit(holder, motor) + hit(wheel, motor) + hit(tire, wheel)).toBeLessThan(0.05);
    const gap = (a: Manifold, b: Manifold) => a.minGap(b, 3);
    expect(gap(motor, box)).toBeGreaterThan(0.65);
    expect(gap(motor, foot)).toBeGreaterThan(0.45);
    expect(gap(tire, bearing)).toBeGreaterThan(1);
    expect(gap(wheel, turn)).toBeGreaterThan(1);
    expect(gap(wheel, tray)).toBeGreaterThan(1);
    // what stands still stays clear of the turntable, which the tire just touches
    expect(turn.minGap(wasm.Manifold.union([foot, tray, box, motor, holder]), 3)).toBeGreaterThan(0.6);
    expect(hit(tire, turn)).toBeLessThan(0.05);
    expect(gap(tire, turn)).toBeLessThan(0.1);

    // swinging on its post the holder moves the wheel straight in and out, without touching anything but the spring's post
    const c = Math.cos((DEG * Math.PI) / 180), s = Math.sin((DEG * Math.PI) / 180), x = 30.1, y = 31;
    const P = [c * x - s * y, s * x + c * y];
    const swing = (m: Manifold, deg: number) => m.translate(-P[0], -P[1], 0).rotate(0, 0, deg).translate(P[0], P[1], 0);
    for (const deg of [-2, 1]) {
      const sign = Math.sign(swing(tire, deg).intersect(turn).volume() - 0.5);
      expect(hit(swing(motor, deg), wasm.Manifold.union([box, foot]))).toBeLessThan(0.01);
      expect(hit(swing(wheel, deg), wasm.Manifold.union([foot, bearing, tray]))).toBeLessThan(0.01);
      if (deg === 1) expect(sign).toBe(1); // this way it presses on the turntable
      else expect(sign).toBe(-1);
    }
    const spring = holder.intersect(box);
    expect(spring.volume()).toBeGreaterThan(10);
    expect(spring.decompose().length).toBe(1);
    expect(spring.boundingBox().max[2] - z0).toBeLessThan(15); // only the leaf, near the floor

    // the plug (16 × 20 mm) passes tray, foot and box, and there is room for two lever connectors
    const plug = wasm.Manifold.cube([16, 20, 120], true);
    expect(hit(plug, wasm.Manifold.union([foot, tray, bearing, box, holder, motor]))).toBe(0);
    const connectors = wasm.Manifold.cube([20, 28, 15], true).translate(-28, 8, z0 + 2.5 + 7.5);
    expect(hit(connectors, wasm.Manifold.union([foot, box, holder, motor]))).toBe(0);

    // three screws hold the foot on the box, heads below the foot's top
    const fz = foot.boundingBox().min[2], colR = d.bottom.r - 2 - 6.5;
    for (const deg of [40, 140, 253]) {
      const put = (m: Manifold) => m.translate(colR, 0, 0).rotate(0, 0, deg);
      const shank = put(wasm.Manifold.cylinder(16, 1.5, 1.5, 32).translate(0, 0, fz + 2.3 - 16)), head = put(wasm.Manifold.cylinder(2.6, 3.2, 3.2, 32).translate(0, 0, fz + 2.35));
      expect(hit(shank, foot)).toBeLessThan(0.01);
      expect(hit(shank, box)).toBeGreaterThan(8);
      expect(hit(head, foot)).toBeLessThan(0.01);
      expect(hit(head, turn)).toBe(0);
      const wall = put(wasm.Manifold.cylinder(13, 3.5, 3.5, 32).subtract(wasm.Manifold.cylinder(13, 1.6, 1.6, 32)).translate(0, 0, fz - 14));
      expect(hit(wall, box) / wall.volume()).toBeGreaterThan(0.99);
    }
    // rubber feet: closed pockets with plastic above them
    const boxR = box.boundingBox().max[1];
    for (const deg of [45, 135, 225, 345]) {
      const put = (m: Manifold) => m.translate(boxR - 8, 0, z0).rotate(0, 0, deg);
      const pad = put(wasm.Manifold.cylinder(RUBBER_FEET.height, RUBBER_FEET.diameter / 2, RUBBER_FEET.diameter / 2, 48).translate(0, 0, 0.8 - RUBBER_FEET.height));
      const roof = put(wasm.Manifold.cylinder(1.5, 5, 5, 48).translate(0, 0, 0.85));
      expect(hit(pad, box)).toBeLessThan(0.01);
      expect(hit(roof, box) / roof.volume()).toBeGreaterThan(0.99);
    }
  });

  it('keeps the turntable, tray and lid of the hand-turned lamp', () => {
    const [a, b] = (['motor', 'hand'] as const).map((lampTurn) => buildKit(wasm, kitDims(lamp({ lampTurn }))));
    expect(b.spin!.motor).toBeUndefined();
    for (const [m, n] of [[a.base, b.base], [a.spin!.tray, b.spin!.tray], [a.lid!, b.lid!]]) {
      const [s, t] = [solid(m), solid(n)];
      expect(s.subtract(t).volume() + t.subtract(s).volume()).toBeLessThan(0.5);
    }
    expect(MOTOR_TURN_S).toBeGreaterThan(85);
    expect(MOTOR_TURN_S).toBeLessThan(105);
  });

  it('is for skate bearings only', () => {
    expect(isMotorKit(lamp())).toBe(true);
    expect(isMotorKit(lamp({ lampBearing: '6810' }))).toBe(false);
    expect(isMotorKit(lamp({ lampFitter: 'snap' }))).toBe(false);
  });
});
