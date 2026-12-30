import { beforeEach, describe, expect, it } from 'vitest';
import type { ReliefParams } from '../src/core/params';
import { lampShape } from '../src/core/lampShape';
import { buildKit, kitDims, kitIssue, kitPlacement, kitProblem, moved } from '../src/core/lampKit';
import { lithoMesh } from '../src/core/litho';
import type { Mesh } from '../src/core/mesh';
import { forms, freshWasm, gridOf, lamp, openEdges, solid, wasm } from './lampHelpers';

beforeEach(freshWasm);

describe('base and lid for every shape', () => {
  const kits: [string, Partial<ReliefParams>][] = [
    ...forms,
    ['square', { lampCross: 'polygon', lampSides: 4 }],
    ['small hexagon', { lampCross: 'polygon', lampDiameter: 80 }],
    ['large 12-sided', { lampCross: 'polygon', lampSides: 12, lampDiameter: 240, lampForm: 'cone' }],
  ];
  it.each(kits.flatMap(([n, o]) => (['snug', 'tight'] as const).map((c) => [`${n}, ${c}`, { ...o, lampClip: c }] as [string, Partial<ReliefParams>])))('%s', (_, o) => {
    const p = lamp(o);
    expect(kitProblem(p)).toBeNull();
    const g = gridOf(p), s = lampShape(p), d = kitDims({ ...p, lampHeight: (s.H * g.heightMm) / s.S }), at = kitPlacement(d), kit = buildKit(wasm, d);
    expect(Boolean(kit.lid)).toBe(p.lampForm !== 'dome');
    // the shade's front corner is the kit's back one when the sides are odd
    const shade = solid(lithoMesh(g, p).mesh).rotate(0, 0, s.sides % 2 ? 180 : 0);
    const parts: [Mesh, number, number][] = [[kit.base, at.base, -1]];
    if (kit.lid) parts.push([kit.lid, at.lid, 1]);
    for (const [m, dz, out] of parts) {
      expect(openEdges(m)).toBe(0);
      const part = solid(moved(m, dz));
      expect(part.decompose().length).toBe(1);
      const hit = (z: number) => shade.intersect(part.translate(0, 0, z)).volume();
      // clicked in, only the bumps touch, lightly; a pull is held at once
      expect(hit(0)).toBeLessThan(p.lampClip === 'tight' ? 12 : 1);
      expect(hit(0.5 * out)).toBeGreaterThan(hit(0) + 0.3);
    }
  });

  it('snug clips hold sooner than loose ones, tight ones press', () => {
    const pull = (lampClip: ReliefParams['lampClip'], z: number) => {
      const p = lamp({ lampClip, lithoGrid: 0.5 }), g = gridOf(p), d = kitDims({ ...p, lampHeight: g.heightMm });
      return solid(lithoMesh(g, p).mesh).intersect(solid(moved(buildKit(wasm, d).base, kitPlacement(d).base - z))).volume();
    };
    expect(pull('loose', 0.4)).toBeLessThan(0.05);
    expect(pull('snug', 0.4)).toBeGreaterThan(0.2);
    expect(pull('tight', 0)).toBeGreaterThan(pull('snug', 0));
  });

  it('asks for a wider top when the lid has no room', () => {
    const p = lamp({ lampForm: 'cone', lampTopDiameter: 40 }), i = kitIssue(p)!;
    expect(i.key).toBe('lampTopDiameter');
    expect(kitIssue({ ...p, [i.key]: i.value })).toBeNull();
    expect(kitIssue(lamp({ lampForm: 'dome', lampTopDiameter: 40 }))).toBeNull();
  });
});
