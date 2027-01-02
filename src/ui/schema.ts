import type { ReliefParams } from '../core/params';
import { BORDER_STYLES } from '../core/layout';
import { LID_STYLES } from '../core/lampLid';

export type Field =
  | {
      key: keyof ReliefParams;
      label: string;
      kind: 'range';
      min: number;
      max: number;
      step: number;
      unit?: string;
      length?: boolean;
      advanced?: boolean;
      litho?: boolean;
      help?: string;
      /** a feed rate (mm/min): shown per minute in the current units */
      rate?: boolean;
      cam?: boolean;
      group?: CamGroup;
      /** in the Stock & border section */
      stock?: boolean;
      /** common values offered in the number box's drop-down (mm for lengths) */
      presets?: [number, string][];
    }
  | { key: keyof ReliefParams; label: string; kind: 'select'; options: [string, string, string?][]; advanced?: boolean; litho?: boolean; cam?: boolean; group?: CamGroup; stock?: boolean; help?: string }
  | { key: keyof ReliefParams; label: string; kind: 'check'; advanced?: boolean; litho?: boolean; cam?: boolean; group?: CamGroup; stock?: boolean; help?: string };

/** sub-sections of the G-code section */
export type CamGroup = 'job' | 'rough' | 'finish' | 'detail' | 'cutout' | 'machine';
export const CAM_GROUPS: Record<CamGroup, string> = {
  job: 'Job',
  rough: 'Roughing',
  finish: 'Finishing',
  detail: 'Detail (rest machining)',
  cutout: 'Cutout',
  machine: 'Machine',
};

