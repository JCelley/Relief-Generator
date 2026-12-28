import { describe, expect, it } from 'vitest';
import { lithoTextSpots, remapPics, type LithoText } from '../src/core/lithoText';
import { lithophaneGrid, lithoMesh } from '../src/core/litho';
import { rasterKey, textField, type TextField } from '../src/core/text';
import { DEFAULT_PARAMS, type ReliefParams } from '../src/core/params';
import type { MachGrid } from '../src/core/resample';

// a "letter": a 20 × 6 mm bar drawn at 10 px/mm, with a 1 mm margin
const w = 220, h = 80, mask = new Float32Array(w * h);
for (let j = 10; j < 70; j++) for (let i = 10; i < 210; i++) mask[j * w + i] = 1;
const text = (o: Partial<LithoText> = {}): LithoText => ({
  id: 1, text: 'I', font: 'Montserrat', size: 6, spacing: 0, arc: 0, rotation: 0, x: 0, y: 0, place: 'wrap', pics: [0], repeat: 1, tone: 'light', back: 'none', edge: 2, ...o,
});
const fields = new Map<string, TextField>([[rasterKey(text()), textField({ key: '', w, h, pxPerMm: 10, mask })]]);

const D = 100, W = Math.PI * D, PANELS = 4, pw = W / PANELS;
const lamp = (o: Partial<ReliefParams> = {}): ReliefParams => ({
  ...DEFAULT_PARAMS, mode: 'lithophane', lithoShape: 'lamp', lampDiameter: D, lampHeight: 60, lithoMin: 0.8, lithoMax: 3, lithoBorder: 0, lampDivider: 2, lithoGrid: 0.25, ...o,
});
// a ramp round the shade, so every spot has a thickness of its own
const lum = { w: 600, h: 115, data: Float32Array.from({ length: 600 * 115 }, (_, i) => 0.3 + (0.4 * (i % 600)) / 600) };
const make = (texts: LithoText[], o: Partial<ReliefParams> = {}) => lithophaneGrid(lum, lamp({ lithoTexts: texts, ...o }), PANELS, fields);
const zAt = (m: MachGrid, x: number, y: number) => m.z[Math.round(y / m.dy) * m.nx + Math.round((((x % W) + W) % W) / m.dx)];
const plain = make([]);

