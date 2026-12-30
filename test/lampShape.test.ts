import { beforeEach, describe, expect, it } from 'vitest';
import { around, lampShape, perimeter, THIN } from '../src/core/lampShape';
import { lithophaneGrid, lithoMesh } from '../src/core/litho';
import { lidPicture } from '../src/core/lampLid';
import { decimateGrid, meshVolume } from '../src/core/mesh';
import { rasterKey, textField, type TextField } from '../src/core/text';
import type { LithoText } from '../src/core/lithoText';
import { forms, freshWasm, gridOf, lamp, openEdges, solid, strip } from './lampHelpers';

beforeEach(freshWasm);

describe('lamp shade shapes', () => {
  it.each(forms)('%s: one closed solid of the right size, with every kind of hardware', (_, o) => {
    for (const lampFitter of ['none', 'snap', 'lip', 'ring'] as const) {
      const p = lamp({ ...o, lampFitter }), s = lampShape(p), g = gridOf(p), mesh = lithoMesh(g, p).mesh;
      expect(openEdges(mesh)).toBe(0);
      expect(meshVolume(mesh)).toBeGreaterThan(0);
      if (lampFitter === 'ring') continue; // hub and spokes are shells of their own
      const m = solid(mesh);
      expect(m.status()).toBe('NoError');
      expect(m.decompose().length).toBe(1);
      const b = m.boundingBox();
      expect(b.min[2]).toBeCloseTo(0, 3);
      const h = (s.H * g.heightMm) / s.S;
      if (s.dome) expect(b.max[2]).toBeGreaterThan(h + 0.7);
      else expect(b.max[2]).toBeCloseTo(h, 3);
      // the wall is as thick as asked, measured square to it: the volume of a solid shell
      if (lampFitter === 'none') {
        const full = lithoMesh({ ...g, z: g.z.map(() => 2) }, p).mesh;
        let area = 0;
        for (let i = 0; i < 2000; i++) area += (perimeter(s.sides, s.at(((i + 0.5) / 2000) * s.S).r + 1 * s.at(((i + 0.5) / 2000) * s.S).ar) * s.S) / 2000;
        expect(meshVolume(full) / (area * 2)).toBeCloseTo(1, 1);
      }
    }
  });

  it.each(forms)('%s: the preview keeps its corners and stays closed', (_, o) => {
    const p = lamp({ ...o, lithoGrid: 0.5 }), g = gridOf(p), s = lampShape(p);
    for (const step of THIN) {
      const small = decimateGrid(g, (g.nx * g.ny) / (step * step), THIN);
      expect((g.nx - 1) % (small.nx - 1)).toBe(s.sides || s.dome ? 0 : (g.nx - 1) % (small.nx - 1));
      expect(openEdges(lithoMesh(small, p).mesh)).toBe(0);
    }
  });

  it('sizes are as set: bottom, top, waist', () => {
    const s = lampShape(lamp({ lampForm: 'vase', lampWaistAt: 40, lampTopDiameter: 110 }));
    expect(s.at(0).r).toBeCloseTo(60);
    expect(s.at(s.S).r).toBeCloseTo(55);
    let least = s.at(0);
    for (let v = 0; v <= s.S; v += 0.2) if (s.at(v).r < least.r) least = s.at(v);
    expect(least.r).toBeCloseTo(35, 1);
    expect(least.z).toBeCloseTo(5 + 0.4 * 110, 0);
    // a tall pointed dome leans little enough to print, a round one lies flat on top
    expect(lampShape(lamp({ lampForm: 'dome', lampDomeTop: 'pointed', lampDomeWall: 5, lampDiameter: 80, lampHeight: 110 })).lean).toBeLessThan(55);
    expect(lampShape(lamp({ lampForm: 'dome' })).lean).toBeGreaterThan(85);
  });

  it('a polygon has its corners between the pictures', () => {
    for (const n of [3, 5, 8]) {
      expect(Math.hypot(...around(n, 0))).toBeCloseTo(1 / Math.cos(Math.PI / n));
      expect(Math.hypot(...around(n, 1 / n))).toBeCloseTo(1 / Math.cos(Math.PI / n));
      expect(Math.hypot(...around(n, 0.5 / n))).toBeCloseTo(1);
    }
  });
});

describe('text on a tapered shade', () => {
  const w = 220, h = 80, mask = new Float32Array(w * h);
  for (let j = 10; j < 70; j++) for (let i = 10; i < 210; i++) mask[j * w + i] = 1; // a bar of 20 × 6 mm
  const t: LithoText = { id: 1, text: 'I', font: 'Montserrat', size: 6, spacing: 0, arc: 0, rotation: 0, x: 0, y: 0, place: 'wrap', pics: [0], repeat: 1, tone: 'light', back: 'none', edge: 2 };
  const fields = new Map<string, TextField>([[rasterKey(t), textField({ key: '', w, h, pxPerMm: 10, mask })]]);
  it('keeps its size where the shade is narrow', () => {
    const p = lamp({ lampForm: 'cone', lithoGrid: 0.25, lampFitter: 'none', lithoTexts: [{ ...t, y: 40 }] });
    const s = lampShape(p), g = lithophaneGrid({ ...strip(p), data: strip(p).data.fill(0.5) }, p, 1, fields);
    const y = g.heightMm / 2 + 40, j = Math.round(y / g.dy);
    let n = 0;
    for (let i = 0; i < g.nx; i++) if (g.z[j * g.nx + i] < 0.9) n++;
    expect((n * g.dx * s.at(y).r) / s.R).toBeCloseTo(20, 0);
  });
  it('goes on a lid without a picture, on a plate in the opposite tone', () => {
    const p = lamp({ lampLid: 'litho', lithoTexts: [{ ...t, place: 'lid' }] });
    const l = lidPicture(null, p, fields, 0.25), at = (x: number, y: number) => l.mach.z[Math.round((y + l.half) / l.mach.dy) * l.mach.nx + Math.round((x + l.half) / l.mach.dx)];
    expect(at(8, 0)).toBeCloseTo(0.8, 2);
    expect(at(8, 6)).toBeCloseTo(3, 2);
    // and not on the shade
    const plain = lithophaneGrid(strip(p), { ...p, lithoTexts: [] }, 5), g = lithophaneGrid(strip(p), p, 5, fields);
    expect(g.z).toEqual(plain.z);
  });
});
