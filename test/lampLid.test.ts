import { beforeEach, describe, expect, it } from 'vitest';
import type { LidStyle, ReliefParams } from '../src/core/params';
import { buildKit, joinLid, kitDims, LID_H } from '../src/core/lampKit';
import { LID_STYLES, lidOpenings, lidPicture, lidPlate, lidRadius } from '../src/core/lampLid';
import { freshWasm, lamp, openEdges, solid, wasm } from './lampHelpers';

beforeEach(freshWasm);

describe('lids', () => {
  const styles = LID_STYLES.map(([v]) => v);
  it.each(styles.flatMap((s) => [[s, 60, 0], [s, 120, 0], [s, 250, 0], [s, 60, 3], [s, 120, 6]] as [LidStyle, number, number][]))('%s, Ø %d, %d sides: one piece with room between its holes', (lampLid, top, sides) => {
    const p = lamp({ lampLid, lampForm: 'cone', lampTopDiameter: top, lampCross: sides ? 'polygon' : 'round', lampSides: sides || 6 });
    const d = kitDims(p), lid = buildKit(wasm, d).lid!;
    expect(openEdges(lid)).toBe(0);
    expect(solid(lid).decompose().length).toBe(1);
    const R = top / 2 - (lampLid === 'litho' ? 6 : 8.5), cs = wasm.CrossSection;
    const holes = lidOpenings(lampLid, R, sides).map((h) => new cs([h]));
    expect(holes.length).toBeGreaterThan(lampLid === 'litho' ? 5 : 4);
    for (const h of holes) expect(h.area()).toBeGreaterThan(8);
    // holes grown by 0.9 mm still do not meet: webs of 1.8 mm or more
    const grown = holes.map((h) => h.offset(0.9, 'Round'));
    expect(cs.union(grown).area()).toBeCloseTo(grown.reduce((a, h) => a + h.area(), 0), 0);
    for (const h of lidOpenings(lampLid, R, sides)) for (const [x, y] of h) expect(lidRadius(sides, x, y)).toBeLessThan(R + 0.1);
  });

  it('a picture lid: the plate closes the hole, flat outside, picture inside', () => {
    for (const o of [{}, { lampCross: 'polygon', lampSides: 5 }, { lampCross: 'polygon', lampSides: 4 }] as Partial<ReliefParams>[]) {
      const p = lamp({ ...o, lampLid: 'litho', lithoMax: 5 });
      const lum = { w: 100, h: 100, data: Float32Array.from({ length: 10000 }, (_, i) => (i % 100) / 100) };
      const l = lidPicture(lum, p, undefined, 0.5), plate = lidPlate(l, LID_H);
      expect(openEdges(plate)).toBe(0);
      expect(l.mach.zMax).toBeLessThanOrEqual(4);
      const lid = joinLid(wasm, buildKit(wasm, kitDims(p)).lid!, plate), s = solid(lid).rotate(0, 0, -l.turn);
      expect(s.decompose().length).toBe(1);
      expect(s.boundingBox().max[2]).toBeCloseTo(LID_H, 3);
      const thick = (x: number) => s.intersect(wasm.Manifold.cube([0.2, 0.2, 40], true).translate(x, 0, LID_H)).volume() / 0.04;
      expect(thick(-20)).toBeGreaterThan(thick(20) + 0.5); // dark on the left as seen from above
      expect(thick(20)).toBeGreaterThan(0.7);
    }
  });
});