describe('text on a lithophane', () => {
  it('glowing letters are thin, dark ones thick, and the rest is left alone', () => {
    for (const [tone, t] of [['light', 0.8], ['dark', 3]] as const) {
      const m = make([text({ tone })]);
      expect(zAt(m, W / 2, 30)).toBeCloseTo(t, 3); // over the divider in the middle too
      expect(zAt(m, W / 2 + 9.5, 32.5)).toBeCloseTo(t, 3);
      expect(zAt(m, W / 2 + 10.5, 30)).toBeCloseTo(zAt(plain, W / 2 + 10.5, 30), 5);
      expect(zAt(m, W / 2 + 5, 34)).toBeCloseTo(zAt(plain, W / 2 + 5, 34), 5);
    }
  });

  it('runs across the seam and closes up there', () => {
    const m = make([text({ x: W / 2 })]);
    for (const x of [-9, -3, 0, 3, 9]) expect(zAt(m, x, 30)).toBeCloseTo(0.8, 3);
    for (let j = 0; j < m.ny; j++) expect(m.z[j * m.nx + m.nx - 1]).toBe(m.z[j * m.nx]);
  });

  it('repeats evenly round the shade', () => {
    const m = make([text({ repeat: 3, x: 10 })]);
    for (let k = 0; k < 3; k++) expect(zAt(m, W / 2 + 10 + (k * W) / 3, 30)).toBeCloseTo(0.8, 3);
    expect(zAt(m, W / 2 + 10 + W / 6, 30)).toBeCloseTo(zAt(plain, W / 2 + 10 + W / 6, 30), 5);
  });

  it('goes only on the pictures picked, and stops at their edges', () => {
    const m = make([text({ place: 'pics', pics: [1, 3, 9], x: pw / 2 - 5 })]);
    for (let k = 0; k < PANELS; k++) {
      const x = (k + 1) * pw - 5;
      if (k === 1 || k === 3) expect(zAt(m, x, 30)).toBeCloseTo(0.8, 3);
      else expect(zAt(m, x, 30)).toBeCloseTo(zAt(plain, x, 30), 5);
    }
    // 5 mm of the bar would hang over into the next picture
    expect(zAt(m, 2 * pw + 3, 30)).toBeCloseTo(zAt(plain, 2 * pw + 3, 30), 5);
  });

  it('outline and strip are in the opposite tone', () => {
    const o = make([text({ back: 'outline' })]);
    expect(zAt(o, W / 2 + 5, 34)).toBeCloseTo(3, 3);
    expect(zAt(o, W / 2 + 5, 36)).toBeCloseTo(zAt(plain, W / 2 + 5, 36), 5);
    const s = make([text({ back: 'strip', tone: 'dark' })]);
    for (const x of [5, 60, 150, 250, 310]) expect(zAt(s, x, 34)).toBeCloseTo(0.8, 3);
    expect(zAt(s, W / 2, 30)).toBeCloseTo(3, 3);
    expect(zAt(s, 60, 36)).toBeCloseTo(zAt(plain, 60, 36), 5);
    // a strip on a picture stays on that picture
    const q = make([text({ back: 'strip', place: 'pics', pics: [2] })]);
    expect(zAt(q, 2 * pw + 3, 30)).toBeCloseTo(3, 3);
    expect(zAt(q, 2 * pw + 0.5, 30)).toBeCloseTo(3, 3); // the divider
    expect(zAt(make([text({ tone: 'dark', back: 'strip', place: 'pics', pics: [2] })]), 2 * pw + 0.5, 30)).toBeCloseTo(3, 3);
    expect(zAt(q, 2 * pw - 3, 30)).toBeCloseTo(zAt(plain, 2 * pw - 3, 30), 5);
  });

  it('leaves the rims for the lamp hardware solid', () => {
    const m = make([text({ y: -28 })], { lampFitter: 'spin' });
    for (const y of [0, 2, 3.75]) expect(zAt(m, W / 2 + 5, y)).toBeCloseTo(3, 3);
    expect(zAt(m, W / 2 + 5, 4.5)).toBeCloseTo(0.8, 3);
    expect(lithoMesh(m, lamp({ lampFitter: 'spin' })).mesh.idx.length).toBeGreaterThan(0);
  });

  it('turns with its rotation, and also works on a flat plate', () => {
    const p = { ...lamp({ lithoShape: 'flat', widthMm: 100, lithoBorder: 3 }), lithoTexts: [text({ rotation: 90, x: 20, y: 0 })] };
    const m = lithophaneGrid({ w: 200, h: 120, data: new Float32Array(24000).map((_, i) => (i % 200) / 200) }, p, 0, fields);
    const at = (x: number, y: number) => m.z[Math.round(y / m.dy) * m.nx + Math.round(x / m.dx)];
    expect(at(70, 38.5)).toBeCloseTo(0.8, 3);
    expect(at(70, 21.5)).toBeCloseTo(0.8, 3);
    expect(at(75, 30)).toBeGreaterThan(0.9);
    expect(at(0.5, 30)).toBeCloseTo(3, 3);
    // letters may run into the frame, a strip stops at it
    const f = lithophaneGrid({ w: 200, h: 120, data: new Float32Array(24000).fill(0.5) }, { ...p, lithoTexts: [text({ back: 'strip', tone: 'dark' })] }, 0, fields);
    expect(f.z[Math.round(30 / f.dy) * f.nx + Math.round(2 / f.dx)]).toBeCloseTo(3, 3);
    expect(f.z[Math.round(30 / f.dy) * f.nx + Math.round(10 / f.dx)]).toBeCloseTo(0.8, 3);
  });

  it('stays with its pictures when they are moved or taken out', () => {
    const [t] = remapPics([text({ pics: [0, 2, 3] })], (k) => (k === 2 ? null : k > 2 ? k - 1 : k));
    expect(t.pics).toEqual([0, 2]);
    expect(lithoTextSpots({ ...t, place: 'pics' }, { W, H: 60, lamp: true, panels: 2, divider: 2 })).toHaveLength(1);
  });
});