/** `length: true` fields are lengths in mm and follow the mm/inch toggle. */
export const FIELDS: Field[] = [
  // lithophane (3D print)
  {
    key: 'lithoShape',
    label: 'Shape',
    kind: 'select',
    options: [
      ['flat', 'Flat rectangle'],
      ['rounded', 'Rounded corners'],
      ['oval', 'Oval / circle'],
      ['heart', 'Heart'],
      ['curved', 'Curved (arc)'],
      ['lamp', 'Lamp shade (several pictures)'],
    ],
    litho: true,
    help: 'Oval and heart fit inside the picture (crop the photo square for a circle). Curved: bent into an arc with the picture outside, so it stands on its own. Lamp shade: your pictures all the way round, on a round or many-sided shade that can be straight, tapered, a vase or a dome.',
  },
  { key: 'lithoRadius', label: 'Radius', kind: 'range', min: 15, max: 400, step: 1, unit: 'mm', length: true, litho: true, help: 'Radius of the inside of the arc. Smaller = more curved. The width is measured along the curve.' },
  { key: 'lithoCorner', label: 'Corner radius', kind: 'range', min: 1, max: 40, step: 0.5, unit: 'mm', length: true, litho: true, help: 'Radius of the rounded corners. Larger = softer, more rounded look.' },
  {
    key: 'lampCross',
    label: 'Seen from above',
    kind: 'select',
    options: [['round', 'Round'], ['polygon', 'Flat sides (polygon)']],
    litho: true,
    help: 'Round: pictures wrap round the curve. Flat sides: a prism or pyramid shape with one picture on every side. Works with every side view below.',
  },
  { key: 'lampSides', label: 'Sides', kind: 'range', min: 3, max: 12, step: 1, litho: true, help: 'Number of flat sides. Each side shows one picture; with fewer pictures than sides they start over.' },
  {
    key: 'lampForm',
    label: 'Seen from the side',
    kind: 'select',
    options: [['straight', 'Straight'], ['cone', 'Tapered (cone)'], ['vase', 'Vase'], ['dome', 'Dome (closed top)']],
    litho: true,
    help: 'Tapered: set the bottom and top sizes; either one can be the bigger. Vase: draws in to a waist and flares out again. Dome: closes over the top, so it needs no lid.',
  },
  { key: 'lampDiameter', label: 'Lamp diameter', kind: 'range', min: 40, max: 250, step: 1, unit: 'mm', length: true, litho: true, help: 'Inside diameter of the lamp shade (at the bottom, if it is not straight). For flat sides: measured inside from one side straight across, which for an even number of sides is from flat to flat.' },
  { key: 'lampTopDiameter', label: 'Top diameter', kind: 'range', min: 20, max: 250, step: 1, unit: 'mm', length: true, litho: true, help: 'Inside diameter at the top. Smaller than the bottom: tapers up. Larger: tapers down. The snap-on lid needs at least 60 mm (2.4").' },
  { key: 'lampWaist', label: 'Waist diameter', kind: 'range', min: 20, max: 250, step: 1, unit: 'mm', length: true, litho: true, help: 'Inside diameter where the vase is narrowest.' },
  { key: 'lampWaistAt', label: 'Waist height', kind: 'range', min: 10, max: 90, step: 1, unit: '%', litho: true, help: 'How far up the waist is: 50 % = halfway.' },
  {
    key: 'lampDomeTop',
    label: 'Dome top',
    kind: 'select',
    options: [['round', 'Round'], ['pointed', 'Pointed (easier to print)']],
    litho: true,
    help: 'Round: the very top is nearly flat, so it needs supports inside while printing. Pointed: an arch that rises to a point; tall enough, it prints without supports.',
  },
  { key: 'lampDomeWall', label: 'Upright part', kind: 'range', min: 5, max: 80, step: 1, unit: '%', litho: true, help: 'How much of the height is a straight wall before the dome starts.' },
  {
    key: 'lampDomeMap',
    label: 'Pictures',
    kind: 'select',
    options: [['sides', 'Side by side round it'], ['over', 'One over the whole dome']],
    litho: true,
    help: 'Side by side: each picture has its own slice, which narrows to a point at the top, so keep faces in the lower half. One over the whole dome: the first picture is draped over it, centred on the top and seen best from above.',
  },
  { key: 'lampHeight', label: 'Lamp height', kind: 'range', min: 30, max: 250, step: 1, unit: 'mm', length: true, litho: true, help: 'Height of the lamp shade.' },
  { key: 'lithoMax', label: 'Max thickness', kind: 'range', min: 1.5, max: 6, step: 0.1, unit: 'mm', length: true, litho: true, help: 'Thickness of the darkest areas. 2.5–4 mm for white PLA, 3 mm is typical. Above 4 mm the shadows go solid black and lose detail. If the whole print looks too dark, lower this (e.g. 2.6 mm).' },
  { key: 'lithoMin', label: 'Min thickness', kind: 'range', min: 0.4, max: 2, step: 0.05, unit: 'mm', length: true, litho: true, help: 'Thickness of the lightest areas. 0.6–0.8 mm with a 0.4 mm nozzle. Thinner is brighter but can break or print with pinholes; if highlights look washed out, raise it a little (0.8 → 1.0 mm).' },
  { key: 'lithoBrightness', label: 'Brightness', kind: 'range', min: -0.5, max: 0.5, step: 0.01, litho: true, help: 'Lightens (+) or darkens (−) the picture before it becomes thickness.' },
  { key: 'lithoContrast', label: 'Contrast', kind: 'range', min: 0.5, max: 2, step: 0.01, litho: true, help: 'Above 1 spreads light and dark further apart; below 1 softens.' },
  { key: 'lithoGamma', label: 'Midtone darkness', kind: 'range', min: 0.3, max: 3, step: 0.05, litho: true, help: 'Above 1 makes midtones thicker (darker when lit); below 1 makes them lighter.' },
  { key: 'lithoBorder', label: 'Frame', kind: 'range', min: 0, max: 15, step: 0.5, unit: 'mm', length: true, litho: true, help: 'Solid border at full thickness around the picture (for a lamp shade: the bands at top and bottom). Stiffens the part. 0 = none.' },
  { key: 'lampDivider', label: 'Divider', kind: 'range', min: 0, max: 10, step: 0.5, unit: 'mm', length: true, litho: true, help: 'Solid strip between neighbouring pictures on the lamp shade. 0 = pictures run straight into each other.' },
  {
    key: 'lampFitter',
    label: 'Lamp hardware',
    kind: 'select',
    options: [
      ['none', 'None (open both ends)'],
      ['snap', 'Snap-on base & lid (puck light)'],
      ['spin', 'Spinning base & lid (ball bearing)'],
      ['lip', 'Lip for a puck light'],
      ['ring', 'Ring fitter (harp / socket)'],
      ['bulb', 'Ceiling bulb grip (flood bulb)'],
    ],
    litho: true,
    help: 'None: set it over a puck light or LED candle. Snap-on base & lid: two more parts to print, sized to this shade, that click onto its ends; the base holds an LED puck light. Spinning base & lid: the same, on bought ball bearings, so you can turn the shade by hand while the light and its cord stand still. Lip: a ledge at the bottom that rests on a puck light. Ring fitter: a hub with a centre hole on three spokes, for a lamp harp (spider washer) or an E12/E14 / E26/E27 socket ring. Ceiling bulb grip: a collar that hangs the shade on an LED flood bulb (BR40 or another size) in a recessed ceiling light. Unscrew the bulb, push its screw end up through the collar from inside the shade until the collar stops on it, and screw both back in. A dome snaps on instead: push it up onto the bulb until they click.',
  },
  { key: 'bulbDiameter', label: 'Bulb diameter', kind: 'range', min: 60, max: 160, step: 0.1, unit: 'mm', length: true, litho: true, help: 'The bulb across its widest part, measured with calipers or by wrapping a strip of paper round it (length ÷ 3.1416). The grip is scaled from a measured 125 mm BR40; bulbs of another size can curve differently, so print just the collar first and try it. For small changes to how tight it is, use Grip size.', presets: [[95, 'BR30 (about)'], [125, 'BR40 (measured)']] },
  {
    key: 'bulbSnap',
    label: 'Dome snaps on with',
    kind: 'select',
    options: [
      ['fingers', 'Springy fingers'],
      ['flex', 'Flexing collar (no fingers)'],
    ],
    litho: true,
    help: 'Fingers: 16 springy fingers bend out round the bulb; lets out the most warm air. Flexing collar: a smooth, thin collar with two low bumps inside, on opposite sides. It bends slightly oval as the bulb goes through and springs back. Push on evenly at the sides with the bumps.',
  },
  { key: 'bulbDrop', label: 'Collar below bulb', kind: 'range', min: 0, max: 40, step: 0.5, unit: 'mm', length: true, litho: true, help: 'How far the straight collar goes on below the widest part of the bulb before the shade widens. Raise it if the shade would touch the ceiling or the trim ring. A dome needs 19 mm (0.75") so its collar can bend, so smaller values change nothing there.' },
  { key: 'bulbFit', label: 'Grip size', kind: 'range', min: -2, max: 2, step: 0.1, unit: 'mm', length: true, litho: true, help: 'Makes the grip opening a little wider (+) or narrower (−) than the bulb. Wider: the shade hangs lower, and a dome snaps on easier but holds less. Narrower: it sits higher, and a dome holds tighter.' },
  {
    key: 'lampBearing',
    label: 'Bearing',
    kind: 'select',
    options: [
      ['6810', 'One 6810ZZ (smoothest)'],
      ['608', 'Three skate bearings (608)'],
    ],
    litho: true,
    help: 'What the shade turns on; both leave the middle open for the cord. 6810ZZ: one thin 50 × 65 × 7 mm bearing, the smoothest and quietest. Skate bearings: three standard 608s (8 × 22 × 7 mm) lie flat as rollers and the turntable rides on their edges; cheap and easy to find, a little noisier. The foot, turntable and puck tray differ, so print them all for the same bearing.',
  },
  {
    key: 'lampTurn',
    label: 'Turned by',
    kind: 'select',
    options: [
      ['hand', 'Hand'],
      ['motor', 'Motor (about 1½ min a turn)'],
    ],
    litho: true,
    help: 'Motor: a small, slow 5 V gear motor in a box under the foot turns the shade by itself, and a rubber-tired wheel slips if you hold the shade. The lamp gets 32 mm taller. Needs another Foot, a Motor box and the Motor holder + wheel; turntable, puck tray, shade and lid stay the same.',
  },
  { key: 'motorShaft', label: 'Motor shaft Ø', kind: 'range', min: 4, max: 6, step: 0.05, unit: 'mm', length: true, litho: true, help: 'Thickness of the motor\'s shaft, measured with calipers across its round part. The wheel is made to slide onto it.' },
  { key: 'motorOffset', label: 'Shaft off center', kind: 'range', min: 6, max: 10, step: 0.1, unit: 'mm', length: true, litho: true, help: 'How far the motor\'s shaft sits from the middle of its round body. Measure from the outside of the shaft to the nearest edge of the body, add half the shaft, and take that from half the body\'s width (16 mm).' },
  { key: 'motorEar', label: 'Motor ear thickness', kind: 'range', min: 1.5, max: 5, step: 0.1, unit: 'mm', length: true, litho: true, help: 'From the top face of the motor down to the underside of its two ears with the screw holes. It sets how high the motor hangs.' },
  {
    key: 'lampClip',
    label: 'Clip fit',
    kind: 'select',
    options: [['loose', 'Loose (as before)'], ['snug', 'Snug'], ['tight', 'Tight']],
    litho: true,
    help: 'How firmly the base and lid click into the shade. Snug: the clips fill the groove, so nothing rattles. Tight: they also press outward; needs a well-tuned printer. The shade is the same for all three, so you can reprint just the base or the lid.',
  },
  { key: 'lampLid', label: 'Lid', kind: 'select', options: LID_STYLES, litho: true, help: 'Pattern of the openings that let the warm air out. Picture or text: the top is a thin lithophane that glows, with a ring of small vents round it.' },
  { key: 'puckDiameter', label: 'Puck light Ø', kind: 'range', min: 30, max: 150, step: 0.01, unit: 'mm', length: true, litho: true, help: 'Diameter of the puck light\'s body, measured with calipers. The pocket and the spring arms in the base are fitted to it. Leave as is for the light named below.' },
  { key: 'puckHeight', label: 'Puck light height', kind: 'range', min: 4, max: 30, step: 0.01, unit: 'mm', length: true, litho: true, help: 'Thickness of the puck light\'s body, measured with calipers. It sets how high the hooks sit that click over its rim. Leave as is for the light named below.' },
  { key: 'lampLip', label: 'Lip width', kind: 'range', min: 2, max: 30, step: 0.5, unit: 'mm', length: true, litho: true, help: 'How far the 2 mm thick ledge reaches in. The opening left is shown in the info box; make it a little smaller than your puck light.' },
  {
    key: 'lampHole',
    label: 'Fitter hole Ø',
    kind: 'range',
    min: 6,
    max: 60,
    step: 0.1,
    unit: 'mm',
    length: true,
    litho: true,
    help: 'Centre hole of the fitter. Harp spider washer about 7/16" (11 mm); E12/E14 shade ring about 29 mm; E26/E27 shade ring about 40 mm. Measure your socket or harp stud and add a little clearance.',
    presets: [
      [11.1, 'harp / spider washer 7/16"'],
      [29, 'E12 / E14 socket ring'],
      [40, 'E26 / E27 socket ring'],
    ],
  },
  {
    key: 'lampFitterEnd',
    label: 'Fitter at',
    kind: 'select',
    options: [
      ['top', 'Top (harp, pendant)'],
      ['bottom', 'Bottom (sits on a table socket)'],
    ],
    litho: true,
    help: 'Which end the fitter is on when in use. It is always printed on the bed, so a top fitter means the shade prints upside down (the pictures are turned to suit).',
  },
  { key: 'lithoHole', label: 'Hanging hole', kind: 'range', min: 0, max: 10, step: 0.5, unit: 'mm', length: true, litho: true, help: 'Hole near the top centre for a string or hook, with a solid ring around it. 0 = none.' },
  { key: 'lithoGrid', label: 'Mesh resolution', kind: 'range', min: 0.1, max: 1, step: 0.05, unit: 'mm', length: true, litho: true, advanced: true, help: 'Point spacing of the STL. About half the nozzle diameter (0.2 mm for a 0.4 mm nozzle). Smaller = bigger file.' },
  { key: 'reliefHeight', label: 'Relief height', kind: 'range', min: 0.5, max: 40, step: 0.1, unit: 'mm', length: true, help: 'Total Z range of the carving above the base.' },
  { key: 'baseThickness', label: 'Base thickness', kind: 'range', min: 0, max: 30, step: 0.1, unit: 'mm', length: true, help: 'Flat material under the relief. Must be > 0 for the solid export.' },
  {
    key: 'toolType',
    label: 'Finishing tool',
    kind: 'select',
    options: [
      ['ball', 'Ball end mill'],
      ['taperedBall', 'Tapered ball nose'],
      ['vbit', 'V-bit / engraver'],
      ['flat', 'Flat end mill'],
    ],
    help: 'The tool for the finishing pass. Used to show what will actually be cut (Show: As cut / Missed areas in the 3D view) and to set the grid spacing. The exported surface is the design itself; Fusion does the cutting.',
  },
  { key: 'toolDiameter', label: 'Tool Ø', kind: 'range', min: 0, max: 12.7, step: 0.0125, unit: 'mm', length: true, presets: [[0.3969, '1/64"'], [0.79375, '1/32"'], [1.5875, '1/16"'], [3.175, '1/8"'], [4.7625, '3/16"'], [6.35, '1/4"'], [9.525, '3/8"'], [12.7, '1/2"'], [0.5, '0.5 mm'], [1, '1 mm'], [2, '2 mm'], [3, '3 mm'], [6, '6 mm']], help: 'Ball end mill: ball diameter. Tapered ball: tip (ball) diameter. V-bit / engraver: flat tip diameter, 0 for a sharp point. Default 1/16".' },
  { key: 'toolAngle', label: 'Included angle', kind: 'range', min: 5, max: 150, step: 0.5, unit: '°', presets: [[6, ''], [10, ''], [15, ''], [20, ''], [30, ''], [60, ''], [90, ''], [120, '']], help: 'Full included angle of the cutter (twice the angle per side). Tapered ball nose: typically 6–20°. V-bit: 30°, 60° or 90°.' },
  {
    key: 'method',
    label: 'Compression',
    kind: 'select',
    options: [
      ['gradient', 'Gradient domain (carved look)'],
      ['baseDetail', 'Base / detail split (fast)'],
    ],
    help: 'How the photo depth is squashed into a shallow relief.',
  },
  { key: 'compression', label: 'Depth compression', kind: 'range', min: 0, max: 1, step: 0.01, help: 'How hard large-scale depth is flattened. Higher = flatter, more like a coin.' },
  { key: 'detailGain', label: 'Detail boost', kind: 'range', min: 0, max: 4, step: 0.05, help: 'Amplifies fine surface detail (eyes, folds, fur).' },
  { key: 'falloffWidth', label: 'Edge falloff', kind: 'range', min: 0, max: 20, step: 0.1, unit: 'mm', length: true, help: 'Distance over which the subject blends down to the base (no vertical cliffs).' },
  {
    key: 'bgMode',
    label: 'Background',
    kind: 'select',
    options: [
      ['flat', 'Flat base'],
      ['keep', 'Keep (compressed)'],
    ],
    help: 'Flat base: everything outside the subject mask is cut down to the base, so the subject stands alone. Keep: the background stays as a low, compressed relief behind the subject (good for landscapes and scenes).',
  },
  { key: 'bgLevel', label: 'Background level', kind: 'range', min: 0, max: 1, step: 0.01, help: 'Keep mode: background height relative to the subject.' },
  { key: 'invert', label: 'Intaglio (cut-in)', kind: 'check', help: 'Carves the picture into the surface instead of raising it (like a seal or mould). High points become the deepest cuts.' },
  {
    key: 'toneDepth',
    label: 'Tone carving',
    kind: 'range',
    min: 0,
    max: 3,
    step: 0.05,
    unit: 'mm',
    length: true,
    help: 'Cuts clearly dark areas in (and raises light ones) by this depth, e.g. pupils and highlights in drawings. Depth from a photo cannot see painted features. Keep 0 for photos: shadows and dark hair would become dents.',
  },
  { key: 'toneDarkUp', label: 'Raise dark areas', kind: 'check', help: 'Tone carving: raise dark areas instead of cutting them in.' },

  // stock & border (CNC relief)
  { key: 'stockW', label: 'Stock width (X)', kind: 'range', min: 0, max: 1250, step: 0.5, unit: 'mm', length: true, stock: true, presets: [[0, 'fit the part'], [88.9, '3.5" (1×4 board)'], [139.7, '5.5" (1×6)'], [184.15, '7.25" (1×8)'], [203.2, '8"'], [234.95, '9.25" (1×10)'], [254, '10"'], [285.75, '11.25" (1×12)'], [304.8, '12"'], [355.6, '14"'], [406.4, '16"'], [457.2, '18"'], [609.6, '24"']], help: 'Width of the board you start from, along X. 0 = just big enough for the part plus the edge margin. Drop-down: common sizes, including the real widths of 1× boards. It does not change the part: place the part on it with Part X / Y or by dragging.' },
  { key: 'stockH', label: 'Stock height (Y)', kind: 'range', min: 0, max: 1250, step: 0.5, unit: 'mm', length: true, stock: true, presets: [[0, 'fit the part'], [88.9, '3.5" (1×4 board)'], [139.7, '5.5" (1×6)'], [184.15, '7.25" (1×8)'], [203.2, '8"'], [234.95, '9.25" (1×10)'], [254, '10"'], [285.75, '11.25" (1×12)'], [304.8, '12"'], [355.6, '14"'], [406.4, '16"'], [457.2, '18"'], [609.6, '24"']], help: 'Length of the board along Y (front to back on the machine). 0 = just big enough for the part plus the edge margin.' },
  { key: 'stockThick', label: 'Stock thickness', kind: 'range', min: 0, max: 100, step: 0.1, unit: 'mm', length: true, stock: true, help: 'Thickness of the board. 0 = exactly the part height (base + relief or border). Thicker: roughing faces the extra off over the part, and the board round the part stays at full thickness (shown in the 3D view, with the stock outline).' },
  { key: 'borderInset', label: 'Edge margin', kind: 'range', min: 0, max: 100, step: 0.5, unit: 'mm', length: true, stock: true, help: 'With a stock size of 0 (fit): uncut board left all round the part, for clamps or screws and room for the cutout tool.' },
  {
    key: 'outlineShape',
    label: 'Shape',
    kind: 'select',
    options: [
      ['rect', 'Rectangle'],
      ['rounded', 'Rounded corners'],
      ['oval', 'Oval / circle'],
      ['arch', 'Arched top'],
    ],
    stock: true,
    help: 'Outline of the part (the plaque). The border runs round it, the picture fades out inside it, and the cutout follows it. Outside it the board is left uncut. For a circle, make the part square.',
  },  { key: 'partW', label: 'Part width', kind: 'range', min: 0, max: 1250, step: 0.5, unit: 'mm', length: true, stock: true, presets: [[0, 'fit the picture'], [101.6, '4"'], [127, '5"'], [152.4, '6"'], [177.8, '7"'], [203.2, '8"'], [254, '10"'], [279.4, '11"'], [304.8, '12"'], [355.6, '14"'], [406.4, '16"']], help: 'Width of the part (outer edge of the border). 0 = fits the picture plus the border and gap. Set it to make a plaque of a given size; then Fit / Fill size the picture inside it.' },
  { key: 'partH', label: 'Part height', kind: 'range', min: 0, max: 1250, step: 0.5, unit: 'mm', length: true, stock: true, presets: [[0, 'fit the picture'], [101.6, '4"'], [127, '5"'], [152.4, '6"'], [177.8, '7"'], [203.2, '8"'], [254, '10"'], [279.4, '11"'], [304.8, '12"'], [355.6, '14"'], [406.4, '16"']], help: 'Height of the part (outer edge of the border). 0 = fits the picture plus the border and gap.' },
  { key: 'outlineCorner', label: 'Corner radius', kind: 'range', min: 0, max: 150, step: 0.5, unit: 'mm', length: true, stock: true, help: 'Radius of the rounded corners. With a patterned border, at least half the border width keeps the pattern flowing round the corners.' },
  { key: 'picX', label: 'Part X', kind: 'range', min: -600, max: 600, step: 0.5, unit: 'mm', length: true, stock: true, help: 'Moves the part (picture and border together) right (+) or left (−) from the middle of the stock, e.g. to miss a knot. Or drag it in the top view above (arrow keys nudge it with the view selected; Shift for bigger steps).' },
  { key: 'picY', label: 'Part Y', kind: 'range', min: -600, max: 600, step: 0.5, unit: 'mm', length: true, stock: true, help: 'Moves the part up (+) or down (−) from the middle of the stock. Or drag it in the top view above.' },
  {
    key: 'borderStyle',
    label: 'Border',
    kind: 'select',
    options: BORDER_STYLES.map(([v, t, g]) => [v, t, g || undefined]),
    stock: true,
    help: 'Moulding profile or carved pattern round the plaque. Basic: profiles like a router bit or picture frame. Decorative: patterns that repeat along the border, fitted so they meet without a seam (on a rectangle they mirror at the corners, like mitred moulding).',
  },
  { key: 'borderWidth', label: 'Border width', kind: 'range', min: 2, max: 80, step: 0.5, unit: 'mm', length: true, stock: true, presets: [[6.35, '1/4"'], [9.525, '3/8"'], [12.7, '1/2"'], [19.05, '3/4"'], [25.4, '1"'], [38.1, '1 1/2"']], help: 'Width of the border band, measured in from the outline.' },
  { key: 'borderHeight', label: 'Border height', kind: 'range', min: 0.5, max: 30, step: 0.1, unit: 'mm', length: true, stock: true, help: 'How high the border stands above the base (with Intaglio: how deep it is cut in). It can be taller than the relief: the part gets taller to suit.' },
  { key: 'borderGap', label: 'Gap to picture', kind: 'range', min: 0, max: 50, step: 0.5, unit: 'mm', length: true, stock: true, help: 'Flat space between the inside of the border and the picture; the picture fades out before it. With the stock size at 0 (fit), the stock grows to make room.' },
  { key: 'borderPitch', label: 'Pattern size', kind: 'range', min: 0, max: 80, step: 0.5, unit: 'mm', length: true, stock: true, help: 'Length of one repeat of a decorative pattern (one strand of rope, one pearl, one block). 0 = auto, sized to the border width. It is adjusted a little so a whole number of repeats fits.' },

  // G-code (cam: true → the G-code section, in groups)
  {
    key: 'camMaterial',
    label: 'Material',
    kind: 'select',
    options: [
      ['softwood', 'Softwood (pine, cedar)'],
      ['hardwood', 'Hardwood (oak, maple, walnut)'],
      ['mdf', 'MDF / plywood'],
      ['plastic', 'Plastic (acrylic, HDPE)'],
      ['aluminum', 'Aluminum'],
    ],
    cam: true,
    group: 'job',
    help: 'Sets the recommended speeds and feeds (Use recommended).',
  },
  {
    key: 'zZero',
    label: 'Z zero',
    kind: 'select',
    options: [
      ['top', 'Top of the stock'],
      ['bottom', 'Bottom (spoilboard)'],
    ],
    cam: true,
    group: 'job',
    help: 'Top: touch off on the top of the stock (set the stock thickness to what you are using). Bottom: touch off on the spoilboard; easier to repeat exactly after a tool change.',
  },
  { key: 'safeZ', label: 'Safe height', kind: 'range', min: 1, max: 50, step: 0.5, unit: 'mm', length: true, cam: true, group: 'job', help: 'Height above the top of the stock for moves across. Raise it if clamps stick up.' },

  { key: 'roughOn', label: 'Roughing pass', kind: 'check', cam: true, group: 'rough', help: 'Clears the bulk of the material level by level with a larger tool first, leaving a little for the finishing pass. Needed unless the relief is shallow and the material soft.' },
  {
    key: 'roughType',
    label: 'Tool',
    kind: 'select',
    options: [
      ['flat', 'Flat end mill'],
      ['ball', 'Ball end mill'],
    ],
    cam: true,
    group: 'rough',
    help: 'Flat end mill: removes material fastest and leaves flat steps; the usual choice. Ball end mill: leaves a smoother, more even layer for the finishing tool on steep reliefs.',
  },
  { key: 'roughDiameter', label: 'Tool Ø', kind: 'range', min: 1, max: 25.4, step: 0.0125, unit: 'mm', length: true, cam: true, group: 'rough', presets: [[3.175, '1/8"'], [6.35, '1/4"'], [9.525, '3/8"'], [12.7, '1/2"'], [3, '3 mm'], [6, '6 mm'], [8, '8 mm']], help: 'Cutting diameter of the roughing tool. Bigger clears faster but cannot get into narrow spots (the finishing pass cleans those up). 1/4" is a good default.' },
  { key: 'roughFlutes', label: 'Flutes', kind: 'range', min: 1, max: 4, step: 1, cam: true, group: 'rough', help: 'Number of cutting edges. Used to work out chip load: feed = rpm × flutes × chip load. 2 flutes is usual for wood; 1 flute clears chips better in plastic and aluminium.' },
  { key: 'roughStepdown', label: 'Stepdown', kind: 'range', min: 0.1, max: 12, step: 0.05, unit: 'mm', length: true, cam: true, group: 'rough', help: 'Depth per roughing level (and per lap of the cutout). About half the tool Ø in wood, a quarter or less in aluminium.' },
  { key: 'roughStepover', label: 'Stepover', kind: 'range', min: 0.1, max: 20, step: 0.05, unit: 'mm', length: true, cam: true, group: 'rough', help: 'Distance between roughing lines. About 40 % of the tool Ø.' },
  { key: 'roughAllowance', label: 'Leave for finish', kind: 'range', min: 0, max: 3, step: 0.05, unit: 'mm', length: true, cam: true, group: 'rough', help: 'Material the roughing pass leaves on the surface for the finishing pass to clean up. 0.3–0.5 mm in wood.' },
  { key: 'roughRpm', label: 'Spindle', kind: 'range', min: 1000, max: 30000, step: 100, unit: 'rpm', cam: true, group: 'rough', help: 'Spindle speed for roughing (S word). Too fast for the feed makes fine dust and burns the tool; too slow overloads it. Use recommended keeps the chip load right for your machine.' },
  { key: 'roughFeed', label: 'Feed', kind: 'range', min: 50, max: 10000, step: 10, unit: 'mm', length: true, rate: true, cam: true, group: 'rough', help: 'Cutting speed sideways while roughing. With the spindle speed and flutes this sets the chip load shown in the info box.' },
  { key: 'roughPlunge', label: 'Plunge', kind: 'range', min: 20, max: 5000, step: 10, unit: 'mm', length: true, rate: true, cam: true, group: 'rough', help: 'Speed going down into the material (ramps and plunges). Usually about a third of the feed.' },

  { key: 'finStepover', label: 'Stepover', kind: 'range', min: 0.02, max: 5, step: 0.005, unit: 'mm', length: true, cam: true, group: 'finish', help: 'Distance between finishing lines. Smaller = smoother but longer. Recommended: 10 % of the ball / tip Ø; the ridge height it leaves is shown below.' },
  {
    key: 'finDir',
    label: 'Direction',
    kind: 'select',
    options: [
      ['x', 'Along X'],
      ['y', 'Along Y'],
      ['xy', 'X then Y (cross-hatch)'],
    ],
    cam: true,
    group: 'finish',
    help: 'Cross-hatch runs a second pass at 90° for a finer finish (twice the time). Along the grain of the wood usually looks best. The detail pass uses the same direction.',
  },
  { key: 'finFlutes', label: 'Flutes', kind: 'range', min: 1, max: 4, step: 1, cam: true, group: 'finish', help: 'Number of cutting edges on the finishing tool. Used to work out chip load (feed = rpm × flutes × chip load).' },
  { key: 'finRpm', label: 'Spindle', kind: 'range', min: 1000, max: 30000, step: 100, unit: 'rpm', cam: true, group: 'finish', help: 'Spindle speed for finishing. Small tools need high rpm to take a proper chip at a sensible feed.' },
  { key: 'finFeed', label: 'Feed', kind: 'range', min: 50, max: 10000, step: 10, unit: 'mm', length: true, rate: true, cam: true, group: 'finish', help: 'Cutting speed while finishing. Lower gives a cleaner surface on a machine with flex; the info box shows the chip load it gives.' },
  { key: 'finPlunge', label: 'Plunge', kind: 'range', min: 20, max: 5000, step: 10, unit: 'mm', length: true, rate: true, cam: true, group: 'finish', help: 'Speed going down into the material at the start of each finishing cut.' },

  { key: 'detailOn', label: 'Detail pass', kind: 'check', cam: true, group: 'detail', help: 'Rest machining: after the finishing pass, a smaller tool (tapered ball or V-bit) goes over only the spots the finishing tool could not get into (eyes, hair, tight creases). See them with Show: Missed areas.' },
  {
    key: 'detailType',
    label: 'Tool',
    kind: 'select',
    options: [
      ['taperedBall', 'Tapered ball nose'],
      ['ball', 'Ball end mill'],
      ['vbit', 'V-bit / engraver'],
    ],
    cam: true,
    group: 'detail',
    help: 'Tapered ball nose: strong, with a small ball tip; the best choice for fine relief detail. Ball end mill: a small straight ball (fragile under 1 mm). V-bit: a sharp point that reaches the tightest creases but leaves visible lines.',
  },
  { key: 'detailDiameter', label: 'Tip Ø', kind: 'range', min: 0, max: 6.35, step: 0.0125, unit: 'mm', length: true, cam: true, group: 'detail', presets: [[0.25, '0.25 mm'], [0.3969, '1/64"'], [0.5, '0.5 mm'], [0.79375, '1/32"'], [1, '1 mm'], [1.5875, '1/16"']], help: 'Ball / tip diameter of the detail tool (0 = sharp V-bit). Smaller than the finishing tool.' },
  { key: 'detailAngle', label: 'Included angle', kind: 'range', min: 5, max: 150, step: 0.5, unit: '°', cam: true, group: 'detail', presets: [[6, ''], [10, ''], [15, ''], [20, ''], [30, ''], [60, ''], [90, '']], help: 'Full included angle of the detail tool (tapered ball or V-bit). Smaller angle reaches deeper into narrow creases.' },
  { key: 'detailFlutes', label: 'Flutes', kind: 'range', min: 1, max: 4, step: 1, cam: true, group: 'detail', help: 'Number of cutting edges on the detail tool. Used to work out chip load.' },
  { key: 'detailStepover', label: 'Stepover', kind: 'range', min: 0.01, max: 2, step: 0.005, unit: 'mm', length: true, cam: true, group: 'detail', help: 'Distance between detail-pass lines. Recommended: 10 % of the tip Ø (never finer than what leaves a 0.004 mm ridge). Smaller = smoother but longer.' },
  { key: 'detailRpm', label: 'Spindle', kind: 'range', min: 1000, max: 30000, step: 100, unit: 'rpm', cam: true, group: 'detail', help: 'Spindle speed for the detail pass. Tiny tips need the spindle near its top speed.' },
  { key: 'detailFeed', label: 'Feed', kind: 'range', min: 50, max: 10000, step: 10, unit: 'mm', length: true, rate: true, cam: true, group: 'detail', help: 'Cutting speed for the detail pass. Small tips break easily: keep it gentle (Use recommended).' },
  { key: 'detailPlunge', label: 'Plunge', kind: 'range', min: 20, max: 5000, step: 10, unit: 'mm', length: true, rate: true, cam: true, group: 'detail', help: 'Speed going down into the material at the start of each detail cut.' },

  { key: 'cutoutOn', label: 'Cut out', kind: 'check', cam: true, group: 'cutout', help: 'Cuts the part free from the board at the end, with the roughing tool (best a flat end mill), going round the outside in one continuous spiral so it never plunges. Tabs hold the part in place.' },
  { key: 'cutoutTabs', label: 'Tabs per side', kind: 'range', min: 0, max: 6, step: 1, cam: true, group: 'cutout', help: 'Little bridges that keep the part attached. Cut them with a knife or flush-trim saw and sand. 0 = none (hold the part down another way: it comes loose at the end).' },
  { key: 'cutoutTabW', label: 'Tab length', kind: 'range', min: 2, max: 25, step: 0.5, unit: 'mm', length: true, cam: true, group: 'cutout', help: 'Length of each tab along the edge. Longer holds better but takes more cleanup.' },
  { key: 'cutoutTabH', label: 'Tab height', kind: 'range', min: 0.5, max: 10, step: 0.1, unit: 'mm', length: true, cam: true, group: 'cutout', help: 'Thickness of the tabs, measured up from the bottom of the part.' },
  { key: 'cutoutThrough', label: 'Cut below', kind: 'range', min: 0, max: 3, step: 0.05, unit: 'mm', length: true, cam: true, group: 'cutout', help: 'How far into the spoilboard to go, so the part comes out cleanly.' },
  {
    key: 'cutoutDir',
    label: 'Direction',
    kind: 'select',
    options: [
      ['climb', 'Climb (clockwise)'],
      ['conventional', 'Conventional (counter-clockwise)'],
    ],
    cam: true,
    group: 'cutout',
    help: 'Climb leaves the cleaner edge on a stiff machine. Conventional is gentler on a machine with flex or backlash.',
  },

  { key: 'maxRpm', label: 'Spindle max', kind: 'range', min: 5000, max: 60000, step: 500, unit: 'rpm', cam: true, group: 'machine', help: 'Top speed of your spindle or router.' },
  { key: 'minRpm', label: 'Spindle min', kind: 'range', min: 1000, max: 30000, step: 500, unit: 'rpm', cam: true, group: 'machine', help: 'Lowest speed it runs at (Makita / DeWalt 611 router: about 10 000 / 16 000 rpm; VFD spindles go lower). The recommendation slows the spindle instead of exceeding the max feed, down to this.' },
  { key: 'maxFeed', label: 'Max feed', kind: 'range', min: 500, max: 30000, step: 100, unit: 'mm', length: true, rate: true, cam: true, group: 'machine', help: 'The fastest your machine cuts accurately. Recommended feeds never go above it (finishing at most 4000 mm/min).' },
  { key: 'rampAngle', label: 'Ramp angle', kind: 'range', min: 0, max: 30, step: 0.5, unit: '°', cam: true, group: 'machine', help: 'Each cut starts by going back and forth along its start while going down at this angle, instead of plunging straight down (easier on end mills, which cut poorly at the centre). 0 = straight plunge. 3–5° in wood.' },
  { key: 'spindleDelay', label: 'Spindle spin-up', kind: 'range', min: 0, max: 20, step: 0.5, unit: 's', cam: true, group: 'machine', help: 'Wait after starting the spindle before moving (G4 P). Some Mach3 setups read P in milliseconds: then this does nothing harmful but does not wait either.' },
  {
    key: 'toolChange',
    label: 'Tool change',
    kind: 'select',
    options: [
      ['m6', 'T# M6 (Mach3/4, LinuxCNC, UCCNC, gSender, UGS)'],
      ['m0', 'M0 pause (plain GRBL)'],
    ],
    cam: true,
    group: 'machine',
    help: 'Only for the all-in-one file. Plain GRBL does not know M6; with M0 it pauses but cannot jog until you resume, so on plain GRBL the separate files are easier.',
  },

  // advanced
  { key: 'baseScale', label: 'Base/detail scale', kind: 'range', min: 0.005, max: 0.2, step: 0.005, advanced: true, help: 'Size of what counts as "large-scale" shape, as a fraction of the image diagonal.' },
  { key: 'baseGamma', label: 'Base gamma', kind: 'range', min: 0.3, max: 3, step: 0.05, advanced: true, help: 'Base/detail method: curve applied to the compressed base.' },
  { key: 'gradThreshold', label: 'Discontinuity threshold', kind: 'range', min: 2, max: 200, step: 1, advanced: true, help: 'Gradient method: depth jumps steeper than this are cut.' },
  { key: 'textureGain', label: 'Photo texture', kind: 'range', min: 0, max: 1, step: 0.01, advanced: true, help: 'Adds a little high-pass photo texture (fur). Keep low; it is brightness, not shape.' },
  { key: 'toneScale', label: 'Tone carving scale', kind: 'range', min: 0.02, max: 0.5, step: 0.01, advanced: true, help: 'How large an area each pixel is compared against (fraction of the image diagonal). Should be bigger than the features you want to carve.' },
  { key: 'smoothing', label: 'Pre-fit smoothing', kind: 'range', min: 0, max: 3, step: 0.05, unit: 'mm', length: true, advanced: true, help: 'Smooths the depth slightly before the surface is fitted, to remove noise. 0 = none; higher softens fine detail.' },
  { key: 'maskCleanup', label: 'Mask cleanup radius', kind: 'range', min: 0, max: 5, step: 0.05, unit: 'mm', length: true, advanced: true, help: 'Removes mask slivers thinner than about twice this (whiskers, stray hair).' },
  { key: 'maskThreshold', label: 'Mask threshold', kind: 'range', min: 0.05, max: 0.95, step: 0.01, advanced: true, help: 'How sure the mask model has to be that a pixel is part of the subject. Lower keeps more (fuzzy edges, hair); higher trims tighter.' },
  { key: 'guideEps', label: 'Edge snapping (guided ε)', kind: 'range', min: 0.0001, max: 0.05, step: 0.0001, advanced: true, help: 'Lower = depth edges follow photo edges more tightly (but more photo texture leaks in).' },
  { key: 'gridSpacing', label: 'Grid spacing (0 = auto)', kind: 'range', min: 0, max: 3, step: 0.01, unit: 'mm', length: true, advanced: true, help: 'Auto = tool Ø / 4 (at least 0.2 mm for a V-bit or tapered ball).' },
  { key: 'fitTolerance', label: 'B-spline tolerance', kind: 'range', min: 0.001, max: 0.2, step: 0.001, unit: 'mm', length: true, advanced: true, help: 'How closely the STEP B-spline surface follows the relief. Smaller = more accurate but bigger file and slower in Fusion.' },
];
