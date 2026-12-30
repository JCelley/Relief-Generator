/** shared by the lamp shape tests */
import loadManifold, { type Manifold, type ManifoldToplevel } from 'manifold-3d';
import { DEFAULT_PARAMS, type ReliefParams } from '../src/core/params';
import { lampPanels, lampShape, perimeter } from '../src/core/lampShape';
import { lithophaneGrid } from '../src/core/litho';
import type { Mesh } from '../src/core/mesh';

export const lamp = (o: Partial<ReliefParams> = {}): ReliefParams => ({
  ...DEFAULT_PARAMS, mode: 'lithophane', lithoShape: 'lamp', lampFitter: 'snap', lampDiameter: 120, lampTopDiameter: 80, lampWaist: 70, lampHeight: 120, lithoGrid: 1, ...o,
});
// a fresh copy for every test: its memory is only freed with it
export let wasm: ManifoldToplevel;
export const freshWasm = async () => {
  wasm = await loadManifold();
  wasm.setup();
};
export const solid = (m: Mesh): Manifold => new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.pos, triVerts: m.idx }));
/** directed edges without a matching reverse one */
export function openEdges(m: Mesh): number {
  const n = m.h.length, seen = new Map<number, number>();
  for (let t = 0; t < m.idx.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const e = m.idx[t + k] * n + m.idx[t + ((k + 1) % 3)];
      seen.set(e, (seen.get(e) ?? 0) + 1);
    }
  let bad = 0;
  for (const [e, c] of seen) if (c !== 1 || seen.get((e % n) * n + Math.floor(e / n)) !== 1) bad++;
  return bad;
}
/** an unrolled shade, checkered */
export const strip = (p: ReliefParams) => {
  const s = lampShape(p), h = 300, w = Math.round((h * perimeter(s.sides, s.R)) / s.S);
  return { w, h, data: Float32Array.from({ length: w * h }, (_, i) => ((Math.floor((i % w) / 30) + Math.floor(i / w / 30)) % 2 ? 1 : 0)) };
};
export const gridOf = (p: ReliefParams) => lithophaneGrid(strip(p), p, lampPanels(p, 5));

export const forms: [string, Partial<ReliefParams>][] = [
  ['cone', { lampForm: 'cone' }],
  ['cone, wider at the top', { lampForm: 'cone', lampDiameter: 90, lampTopDiameter: 130 }],
  ['vase', { lampForm: 'vase', lampTopDiameter: 110 }],
  ['dome', { lampForm: 'dome' }],
  ['pointed dome', { lampForm: 'dome', lampDomeTop: 'pointed', lampDomeWall: 10, lampHeight: 160 }],
  ['triangle', { lampCross: 'polygon', lampSides: 3 }],
  ['tapered square', { lampCross: 'polygon', lampSides: 4, lampForm: 'cone' }],
  ['flared pentagon', { lampCross: 'polygon', lampSides: 5, lampForm: 'cone', lampDiameter: 85, lampTopDiameter: 125 }],
  ['tapered hexagon', { lampCross: 'polygon', lampSides: 6, lampForm: 'cone' }],
  ['octagon vase', { lampCross: 'polygon', lampSides: 8, lampForm: 'vase', lampTopDiameter: 100 }],
  ['12-sided dome', { lampCross: 'polygon', lampSides: 12, lampForm: 'dome' }],
];

