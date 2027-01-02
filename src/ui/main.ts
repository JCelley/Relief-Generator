import { DEFAULT_PARAMS, PRESETS, PresetName, ReliefParams, minLithoRadius, effectiveGridSpacing, CAM_KEYS, LAYOUT_KEYS } from '../core/params';
import { resolveLayout, outlineLoop, isPattern, type Layout } from '../core/layout';
import { shadeHeightfield } from '../core/shade';
import type { Grid } from '../core/grid';
import type { RawInputs } from '../core/relief';
import type { MaskModelKey, Device } from '../models/infer';
import type { MachGrid } from '../core/resample';
import type { ComputeRequest, ComputeResponse, ExportKind, GcodeOp, ModelRequest, ModelResponse, ReliefStats } from '../workers/protocol';
import { isKitExport } from '../workers/protocol';
import { FIELDS, Field, CAM_GROUPS, CamGroup } from './schema';
import { maskQuality } from '../core/maskQuality';
import { MASK_MODELS } from '../models/infer';
import { ReliefPreview, Finish, type KitView } from './preview3d';
import { backlitBrightness } from '../core/litho';
import { BEARINGS, PUCK_LIGHT, RUBBER_FEET, SCREW_PACK, SKATE_PACK, SPIN_SCREWS, MOTOR, MOTOR_CORD, TIRE, TIRE_PACK, USB_SPLITTER, isMotorKit, isSpinKit, kitDims, kitIssue, kitProblem, wantsKit } from '../core/lampKit';
import { photoLuminance, LampImages, cropDialog, loadLampImage, panelLuminance, type LampImage, type Panel } from './images';
import { placeDialog } from './placeDialog';
import { isDomeOver, isHangingDome, isPolygon, lampPanels, lampShape, lampSidesOf, perimeter, scaleAt } from '../core/lampShape';
import { lidPictureHalf } from '../core/lampLid';
import { recommend, stepoverFor, scallopHeight, chipRatio, toolLabel, type Material } from '../core/cam';
import type { Cutter, ToolType } from '../core/cutter';
import { loadTools, saveTools, defaultName, sameTool, type LibTool } from './tools';
import { initTooltips } from './tooltip';
import { TextPanel, reliefTextKind } from './textPanel';
import { lithoTextKind } from './lithoTextPanel';
import { rasterizeText } from './textRaster';
import { rasterKey, isCarved, type TextItem } from '../core/text';
import { lithoTextSpots, remapPics, type LithoText, type LithoTextSpace } from '../core/lithoText';
import { lampRim, topFitter } from '../core/litho';
import { bulbMinD, COLLAR_D, DOME_DROP, bulbCrown, bulbProblem, wantsBulb } from '../core/bulbGrip';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const MM_PER_IN = 25.4;
const STORE_KEY = 'relief-generator:v2'; // v2: BiRefNet became the default mask model

// ---- state ---------------------------------------------------------------------------------------
type Units = 'mm' | 'in';
interface Saved {
  params: ReliefParams;
  units: Units;
  preset: PresetName;
  maskModel: MaskModelKey;
  device: Device | 'auto';
}
function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
  } catch {
    return {};
  }
}
const saved = loadSaved();
let params: ReliefParams = { ...DEFAULT_PARAMS, ...PRESETS.portrait, ...(saved.params ?? {}) };
let units: Units = saved.units ?? 'in';
let photoName = 'relief';
/** a photo's luminance is in the compute worker (enough for a flat or curved lithophane) */
let havePhoto = false;
/** the depth / mask models have run on the current photo (needed for a CNC relief) */
let photoModels = false;
let modelsRunning = false;
const isLamp = () => params.mode === 'lithophane' && params.lithoShape === 'lamp';
/** inputs for the current mode are in the compute worker */
const haveInputsFor = () => (params.mode === 'relief' ? photoModels : isLamp() ? lampImgs.list.length > 0 : havePhoto);
function persist() {
  try {
    const s: Saved = {
      params,
      units,
      preset: ($('preset') as HTMLSelectElement).value as PresetName,
      maskModel: ($('maskModel') as HTMLSelectElement).value as MaskModelKey,
      device: ($('deviceSel') as HTMLSelectElement).value as Device | 'auto',
    };
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

// ---- workers -------------------------------------------------------------------------------------
const newModelWorker = () => new Worker(new URL('../workers/models.worker.ts', import.meta.url), { type: 'module' });
let modelWorker = newModelWorker();
let lastRequest: ModelRequest | null = null;
const computeWorker = new Worker(new URL('../workers/compute.worker.ts', import.meta.url), { type: 'module' });
const sendCompute = (m: ComputeRequest, t: Transferable[] = []) => computeWorker.postMessage(m, t);

// ---- run times: a second worker times the G-code passes, so the preview never waits for it ---------
let timesWorker: Worker | null = null;
let timesBusy = false;
let timesId = 0;
let timesState: 'none' | 'working' | 'done' = 'none';
const OP_GROUP: Record<string, CamGroup> = { roughing: 'rough', finishing: 'finish', detail: 'detail', cutout: 'cutout' };

function showTimes() {
  for (const g of ['job', 'rough', 'finish', 'detail', 'cutout'] as CamGroup[]) {
    const el = document.getElementById(`time_${g}`);
    if (!el) continue;
    let text = '';
    if (timesState === 'working') text = '· estimating…';
    else if (timesState === 'done' && lastPaths) {
      if (g === 'job') text = lastPaths.ops.length ? `· about ${fmtTime(lastPaths.total)} in all` : '';
      else {
        const o = lastPaths.ops.find((q) => OP_GROUP[q.name] === g);
        text = o ? `· about ${fmtTime(o.sec)}` : '';
      }
    }
    el.textContent = text;
  }
}

/** times the passes for the surface just computed; a newer request cancels one still running */
function requestTimes(mach: MachGrid, p: ReliefParams) {
  if (timesBusy && timesWorker) {
    timesWorker.terminate();
    timesWorker = null;
  }
  if (!timesWorker) {
    timesWorker = new Worker(new URL('../workers/compute.worker.ts', import.meta.url), { type: 'module' });
    timesWorker.onmessage = (ev: MessageEvent<ComputeResponse>) => {
      const m = ev.data;
      if (m.type === 'error') {
        timesBusy = false;
        timesState = 'none';
        showTimes();
        return;
      }
      if (m.type !== 'times' || m.id !== timesId) return;
      timesBusy = false;
      lastPaths = { ops: m.ops, total: m.total };
      timesState = 'done';
      showTimes();
      updateCamInfo();
    };
  }
  timesBusy = true;
  timesState = 'working';
  showTimes();
  timesWorker.postMessage({ type: 'times', id: ++timesId, params: p, mach } satisfies ComputeRequest, [mach.z.buffer]);
}

let analyzeId = 0;
let reliefId = 0;
let busy = false;
let dirty = false;
let lastStats: ReliefStats | null = null;

const preview = new ReliefPreview($('three'));

// ---- status --------------------------------------------------------------------------------------
function status(msg: string, err = false) {
  const el = $('status');
  el.textContent = msg;
  el.classList.toggle('err', err);
}
function exportInfo(msg: string, err = false) {
  const el = $('exportInfo');
  el.textContent = msg;
  el.classList.toggle('err', err);
}

// ---- parameter UI --------------------------------------------------------------------------------
const fmtLen = (mm: number) => (units === 'in' ? `${(mm / MM_PER_IN).toFixed(mm < 2.54 ? 4 : 3)} in` : `${mm.toFixed(mm < 1 ? 3 : 2)} mm`);

const inputs = new Map<keyof ReliefParams, { f: Field; input: HTMLInputElement | HTMLSelectElement; num?: HTMLInputElement; unit?: HTMLElement }>();

/** a value in mm (or the raw value) as shown in a number box, in the current units */
function toDisplay(f: Field, v: number): string {
  if (f.kind === 'range' && f.length) {
    const x = units === 'in' ? v / MM_PER_IN : v;
    if (units === 'in') {
      // exact 1/64" fractions (tool sizes) in full, anything else to 4 places
      const f64 = x * 64;
      return String(Math.abs(f64 - Math.round(f64)) < 1e-4 ? Math.round(f64) / 64 : Number(x.toFixed(Math.abs(x) < 0.01 ? 5 : 4)));
    }
    return String(Number(x.toFixed(3)));
  }
  return String(Number(v.toFixed(4)));
}
const fromDisplay = (f: Field, x: number) => (f.kind === 'range' && f.length && units === 'in' ? x * MM_PER_IN : x);

/** drop-down suggestions for a number box (common tool sizes, fitter holes, angles) */
function fillPresets(f: Field) {
  if (f.kind !== 'range' || !f.presets) return;
  const dl = document.getElementById(`dl_${f.key}`) as HTMLDataListElement;
  dl.replaceChildren(
    ...f.presets.map(([v, label]) => {
      const o = document.createElement('option');
      o.value = toDisplay(f, v);
      if (label) o.label = label;
      return o;
    }),
  );
}

// ---- G-code section: groups and the tool library ------------------------------------------------
const camGroups = new Map<CamGroup, HTMLElement>();
/** the container for a group of G-code fields (created in the order they first appear) */
function camHost(g: CamGroup): HTMLElement {
  let el = camGroups.get(g);
  if (!el) {
    if (g === 'machine') {
      const d = document.createElement('details');
      d.innerHTML = `<summary>${CAM_GROUPS[g]} and G-code options</summary>`;
      el = d;
    } else {
      el = document.createElement('div');
      const h = document.createElement('h3');
      h.textContent = CAM_GROUPS[g];
      // estimated run time of this pass (the whole job on the Job heading)
      const t = document.createElement('span');
      t.className = 'op-time';
      t.id = `time_${g}`;
      t.title = 'Estimated run time from the feeds, rapids, ramps and spindle spin-up. Real runs take longer on lots of short moves (acceleration): often 10–30 % more.';
      h.appendChild(t);
      el.appendChild(h);
    }
    el.className = 'cam-group';
    el.id = `camg_${g}`;
    $('cam').appendChild(el);
    camGroups.set(g, el);
  }
  return el;
}

const finishTool = (): Cutter => ({ type: params.toolType, diameter: params.toolDiameter, angle: params.toolAngle });
const roughToolNow = (): Cutter => ({ type: params.roughType, diameter: params.roughDiameter, angle: 0 });
const detailToolNow = (): Cutter => ({ type: params.detailType, diameter: params.detailDiameter, angle: params.detailAngle });

type Slot = 'rough' | 'finish' | 'detail';
/** which tools each slot takes, and how it reads / sets them in the settings */
const SLOTS: Record<Slot, { types: ToolType[]; get: () => Omit<LibTool, 'name'>; set: (t: LibTool) => void }> = {
  rough: {
    types: ['flat', 'ball'],
    get: () => ({ ...roughToolNow(), flutes: params.roughFlutes }),
    set: (t) => Object.assign(params, { roughType: t.type, roughDiameter: t.diameter, roughFlutes: t.flutes }),
  },
  finish: {
    types: ['ball', 'taperedBall', 'vbit', 'flat'],
    get: () => ({ ...finishTool(), flutes: params.finFlutes }),
    set: (t) => Object.assign(params, { toolType: t.type, toolDiameter: t.diameter, toolAngle: t.type === 'ball' || t.type === 'flat' ? params.toolAngle : t.angle, finFlutes: t.flutes }),
  },
  detail: {
    types: ['ball', 'taperedBall', 'vbit'],
    get: () => ({ ...detailToolNow(), flutes: params.detailFlutes }),
    set: (t) => Object.assign(params, { detailType: t.type, detailDiameter: t.diameter, detailAngle: t.type === 'ball' ? params.detailAngle : t.angle, detailFlutes: t.flutes }),
  },
};
let library = loadTools();

/** "My tools" row: pick a saved tool, save the current one, or remove one */
function libRow(slot: Slot): HTMLElement {
  const row = document.createElement('div');
  row.className = 'row lib';
  row.id = `lib_${slot}`;
  row.title = 'Your tool library (kept in this browser). Pick a tool to fill in its type, size and flutes. Save adds the tool currently set below.';
  const label = document.createElement('label');
  label.textContent = 'My tools';
  label.htmlFor = `libSel_${slot}`;
  const sel = document.createElement('select');
  sel.id = `libSel_${slot}`;
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'small';
  save.textContent = 'Save';
  save.title = 'Add the current tool to your library';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'small';
  del.textContent = '×';
  del.title = 'Remove the selected tool from your library';
  del.id = `libDel_${slot}`;
  const wrap = document.createElement('span');
  wrap.className = 'lib-btns';
  wrap.append(save, del);
  row.append(label, sel, wrap);
  sel.addEventListener('change', () => {
    const t = library[Number(sel.value)];
    if (!t || sel.value === '') return;
    SLOTS[slot].set(t);
    syncInputs();
    onParamsChanged();
  });
  save.addEventListener('click', () => {
    const cur = SLOTS[slot].get();
    const name = prompt('Name for this tool in your library:', defaultName(cur));
    if (!name) return;
    library = library.filter((t) => !sameTool(t, cur));
    library.push({ ...cur, name });
    library.sort((a, b) => a.type.localeCompare(b.type) || b.diameter - a.diameter);
    saveTools(library);
    syncLibs();
  });
  del.addEventListener('click', () => {
    const t = library[Number(sel.value)];
    if (!t || sel.value === '') return;
    if (!confirm(`Remove "${t.name}" from your tool library?`)) return;
    library.splice(Number(sel.value), 1);
    saveTools(library);
    syncLibs();
  });
  return row;
}

/** fills the library drop-downs and selects the entry matching each slot's current tool */
function syncLibs() {
  for (const slot of Object.keys(SLOTS) as Slot[]) {
    const sel = document.getElementById(`libSel_${slot}`) as HTMLSelectElement | null;
    if (!sel) continue;
    const cur = SLOTS[slot].get();
    const opts = [new Option('— pick a saved tool —', '')];
    let match = '';
    library.forEach((t, i) => {
      if (!SLOTS[slot].types.includes(t.type)) return;
      opts.push(new Option(t.name, String(i)));
      if (!match && sameTool(t, cur)) match = String(i);
    });
    sel.replaceChildren(...opts);
    sel.value = match;
    ($(`libDel_${slot}`) as HTMLButtonElement).disabled = !match;
  }
}

function buildFields() {
  for (const f of FIELDS) {
    const host = f.advanced ? $('advanced') : f.stock ? $('stock') : f.cam ? camHost(f.group ?? 'job') : $('basic');
    const row = document.createElement('div');
    row.className = 'row' + (f.kind === 'range' ? ' range' : '');
    if (f.help) row.title = f.help;
    const label = document.createElement('label');
    label.textContent = f.label;
    label.htmlFor = `p_${f.key}`;
    row.appendChild(label);
    let input: HTMLInputElement | HTMLSelectElement;
    let num: HTMLInputElement | undefined;
    let unit: HTMLElement | undefined;
    if (f.kind === 'select') {
      input = document.createElement('select');
      let og: HTMLOptGroupElement | null = null;
      for (const [v, t, g] of f.options) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = t;
        if (g) {
          if (og?.label !== g) {
            og = document.createElement('optgroup');
            og.label = g;
            input.appendChild(og);
          }
          og.appendChild(o);
        } else input.appendChild(o);
      }
    } else {
      input = document.createElement('input');
      if (f.kind === 'check') input.type = 'checkbox';
      else {
        input.type = 'range';
        input.min = String(f.min);
        input.max = String(f.max);
        input.step = String(f.step);
        // exact value: type it in (lengths in the current units)
        num = document.createElement('input');
        num.type = 'number';
        num.step = 'any';
        num.className = 'num';
        num.id = `n_${f.key}`;
        num.setAttribute('aria-label', `${f.label} value`);
        if (f.presets) {
          const dl = document.createElement('datalist');
          dl.id = `dl_${f.key}`;
          row.appendChild(dl);
          num.setAttribute('list', dl.id);
        }
        unit = document.createElement('em');
      }
    }
    input.id = `p_${f.key}`;
    row.appendChild(input);
    if (num && unit) {
      const wrap = document.createElement('span');
      wrap.className = 'num-wrap';
      wrap.append(num, unit);
      row.appendChild(wrap);
      const n = num;
      n.addEventListener('change', () => {
        if (f.kind !== 'range') return;
        const x = Number(n.value);
        if (n.value.trim() === '' || !Number.isFinite(x)) {
          syncOutputs();
          return;
        }
        const v = Math.min(f.max, Math.max(f.min, fromDisplay(f, x)));
        (params as unknown as Record<string, number>)[f.key] = v;
        input.value = String(v);
        syncOutputs(true);
        onParamsChanged();
      });
      n.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') n.blur();
      });
    }
    if (f.key === 'finStepover') {
      // the finishing tool is chosen in the Relief section (it also drives the cut simulation)
      const t = document.createElement('div');
      t.className = 'row';
      t.innerHTML = '<label>Tool</label><span id="camFinTool" class="cam-note"></span>';
      host.appendChild(t);
      host.appendChild(libRow('finish'));
    }
    host.appendChild(row);
    if (f.key === 'roughOn') host.appendChild(libRow('rough'));
    if (f.key === 'detailOn') host.appendChild(libRow('detail'));
    if (f.key === 'cutoutOn') {
      const t = document.createElement('div');
      t.className = 'cam-note';
      t.id = 'cutoutNote';
      host.appendChild(t);
    }
    if (f.key === 'lampDiameter') {
      const t = document.createElement('div');
      t.className = 'kit-alert';
      t.id = 'kitAlertPanel';
      t.hidden = true;
      host.appendChild(t);
    }
    if (f.key === 'puckHeight') {
      const t = document.createElement('div');
      t.className = 'light-note';
      t.id = 'puckNote';
      const a = document.createElement('a');
      a.href = PUCK_LIGHT.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = PUCK_LIGHT.name;
      t.append('Light to order: ', a, ` (Amazon item ${PUCK_LIGHT.asin}). `, Object.assign(document.createElement('span'), { id: 'puckFit' }));
      host.appendChild(t);
    }
    if (f.key === 'camMaterial') host.appendChild($('camRecRow'));
    const handler = () => {
      const p = params as unknown as Record<string, unknown>;
      if (f.kind === 'check') p[f.key] = (input as HTMLInputElement).checked;
      else if (f.kind === 'select') {
        p[f.key] = input.value;
        if (f.key === 'lampForm' || f.key === 'lampCross') lampShapePicked(f.key);
        if (f.key === 'lampFitter' && input.value === 'bulb') bulbPicked();
        if (f.key === 'lampLid') lithoTextPanel.render();
        if (f.key === 'lithoShape' && input.value === 'lamp' && !lampImgs.list.length && lastFile) lampImgs.add([lastFile]);
      }
      else p[f.key] = Number(input.value);
      // a bigger bulb may need a wider shade
      if (f.key === 'bulbDiameter' && bulbProblem(params)) bulbPicked();
      syncOutputs();
      onParamsChanged();
    };
    input.addEventListener('input', handler);
    inputs.set(f.key, { f, input, num, unit });
  }
}

/** sizes that suit a newly picked shape, where the ones set would not show it */
function lampShapePicked(key: 'lampForm' | 'lampCross') {
  const D = params.lampDiameter, top = params.lampTopDiameter;
  if (key === 'lampCross') {
    if (isPolygon(params) && params.lampFitter === 'spin') params.lampFitter = 'snap';
  } else if (params.lampForm === 'cone') {
    if (Math.abs(top - D) < 0.1 * D) params.lampTopDiameter = Math.max(60, Math.round(0.65 * D));
  } else if (params.lampForm === 'vase') {
    params.lampWaist = Math.max(40, Math.round(0.6 * D));
    if (top < 1.15 * params.lampWaist) params.lampTopDiameter = Math.round(0.9 * D);
  }
  if (params.lampFitter === 'bulb') bulbSizes();
  syncInputs();
  lithoTextPanel.render();
}

/** a shade on a ceiling bulb is wide enough inside for the bulb to get in */
function bulbSizes() {
  const P = params, form = P.lampForm, BULB_MIN_D = Math.ceil(bulbMinD(P));
  if (form === 'straight' || form === 'dome') P.lampDiameter = Math.max(P.lampDiameter, BULB_MIN_D + 20);
  else if (form === 'cone') {
    P.lampDiameter = Math.max(P.lampDiameter, BULB_MIN_D);
    P.lampTopDiameter = Math.max(P.lampTopDiameter, BULB_MIN_D);
    if (Math.abs(P.lampTopDiameter - P.lampDiameter) < 15) P.lampTopDiameter = P.lampDiameter + 35;
  } else if (form === 'vase') {
    P.lampWaist = Math.max(P.lampWaist, BULB_MIN_D);
    P.lampDiameter = Math.max(P.lampDiameter, P.lampWaist + 35);
    P.lampTopDiameter = Math.max(P.lampTopDiameter, P.lampWaist + 35);
  }
}
function bulbPicked() {
  bulbSizes();
  syncInputs();
}

function syncInputs() {
  const p = params as unknown as Record<string, unknown>;
  for (const { f, input } of inputs.values()) {
    if (f.kind === 'check') (input as HTMLInputElement).checked = Boolean(p[f.key]);
    else input.value = String(p[f.key]);
  }
  ($('width') as HTMLInputElement).value = units === 'in' ? (params.widthMm / MM_PER_IN).toFixed(3) : params.widthMm.toFixed(1);
  ($('units') as HTMLSelectElement).value = units;
  for (const { f } of inputs.values()) fillPresets(f);
  syncOutputs(true);
}

/** force: also rewrite the number box that has focus (after a typed value was applied) */
function syncOutputs(force = false) {
  const p = params as unknown as Record<string, number>;
  for (const { f, num, unit } of inputs.values()) {
    if (!num || !unit || f.kind !== 'range') continue;
    const v = p[f.key];
    if (force || document.activeElement !== num) num.value = toDisplay(f, v);
    unit.textContent = f.length ? units + ('rate' in f && f.rate ? '/min' : '') : (f.unit ?? '');
    if (f.key === 'gridSpacing') num.title = v === 0 ? `auto: ${fmtLen(effectiveGridSpacing(params))}` : '';
  }
  // show only the controls that matter for the current mode / method / bg mode
  const litho = params.mode === 'lithophane';
  const vis = (k: keyof ReliefParams, on: boolean) => {
    const e = inputs.get(k);
    if (e) (e.input.parentElement as HTMLElement).style.display = on ? '' : 'none';
  };
  for (const { f } of inputs.values()) vis(f.key, Boolean(f.litho) === litho);
  // the roughing tool also does the cutout
  const roughTool = params.roughOn || params.cutoutOn;
  for (const k of ['roughType', 'roughDiameter', 'roughFlutes', 'roughStepdown', 'roughRpm', 'roughFeed', 'roughPlunge'] as const) vis(k, roughTool);
  for (const k of ['roughStepover', 'roughAllowance'] as const) vis(k, params.roughOn);
  $('lib_rough').hidden = !roughTool;
  for (const k of ['detailType', 'detailDiameter', 'detailFlutes', 'detailStepover', 'detailRpm', 'detailFeed', 'detailPlunge'] as const) vis(k, params.detailOn);
  vis('detailAngle', params.detailOn && params.detailType !== 'ball');
  $('lib_detail').hidden = !params.detailOn;
  for (const k of ['cutoutTabs', 'cutoutTabW', 'cutoutTabH', 'cutoutThrough', 'cutoutDir'] as const) vis(k, params.cutoutOn);
  vis('cutoutTabW', params.cutoutOn && params.cutoutTabs > 0);
  vis('cutoutTabH', params.cutoutOn && params.cutoutTabs > 0);
  const shapeName = { rect: 'the stock edge', rounded: 'the rounded outline', oval: 'the oval', arch: 'the arched outline' }[params.outlineShape];
  const along = params.outlineShape === 'rect' && params.borderInset > 0 ? 'the outline (inset from the stock edge)' : shapeName;
  $('cutoutNote').textContent = params.cutoutOn ? `Goes round ${along} (Stock & border). Uses the roughing tool (${params.roughOn ? 'set above' : 'shown above'}) and its stepdown and feeds.` : '';
  syncLibs();
  $('camSection').hidden = litho;
  $('stockSection').hidden = litho;
  $('textSection').hidden = litho;
  $('lithoTextSection').hidden = !litho;
  // a new shape has other choices (pictures, repeats)
  const kindNow = isLamp() ? 'lamp' : 'flat';
  if (litho && kindNow !== lithoTextShape) {
    lithoTextShape = kindNow;
    lithoTextPanel.render();
  }
  updateTextInfo();
  updateLithoTextInfo();
  drawLithoLayout();
  $('widthLabel').textContent = litho ? 'Width' : 'Picture width';
  $('heightLabel').textContent = litho ? 'Height' : 'Picture height';
  vis('outlineCorner', params.outlineShape === 'rounded');
  vis('borderInset', !(params.stockW > 0 && params.stockH > 0));
  for (const k of ['borderWidth', 'borderHeight', 'borderGap'] as const) vis(k, params.borderStyle !== 'none');
  vis('borderPitch', isPattern(params.borderStyle));
  drawLayout();
  $('pathCtl').hidden = litho;
  updateCamInfo();
  if (!litho) {
    vis('bgLevel', params.bgMode === 'keep');
    vis('baseGamma', params.method === 'baseDetail');
    vis('gradThreshold', params.method === 'gradient');
    vis('toneDarkUp', params.toneDepth > 0);
    vis('toneScale', params.toneDepth > 0);
    vis('toolAngle', params.toolType !== 'ball' && params.toolType !== 'flat');
  } else {
    const sh = params.lithoShape, lamp = sh === 'lamp';
    vis('lithoRadius', sh === 'curved');
    vis('lithoCorner', sh === 'rounded');
    for (const k of ['lampCross', 'lampForm', 'lampDiameter', 'lampHeight', 'lampFitter'] as const) vis(k, lamp);
    const form = params.lampForm, shaped = lamp && form !== 'straight', poly = isPolygon(params);
    vis('lampSides', lamp && poly);
    vis('lampTopDiameter', lamp && (form === 'cone' || form === 'vase'));
    for (const k of ['lampWaist', 'lampWaistAt'] as const) vis(k, lamp && form === 'vase');
    for (const k of ['lampDomeTop', 'lampDomeWall', 'lampDomeMap'] as const) vis(k, lamp && form === 'dome');
    vis('lampDivider', lamp && !isDomeOver(params));
    const name = inputs.get('lampDiameter')?.input.parentElement?.querySelector('label');
    if (name) name.textContent = isHangingDome(params) ? (poly ? 'Top, across' : 'Top diameter') : shaped ? (poly ? 'Bottom, across' : 'Bottom diameter') : poly ? 'Size across' : 'Lamp diameter';
    const topName = inputs.get('lampTopDiameter')?.input.parentElement?.querySelector('label');
    if (topName) topName.textContent = poly ? 'Top, across' : 'Top diameter';
    // a shade with flat sides can't spin round the light
    const spinOpt = inputs.get('lampFitter')?.input.querySelector<HTMLOptionElement>('option[value="spin"]');
    if (spinOpt) spinOpt.disabled = spinOpt.hidden = poly;
    for (const k of ['bulbDiameter', 'bulbDrop', 'bulbFit'] as const) vis(k, lamp && params.lampFitter === 'bulb');
    vis('bulbSnap', lamp && isHangingDome(params));
    const snap = wantsKit(params);
    vis('lampBearing', isSpinKit(params));
    vis('lampTurn', isSpinKit(params) && params.lampBearing === '608');
    for (const k of ['motorShaft', 'motorOffset', 'motorEar'] as const) vis(k, isMotorKit(params));
    vis('lampClip', snap);
    vis('lampLid', snap && form !== 'dome');
    vis('puckDiameter', snap);
    vis('puckHeight', snap);
    const stock = Math.abs(params.puckDiameter - PUCK_LIGHT.diameter) < 0.005 && Math.abs(params.puckHeight - PUCK_LIGHT.height) < 0.005;
    $('puckFit').textContent = stock
      ? 'The base is fitted to it. For another puck light, type in its measured size above.'
      : `The base is fitted to your size; this light is ${fmtLen(PUCK_LIGHT.diameter)} × ${fmtLen(PUCK_LIGHT.height)}.`;
    vis('lampLip', lamp && params.lampFitter === 'lip');
    vis('lampHole', lamp && params.lampFitter === 'ring');
    vis('lampFitterEnd', lamp && params.lampFitter === 'ring' && form !== 'dome');
    vis('lithoHole', !lamp);
  }
  const lamp = isLamp();
  $('lampBox').hidden = !lamp;
  $('lidBox').hidden = !hasLithoLid();
  updateLampTip();
  for (const id of ['width', 'heightOut']) ($(id).parentElement as HTMLElement).hidden = lamp;
  $('viewCtl').hidden = litho;
  $('strobeCtl').hidden = !lamp;
  $('expBase').textContent = isSpinKit(params) ? 'Turntable STL' : 'Base STL';
  $('expBase').title = isSpinKit(params)
    ? 'The part that turns: sits on the ball bearing and clicks into the bottom of the shade.'
    : 'Lamp base: holds the puck light and clicks into the bottom of the shade. Sized to the lamp diameter and the puck light.';
  updateSpinSteps();
  $('expFit').textContent = params.lampBearing === '608' ? 'Bearing test STL' : 'Bearing test + spacer STL';
  $('puckNote').hidden = !wantsKit(params);
  $('kitCtl').hidden = !wantsKit(params) && !wantsBulb(params);
  $('presetRow').hidden = litho;
  $('lithoTips').hidden = !litho;
  updateLithoWarn();
  updateKitAlert();
  ($('mode') as HTMLSelectElement).value = params.mode;
  $('reliefCap').textContent = litho ? 'backlit' : 'relief';
  updateDims();
}

function updateDims() {
  const s = lastStats;
  const hOut = $('heightOut');
  if (!s) {
    hOut.textContent = '–';
    $('dims').textContent = 'No relief yet';
    return;
  }
  hOut.textContent = fmtLen(s.picH ?? s.heightMm);
  const both = (mm: number) => `${mm.toFixed(2)} mm / ${(mm / MM_PER_IN).toFixed(3)} in`;
  $('dims').textContent =
    `W × H  ${s.widthMm.toFixed(1)} × ${s.heightMm.toFixed(1)} mm  (${(s.widthMm / MM_PER_IN).toFixed(2)} × ${(s.heightMm / MM_PER_IN).toFixed(2)} in)\n` +
    `Z min  ${both(s.zMin)}\nZ max  ${both(s.zMax)}\n` +
    `grid   ${s.nx} × ${s.ny} @ ${s.dx.toFixed(3)} mm` +
    (s.ms ? `   (${Math.round(s.ms)} ms)` : '') +
    curvedInfo(s) +
    lampInfo(s) +
    toolInfo(s);
}

let lastPaths: { ops: { name: string; sec: number }[]; total: number } | null = null;
let lastDetailArea: number | undefined;
let recNote = '';
const fmtTime = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`;
};
const fmtRate = (mm: number) => (units === 'in' ? `${(mm / MM_PER_IN).toFixed(1)} in/min` : `${Math.round(mm)} mm/min`);
const fmtChip = (mm: number) => (units === 'in' ? `${(mm / MM_PER_IN).toFixed(4)}"` : `${mm.toFixed(3)} mm`);

/**
 * Checks the G-code settings and says what they will give: ridge height, chip loads against the
 * chart, settings the machine cannot do, run times. Problems go in the warning box.
 */
function updateCamInfo() {
  const ft = finishTool();
  const note = document.getElementById('camFinTool');
  if (note) note.textContent = `${toolLabel(ft, fmtLen)}, set under Relief`;
  const info: string[] = [], warn: string[] = [];
  if (recNote) info.push(recNote);
  const mat = params.camMaterial as Material;
  const ridge = scallopHeight(ft, params.finStepover);
  const rec = stepoverFor(ft);
  info.push(`Finish ridges ≈ ${fmtLen(ridge)} on flat areas (recommended stepover ${fmtLen(rec)}).`);
  if (ridge > 0.05) warn.push(`Finishing ridges of ${fmtLen(ridge)} will show and need sanding: bring the finishing stepover down toward ${fmtLen(rec)}.`);
  type Op = { label: string; tool: Cutter; flutes: number; rpm: number; feed: number; plunge: number; kind: 'rough' | 'finish' };
  const ops: Op[] = [];
  if (params.roughOn || params.cutoutOn)
    ops.push({ label: params.roughOn ? 'Roughing' : 'Cutout', tool: roughToolNow(), flutes: params.roughFlutes, rpm: params.roughRpm, feed: params.roughFeed, plunge: params.roughPlunge, kind: 'rough' });
  ops.push({ label: 'Finishing', tool: ft, flutes: params.finFlutes, rpm: params.finRpm, feed: params.finFeed, plunge: params.finPlunge, kind: 'finish' });
  if (params.detailOn) ops.push({ label: 'Detail', tool: detailToolNow(), flutes: params.detailFlutes, rpm: params.detailRpm, feed: params.detailFeed, plunge: params.detailPlunge, kind: 'finish' });
  const loads: string[] = [];
  for (const o of ops) {
    const c = chipRatio(mat, o.tool, o.flutes, o.rpm, o.feed, o.kind);
    loads.push(`${o.label.toLowerCase()} ${fmtChip(c.actual)} (chart ${fmtChip(c.chart)})`);
    if (c.ratio < 0.5) warn.push(`${o.label}: the chip load is under half the chart, so the tool will rub, burn the wood and dull. Raise the feed or slow the spindle (Use recommended).`);
    else if (c.ratio > 1.6) warn.push(`${o.label}: the chip load is well over the chart: risk of breaking the tool. Lower the feed or speed up the spindle.`);
    if (o.rpm > params.maxRpm + 1 || o.rpm < params.minRpm - 1) warn.push(`${o.label}: ${o.rpm} rpm is outside your spindle's range (${params.minRpm}–${params.maxRpm} rpm, under Machine).`);
    if (o.feed > params.maxFeed + 1) warn.push(`${o.label}: feed ${fmtRate(o.feed)} is above your machine's max feed (${fmtRate(params.maxFeed)}).`);
    if (o.plunge > o.feed + 1) warn.push(`${o.label}: the plunge rate is faster than the feed.`);
  }
  info.push(`Chip load per tooth: ${loads.join(', ')}.`);
  if (params.roughOn) {
    if (params.roughDiameter <= params.toolDiameter) warn.push('The roughing tool is not bigger than the finishing tool, so roughing gains nothing.');
    if (params.roughStepover > 0.9 * params.roughDiameter) warn.push(`The roughing stepover is ${Math.round((100 * params.roughStepover) / params.roughDiameter)} % of the tool Ø: it leaves ridges of material between the lines. Keep it under about 50 %.`);
    if (params.roughStepdown > params.roughDiameter) warn.push('The roughing stepdown is deeper than the tool is wide: hard on the tool and the machine.');
  } else if (params.reliefHeight > 2 * params.toolDiameter) warn.push(`No roughing: the finishing tool cuts the full ${fmtLen(params.reliefHeight)} depth in one pass. Only for soft material and shallow reliefs.`);
  const missed = lastStats?.missedFrac ?? 0;
  if (params.detailOn) {
    if (params.detailDiameter >= params.toolDiameter && params.detailType === params.toolType) warn.push('The detail tool is not smaller than the finishing tool, so it has nothing to do.');
    info.push(`Detail ridges ≈ ${fmtLen(scallopHeight(detailToolNow(), params.detailStepover))} (recommended stepover ${fmtLen(stepoverFor(detailToolNow()))}).`);
    if (lastDetailArea !== undefined && lastStats) {
      const pct = (100 * lastDetailArea) / (lastStats.widthMm * lastStats.heightMm);
      info.push(pct < 0.05 ? 'The detail tool has next to nothing to do on this relief: the finishing tool reaches nearly everything.' : `The detail pass works on ${pct.toFixed(1)} % of the part.`);
    }
  } else if (missed > 0.01)
    info.push(`Tip: the finishing tool can't reach ${(100 * missed).toFixed(1)} % of the surface (Show: Missed areas). A detail pass with a smaller tapered ball or V-bit gets into those spots.`);
  if (params.cutoutOn && params.roughType !== 'flat') warn.push('Cutting out with a ball end mill leaves a rounded edge at the bottom; a flat end mill is better.');
  if (params.stockThick > 0 && lastStats && params.stockThick < lastStats.zMax - 1e-3)
    warn.push(`The stock (${fmtLen(params.stockThick)}) is thinner than the part (${fmtLen(lastStats.zMax)}): it is taken as exactly the part height.`);
  if (params.zZero === 'top' && params.stockThick === 0) info.push('Z0 on top of the stock assumes the stock is exactly the part height. Set Stock thickness if your board is thicker.');
  if (lastPaths && timesState === 'done')
    info.push(`Estimated time: ${lastPaths.ops.map((o) => `${o.name} ${fmtTime(o.sec)}`).join(', ')}${lastPaths.ops.length > 1 ? `; ${fmtTime(lastPaths.total)} in all, plus tool changes` : ''}. Real runs take longer on lots of short moves (acceleration), often 10–30 %.`);
  else if (timesState === 'working') info.push('Working out run times…');
  info.push(`X0 Y0 = front-left corner of the stock; Z0 = ${params.zZero === 'top' ? 'top of the stock' : 'spoilboard'}. Set Z0 again after each tool change.`);
  $('camInfo').textContent = info.join('\n');
  const w = $('camWarn');
  w.textContent = warn.join('\n');
  w.hidden = warn.length === 0;
}

function lampInfo(s: ReliefStats): string {
  if (!isLamp()) return '';
  const n = lampPanels(params, lampImgs.list.length), D = params.lampDiameter, shape = lampShape(params), poly = shape.sides > 0;
  const wide = (r: number) => fmtLen(perimeter(shape.sides, r) / n);
  return `
lamp inside ${poly ? '' : 'Ø '}${fmtLen(D)}${poly ? ' across' : ''}${shape.straight ? '' : shape.hangs ? ' at the top' : ' at the bottom'}${shape.straight || shape.dome ? '' : `, ${fmtLen(2 * shape.rt)} at the top`}, ${fmtLen(params.lampHeight + (shape.dome ? s.zMax : 0))} tall
${isDomeOver(params) ? 'one picture over the dome' : `${n} ${poly ? 'sides' : n === 1 ? 'picture' : 'pictures'}, each ${wide(shape.rb)} wide${shape.straight ? '' : ` at the ${shape.hangs ? 'top' : 'bottom'}${shape.dome ? '' : `, ${wide(shape.rt)} at the top`}`}`}` +
    kitInfo() +
    (params.lampFitter === 'lip' ? `\nbottom opening Ø ${fmtLen(Math.max(0, D - 2 * params.lampLip))}` : '') +
    (params.lampFitter === 'ring'
      ? `\nfitter hole Ø ${fmtLen(params.lampHole)} at the ${topFitter(params) ? 'top' : 'bottom'}` + (topFitter(params) ? ' (prints upside down)' : '')
      : '') +
    bulbInfo();
}

function bulbInfo(): string {
  if (!wantsBulb(params)) return '';
  const c = bulbCrown(params);
  return `\ncollar Ø ${fmtLen(COLLAR_D(params))}, ${fmtLen(c.height - c.widest)} of it up inside the can\nhangs ${fmtLen(c.widest + params.lampHeight)} below the bulb's widest part, ${fmtLen(c.height + params.lampHeight)} tall in all (prints upside down)`;
}

function kitInfo(): string {
  if (!wantsKit(params) || kitProblem(params)) return '';
  const d = kitDims(params);
  const w = d.sides ? '' : 'Ø ', b = fmtLen(2 * d.bottom.r), t = d.top && fmtLen(2 * d.top.r);
  return `\n${!t ? `base ${w}${b}` : t === b ? `base and lid ${w}${b}` : `base ${w}${b}, lid ${w}${t}`}${d.sides ? ' across' : ''}, whole lamp ${fmtLen(d.total)} tall` + (d.spin ? toBuy(BEARINGS[d.bearing]) : '');
}

const toBuy = (b: (typeof BEARINGS)[keyof typeof BEARINGS]) =>
  `\nto buy: ${b.count} × ${b.name} bearing (${b.bore} × ${b.od} × ${b.width} mm), ${b.screws + (isMotorKit(params) ? 5 : 0)} × ${SPIN_SCREWS}`;

/** how a spinning base goes together, next to its export buttons: without the screws only the cord holds the foot on */
function updateSpinSteps() {
  const box = $('spinSteps'), show = isSpinKit(params), motor = isMotorKit(params), key = show ? params.lampBearing + (motor ? 'motor' : '') : '';
  box.hidden = !show;
  if (!show || box.dataset.key === key) return;
  box.dataset.key = key;
  const b = BEARINGS[params.lampBearing], skate = b.count > 1;
  const title = document.createElement('b');
  const screwCount = b.screws + (motor ? 5 : 0);
  title.textContent = `Needs ${screwCount} × ${SPIN_SCREWS}: they hold the lamp together.`;
  const order = (what: string, item: { name: string; asin: string; url: string }, note: string) => {
    const p = document.createElement('p'), a = document.createElement('a');
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = item.name;
    p.append(`${what} to order: `, a, ` (Amazon item ${item.asin})${note}`);
    return p;
  };
  const bearings = skate ? [order('Bearings', SKATE_PACK, `. One lamp takes ${b.count}; any other 608s fit too.`)] : [];
  const screws = order('Screws', SCREW_PACK, `. One lamp takes ${screwCount}; any others with a head up to 6.5 mm wide fit too, but not countersunk ones.`);
  const feet = order('Rubber feet', RUBBER_FEET, `, ${RUBBER_FEET.diameter} × ${RUBBER_FEET.height} mm. One lamp takes ${RUBBER_FEET.count}; any others this size fit too.`);
  const motors = motor ? [order('Motor', MOTOR, ', 5 V. One lamp takes 1. Measure yours and set the three motor sizes above before you print.')] : [];
  if (motor) {
    const p = document.createElement('p');
    p.textContent = `Also: 1 × M3×10 screw for the wheel, and 2 small lever wire connectors.`;
    motors.push(order('Motor cord', MOTOR_CORD, '. One lamp takes 1.'), order('Splitter', USB_SPLITTER, '. Lamp and motor then share one plug.'), order('O-ring for the wheel', TIRE_PACK, `. One lamp takes 1, ${TIRE[0]} mm inside and ${TIRE[1]} mm thick.`), p);
  }
  const list = document.createElement('ol');
  for (const step of [
    ...(motor ? [
      "Screw the motor's two ears onto the holder with 2 of the screws, shaft up.",
      "Feed the bare end of the motor's USB cable up through the hole in the box. Join its two wires to the motor's with the lever connectors, and plug it in to check that the motor turns (swap the two wires to turn the other way). Unplug it again.",
      'Slide the holder onto the tall post in the box, with its thin spring bent over the short post so it pushes the motor outward.',
      'Set the foot on the box with the shaft coming up through its slot and drive 3 screws down into the box. Their heads must not stick out of the foot.',
      'Stretch the O-ring into the groove of the wheel, push the wheel onto the shaft and hold it with the M3×10 screw.',
    ] : []),
    motor ? 'Drop a bearing onto each post of the foot. Press the wheel inward with a finger while you lower the turntable over it.' : skate ? 'Drop a bearing onto each post of the foot and set the turntable on top.' : "Put the bearing on the foot's hub, the turntable over it, and the spacer on the hub.",
    `Feed the cord's plug down through the tray${skate ? '' : ', spacer'}${motor ? ', foot and box' : ' and foot'}, with the cord channels of tray and ${motor ? 'box' : 'foot'} on the same side.`,
    `Drive the ${b.screws} screws down through the tray floor into the foot until snug. They cut their own thread.`,
    `Lay the cord in its groove, click the puck light in over the screws, and press ${motor ? 'both cords into the channels under the box' : 'the cord into the channel under the foot'}.`,
    `Wipe the ${RUBBER_FEET.count} round pockets under the ${motor ? 'box' : 'foot'} clean and press a rubber foot into each.`,
    'Click on the shade and lid.',
    ...(motor ? ['Put the splitter at the wall end: lamp and motor plug into it, and its one plug goes into the charger.'] : []),
  ]) {
    const li = document.createElement('li');
    li.textContent = step;
    list.append(li);
  }
  box.replaceChildren(title, ...bearings, ...motors, screws, feet, list);
}

function toolInfo(s: ReliefStats): string {
  if (params.mode !== 'relief' || s.missedFrac === undefined) return '';
  const name = toolLabel(finishTool(), fmtLen);
  const after = params.detailOn ? ` (after the detail pass, ${fmtLen(params.detailDiameter)} ${params.detailType === 'vbit' ? 'V-bit' : params.detailType === 'ball' ? 'ball' : 'tapered'})` : '';
  return `
tool   ${name}: can't reach ${(100 * s.missedFrac).toFixed(1)} % (up to ${fmtLen(s.maxLeft ?? 0)} left)${after}`;
}

/** red warning over the 3D view and in the panel when the base and lid can't be made, with a button that fixes it */
function updateKitAlert() {
  const issue = wantsKit(params) ? kitIssue(params, fmtLen) : null;
  for (const k of ['lampDiameter', 'lampTopDiameter', 'lithoMax', 'puckDiameter'] as const) inputs.get(k)?.input.parentElement?.classList.toggle('bad', issue?.key === k);
  for (const id of ['kitAlert', 'kitAlertPanel']) {
    const box = $(id);
    box.hidden = !issue;
    if (!issue) {
      box.replaceChildren();
      continue;
    }
    // unchanged: leave it, so its button keeps the focus and screen readers don't repeat it
    const key = issue.title + issue.text;
    if (box.dataset.key === key && box.childElementCount) continue;
    box.dataset.key = key;
    const title = document.createElement('strong');
    title.textContent = `⚠ ${issue.title}`;
    const text = document.createElement('span');
    text.textContent = issue.text;
    const fix = document.createElement('button');
    fix.type = 'button';
    fix.textContent = `Set ${{ lampDiameter: 'lamp diameter', lampTopDiameter: 'top diameter', lithoMax: 'max thickness', puckDiameter: 'puck light Ø' }[issue.key]} to ${fmtLen(issue.value)}`;
    fix.addEventListener('click', () => {
      params[issue.key] = issue.value;
      syncInputs();
      onParamsChanged();
    });
    box.replaceChildren(title, text, fix);
  }
}

/** what to know before printing a shaped shade: steep leans, a dome's flat top, pictures without a side */
function updateLampTip() {
  const box = $('lampTip'), tips: string[] = [];
  if (isLamp()) {
    const s = lampShape(params), n = lampImgs.list.length, half = params.lampDiameter / 2;
    if (s.dome && s.lean > 55) {
      // an arch this tall meets its tip at 55° from upright
      const h = Math.ceil((1.92 * half) / (1 - params.lampDomeWall / 100));
      tips.push(`The top ${fmtLen(2 * s.capR)} of the dome is too flat to print in the air: turn on tree supports inside it.` + (h <= 250 ? ` Or pick Dome top: Pointed with a height of ${fmtLen(h)} or more, which needs none.` : ''));
    } else if (!s.dome && s.lean > 45)
      tips.push(`The wall leans ${Math.round(s.lean)}° from upright, which may print rough or need supports. Make the shade taller or its sizes closer together to get under 45°.`);
    const bulb = bulbProblem(params);
    if (bulb) tips.push(`Ceiling bulb: ${bulb}.`);
    else if (isHangingDome(params))
      tips.push(`Ceiling bulb: print it in PETG (PLA can snap), standing on the collar as the file loads, with a brim. With the light off and the bulb cool, push the dome straight up until ${params.bulbSnap === 'flex' ? 'its two bumps click' : 'the fingers click'} over the bulb, then pull gently to check that it holds. To take it off, unscrew it together with the bulb, or pull it straight down if it slips. LED bulbs only, and check that the bulb's package allows an enclosed light: a dome holds more heat than an open shade.${params.bulbDrop < DOME_DROP ? ` A dome's collar is always at least ${fmtLen(DOME_DROP)} long below the bulb's widest part.` : ''}`);
    else if (wantsBulb(params)) tips.push('Ceiling bulb: print it in PETG, standing on the collar as the file loads, no supports. Use it with an LED bulb only, and check that the bulb\'s package allows a covered or enclosed light. Let the bulb cool before you take it out.');
    if (s.sides && n > s.sides) tips.push(`${n} pictures for ${s.sides} sides: the last ${n - s.sides} ${n - s.sides > 1 ? 'are' : 'is'} not used.`);
    if (isDomeOver(params) && n > 1) tips.push('Only the first picture is used: it covers the whole dome.');
  }
  box.textContent = tips.join('\n');
  box.style.whiteSpace = 'pre-line';
  box.hidden = !tips.length;
}

/** warns about thicknesses outside what prints and lights well (white PLA, 0.4 mm nozzle) */
function updateLithoWarn() {
  const box = $('lithoWarn');
  const msgs: string[] = [];
  if (params.mode === 'lithophane') {
    if (params.lithoMin < 0.6) msgs.push(`Min thickness ${fmtLen(params.lithoMin)} is below ${fmtLen(0.6)}: the brightest areas may break or print with pinholes.`);
    if (params.lithoMax > 4) msgs.push(`Max thickness ${fmtLen(params.lithoMax)} is above ${fmtLen(4)}: the darkest areas will look solid black and lose detail.`);
    if (params.lithoMax - params.lithoMin < 1.5)
      msgs.push(`Only ${fmtLen(Math.max(0, params.lithoMax - params.lithoMin))} between min and max thickness: the picture will look flat. About ${fmtLen(2)} or more works best.`);
  }
  box.textContent = msgs.join('\n');
  box.style.whiteSpace = 'pre-line';
  box.hidden = msgs.length === 0;
}

function curveRadius(widthMm: number): number {
  if (params.mode !== 'lithophane' || params.lithoShape !== 'curved') return 0;
  return Math.max(params.lithoRadius, minLithoRadius(widthMm));
}

/** footprint of a curved lithophane standing up: chord across the ends and depth of the arc */
function curvedInfo(s: ReliefStats): string {
  const R = curveRadius(s.widthMm);
  if (!R) return '';
  const th = s.widthMm / R;
  const ro = R + s.zMax;
  const half = Math.min(th / 2, Math.PI / 2);
  const chord = 2 * ro * Math.sin(half);
  const depth = ro - R * Math.cos(th / 2);
  const deg = (th * 180) / Math.PI;
  const clamped = R > params.lithoRadius ? ' (radius raised: the ends would touch)' : '';
  return `
curved R ${fmtLen(R)}, ${deg.toFixed(0)}° arc${clamped}
footprint ${fmtLen(chord)} × ${fmtLen(depth)}, ${fmtLen(s.heightMm)} tall`;
}

let debounce = 0;
/** shows the Reset button when a slider no longer matches the selected preset */
/** lithophane sliders the Reset button restores (the Shape choice is kept) */
const LITHO_SLIDERS = ['lithoMax', 'lithoMin', 'lithoGamma', 'lithoBrightness', 'lithoContrast', 'lithoRadius', 'lithoCorner', 'lithoBorder', 'lampDivider', 'lithoGrid', 'puckDiameter', 'puckHeight'] as const;

/** values Reset goes back to: the selected preset (relief) or the lithophane defaults */
function resetTarget(): Partial<ReliefParams> {
  if (params.mode === 'lithophane') return Object.fromEntries(LITHO_SLIDERS.map((k) => [k, DEFAULT_PARAMS[k]]));
  return PRESETS[($('preset') as HTMLSelectElement).value as PresetName];
}

/** shows the Reset button when a slider no longer matches the preset (or the lithophane defaults) */
function updatePresetModified() {
  const target = resetTarget() as Record<string, unknown>;
  const cur = params as unknown as Record<string, unknown>;
  const modified = Object.keys(target).some((k) => {
    const a = cur[k], b = target[k];
    return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 1e-6 : a !== b;
  });
  $('presetModText').textContent = params.mode === 'lithophane' ? 'Sliders changed from the defaults' : 'Sliders changed from the preset';
  $('presetModRow').hidden = !modified;
}

function applyPreset() {
  // presets change the "look" only; size, machining and tool settings are kept
  params = { ...params, ...resetTarget() };
  syncInputs();
  onParamsChanged();
}

function onParamsChanged() {
  updatePresetModified();
  persist();
  if (params.mode === 'relief' && havePhoto && !photoModels && !modelsRunning && lastFile) analyze(lastFile);
  setExportsEnabled(Boolean(lastStats) && haveInputsFor());
  if (!haveInputsFor()) return;
  clearTimeout(debounce);
  debounce = window.setTimeout(requestRelief, 120);
}

/** the settings of the relief being computed (the run times go with them) */
let sentParams: ReliefParams = { ...params };

// ---- text: the browser draws the letters, the worker carves them ---------------------------------
const textsSent = new Set<string>();
/** size of each drawn text (mm), for the top view */
const textSizes = new Map<string, { wMm: number; hMm: number }>();
let textsDrawing = false;
/** true when every text item's letters are in the worker; otherwise draws them and asks again */
function textsReady(): boolean {
  const items = params.mode === 'relief' ? params.texts : params.lithoTexts;
  const missing = items.filter((t) => !textsSent.has(rasterKey(t)));
  if (!missing.length) return true;
  if (textsDrawing) return false;
  textsDrawing = true;
  const uniq = [...new Map(missing.map((t) => [rasterKey(t), t])).values()];
  Promise.all(uniq.map(rasterizeText))
    .then((rs) => {
      const keep = [...new Set([...params.texts.map(rasterKey), ...params.lithoTexts.map(rasterKey), ...rs.map((r) => r.key)])];
      sendCompute({ type: 'texts', keep, add: rs.map(({ key, w, h, pxPerMm, mask }) => ({ key, w, h, pxPerMm, mask })) }, rs.map((r) => r.mask.buffer));
      for (const r of rs) {
        textsSent.add(r.key);
        textSizes.set(r.key, { wMm: r.wMm, hMm: r.hMm });
      }
      for (const k of [...textsSent]) if (!keep.includes(k)) textsSent.delete(k);
    })
    .catch((e) => status(`Could not draw the text: ${e instanceof Error ? e.message : e}`, true))
    .finally(() => {
      textsDrawing = false;
      requestRelief();
    });
  return false;
}

function requestRelief() {
  if (busy) {
    dirty = true;
    return;
  }
  if (!haveInputsFor()) return;
  if (!textsReady()) return;
  busy = true;
  dirty = false;
  showMaskWarning();
  if (isLamp()) {
    sendLampInputs();
    sendLid();
  }
  sentParams = { ...params };
  sendCompute({ type: 'params', id: ++reliefId, params: sentParams, view: viewMode(), toolpaths: showPaths() });
}

const showPaths = () => params.mode === 'relief' && ($('showPaths') as HTMLInputElement).checked;
const viewMode = () => ($('view') as HTMLSelectElement).value as 'design' | 'cut' | 'reach';

// ---- lamp shade pictures ------------------------------------------------------------------------
let lampSent = '';
const lampImgs = new LampImages($('lampList'), () => {
  $('lampCount').textContent = lampImgs.list.length ? `(${lampImgs.list.length})` : '';
  updateDims();
  lithoTextPanel.render();
  onParamsChanged();
}, (to) => {
  // flat sides stay where they are: a text moves along when pictures swap, and keeps its side when one is taken out
  const n = lampImgs.list.length, sides = lampSidesOf(params);
  if (sides) {
    const gone = Array.from({ length: n + 1 }, (_, k) => to(k)).includes(null);
    if (!gone) params.lithoTexts = remapPics(params.lithoTexts, (k) => (k < n && Number(to(k)) < sides ? to(k) : k));
  } else params.lithoTexts = remapPics(params.lithoTexts, to);
}, (k) => adjustPictures(k));

/** the panel a picture lies on, laid flat */
function lampPanel(): Panel {
  const s = lampShape(params);
  if (isDomeOver(params)) return { w: 2 * s.S, h: 2 * s.S, scale: () => 1, round: true };
  return { w: perimeter(s.sides, s.R) / lampPanels(params, lampImgs.list.length), h: s.S, scale: (v) => (s.straight ? 1 : scaleAt(s, v * s.S)) };
}
const setFill = (f: ReliefParams['lampFill']) => {
  params.lampFill = f;
};
function adjustPictures(k: number) {
  const n = lampImgs.list.length;
  placeDialog({
    images: lampImgs.list, start: k, panel: lampPanel(), fill: params.lampFill, setFill,
    title: (i) => (n > 1 ? `Picture ${i + 1} of ${n}` : 'Picture'),
    done: (changed) => changed && lampImgs.changed(),
  });
}

// ---- picture on the lid -------------------------------------------------------------------------
const hasLithoLid = () => wantsKit(params) && params.lampForm !== 'dome' && params.lampLid === 'litho';
let lidImg: LampImage | null = null;
let lidVersion = 0;
let lidSent = '';
function lidChanged() {
  lidVersion++;
  const box = $('lidThumb');
  box.replaceChildren();
  if (lidImg) {
    const im = Object.assign(document.createElement('img'), { src: lidImg.thumb, alt: lidImg.name, title: 'Click to move or scale it' });
    im.addEventListener('click', adjustLid);
    const d = document.createElement('div');
    d.className = 'lamp-item';
    d.appendChild(im);
    box.appendChild(d);
  }
  for (const id of ['lidAdjust', 'lidClear']) $(id).hidden = !lidImg;
  onParamsChanged();
}
function adjustLid() {
  if (!lidImg) return;
  const w = 2 * lidPictureHalf(params);
  placeDialog({ images: [lidImg], start: 0, title: () => 'Picture on the lid', panel: { w, h: w, scale: () => 1, round: true, sides: lampSidesOf(params) }, fill: params.lampFill, setFill, done: (changed) => changed && lidChanged() });
}
async function setLidPicture(f: File) {
  try {
    const im = await loadLampImage(f);
    lidImg?.bmp.close();
    lidImg = im;
    lidChanged();
  } catch {
    status(`Could not read ${f.name}.`, true);
  }
}
function sendLid() {
  const w = 2 * lidPictureHalf(params), key = lidImg ? `${lidVersion}|${w}|${params.lampFill}` : '';
  if (key === lidSent || !hasLithoLid()) return;
  lidSent = key;
  const q = Math.min(1200, Math.round(w * 5));
  sendCompute({ type: 'lid', lum: lidImg ? panelLuminance(lidImg, q, q, w, w, params.lampFill) : null });
}
/** the settings the pictures' panels depend on */
const LAMP_KEYS = ['lampCross', 'lampSides', 'lampForm', 'lampDiameter', 'lampTopDiameter', 'lampWaist', 'lampWaistAt', 'lampDomeTop', 'lampDomeWall', 'lampDomeMap', 'lampHeight', 'lampFill'] as const;
/** composes the strip of lamp pictures and sends it, when the pictures or the lamp size changed */
function sendLampInputs() {
  const n = lampPanels(params, lampImgs.list.length);
  const key = JSON.stringify([lampImgs.version, n, ...LAMP_KEYS.map((k) => params[k])]);
  if (key === lampSent || !lampImgs.list.length) return;
  lampSent = key;
  const lum = lampImgs.compose(lampShape(params), n, isDomeOver(params), params.lampFill);
  sendCompute(
    { type: 'inputs', slot: 'lamp', models: false, panels: n, raw: { luminance: lum, depth: { w: 0, h: 0, data: new Float32Array(0) }, mask: null } },
    [lum.data.buffer],
  );
}

// ---- views ---------------------------------------------------------------------------------------
function drawGray(canvas: HTMLCanvasElement, w: number, h: number, gray: (i: number) => number) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = gray(i);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
function drawGrid(canvas: HTMLCanvasElement, g: Grid) {
  drawGray(canvas, g.w, g.h, (i) => 255 * g.data[i]);
}

/** crop: the part of the photo that was analysed (a plain border may have been trimmed off) */
async function drawPhoto(file: Blob, crop?: RawInputs['crop']) {
  const bmp = await createImageBitmap(file);
  const c = $<HTMLCanvasElement>('cvPhoto');
  // the worker decodes the same file, so scale its crop box in case the sizes differ
  const k = crop ? bmp.width / crop.srcW : 1;
  const sx = crop ? crop.x * k : 0, sy = crop ? crop.y * k : 0;
  const sw = crop ? crop.w * k : bmp.width, sh = crop ? crop.h * k : bmp.height;
  const s = Math.min(1, 600 / Math.max(sw, sh));
  c.width = Math.round(sw * s);
  c.height = Math.round(sh * s);
  c.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  bmp.close();
}

function drawRelief(z: Float32Array, nx: number, ny: number, stats: ReliefStats) {
  // image orientation (row 0 = top) for the 2D thumbnail
  const img: Grid = { w: nx, h: ny, data: new Float32Array(nx * ny) };
  for (let j = 0; j < ny; j++) img.data.set(z.subarray(j * nx, (j + 1) * nx), (ny - 1 - j) * nx);
  const az = Number(($('lightAz') as HTMLInputElement).value);
  const el = Number(($('lightEl') as HTMLInputElement).value);
  const gray =
    params.mode === 'lithophane'
      ? Uint8ClampedArray.from(img.data, (t) => 255 * backlitBrightness(t, stats.zMin, stats.zMax))
      : shadeHeightfield(img, { pixelMm: stats.dx, azimuth: az, elevation: el });
  drawGray($<HTMLCanvasElement>('cvRelief'), nx, ny, (i) => gray[i]);
}

// ---- photo loading -------------------------------------------------------------------------------
const KIT_BUTTONS = ['expBase', 'expLid', 'expFoot', 'expTray', 'expFit', 'expBox', 'expDrive'];
function setExportsEnabled(on: boolean) {
  // STEP and height maps are for CAM; a lithophane goes to the slicer as STL / 3MF
  const litho = params.mode === 'lithophane';
  const flat = litho && params.lithoShape !== 'curved' && params.lithoShape !== 'lamp';
  const show: Record<string, boolean> = {
    expSurface: !litho,
    expSolid: !litho,
    expStl: true,
    exp3mf: litho,
    expPng: !litho,
    expStand: flat,
    expWedge: litho,
    expBase: wantsKit(params),
    expLid: wantsKit(params) && params.lampForm !== 'dome',
    expFoot: isSpinKit(params),
    expTray: isSpinKit(params),
    expFit: isSpinKit(params),
    expBox: isMotorKit(params),
    expDrive: isMotorKit(params),
    expRough: !litho && params.roughOn,
    expFinish: !litho,
    expDetail: !litho && params.detailOn,
    expCutout: !litho && params.cutoutOn,
    expAll: !litho && (params.roughOn || params.detailOn || params.cutoutOn),
    expSetup: !litho,
  };
  for (const [id, vis] of Object.entries(show)) {
    const b = $(id) as HTMLButtonElement;
    b.hidden = !vis;
    // the base and lid depend on the sizes only, not on the pictures
    b.disabled = KIT_BUTTONS.includes(id) ? exporting || kitProblem(params) !== null : !on;
  }
}

// ---- mask sanity check --------------------------------------------------------------------------
let lastFile: File | null = null;
let usedMaskModel: MaskModelKey = 'none';
let lastMask: Grid | null = null;
let lastQuality: { thr: number; q: ReturnType<typeof maskQuality> } | null = null;

function showMaskWarning(mask: Grid | null = lastMask) {
  const box = $('maskWarn');
  box.hidden = true;
  lastMask = mask;
  if (!mask || usedMaskModel === 'none' || params.mode === 'lithophane') return;
  // keeping the whole background at full height (Landscape) does not depend on the mask
  if (params.bgMode === 'keep' && params.bgLevel >= 0.9) return;
  if (!lastQuality || lastQuality.thr !== params.maskThreshold) lastQuality = { thr: params.maskThreshold, q: maskQuality(mask, params.maskThreshold) };
  const q = lastQuality.q;
  if (!q.suspect) return;
  const alt: MaskModelKey = usedMaskModel === 'birefnet' ? 'ormbg' : 'birefnet';
  $('maskWarnText').textContent = `The subject mask looks wrong: ${q.reason}. The relief will probably come out in fragments. For a scene with no single subject, use the Landscape preset.`;
  const btn = $<HTMLButtonElement>('maskWarnRetry');
  btn.textContent = `Retry with ${MASK_MODELS[alt as Exclude<MaskModelKey, 'none'>].label.split(' (')[0]}`;
  btn.onclick = () => {
    ($('maskModel') as HTMLSelectElement).value = alt;
    persist();
    if (lastFile) loadPhoto(lastFile);
  };
  box.hidden = false;
}

async function loadPhoto(file: File) {
  lastFile = file;
  lastMask = null;
  $('maskWarn').hidden = true;
  $('cropRow').hidden = false;
  photoName = file.name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'relief';
  havePhoto = false;
  photoModels = false;
  lastStats = null;
  setExportsEnabled(false);
  exportInfo('');
  await drawPhoto(file);
  for (const id of ['cvMask', 'cvDepth', 'cvRelief']) {
    const c = $<HTMLCanvasElement>(id);
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
  }
  if (params.mode === 'lithophane') {
    // a lithophane only needs the photo's brightness: no models to download or run
    const raw = await photoLuminance(file);
    if (file !== lastFile) return;
    if (raw.crop) drawPhoto(file, raw.crop);
    sendCompute({ type: 'inputs', slot: 'photo', models: false, raw }, [raw.luminance.data.buffer]);
    havePhoto = true;
    status('Photo loaded.' + (raw.crop ? ' Plain border around the picture trimmed off.' : ''));
    if (isLamp() && !lampImgs.list.length) await lampImgs.add([file]);
    busy = false;
    requestRelief();
    return;
  }
  analyze(file);
}

/** runs the depth and mask models on the photo (CNC relief) */
function analyze(file: File) {
  modelsRunning = true;
  status('Starting models…');
  const req: ModelRequest = {
    type: 'analyze',
    id: ++analyzeId,
    image: file,
    device: ($('deviceSel') as HTMLSelectElement).value as Device | 'auto',
    maskModel: ($('maskModel') as HTMLSelectElement).value as MaskModelKey,
    workingMaxSide: 1024,
    ortBase: new URL('ort/', document.baseURI).href,
  };
  lastRequest = req;
  modelWorker.postMessage(req);
}

const downloads = new Map<string, { loaded: number; total: number }>();
function onModelMessage(ev: MessageEvent<ModelResponse>) {
  const m = ev.data;
  if (m.id !== analyzeId) return;
  if (m.type === 'progress') {
    if (m.stage === 'download' && m.file) {
      downloads.set(m.file, { loaded: m.loaded ?? 0, total: m.total ?? 0 });
      let l = 0;
      let t = 0;
      for (const d of downloads.values()) {
        l += d.loaded;
        t += d.total;
      }
      status(`Downloading models (first run only, cached afterwards)…\n${(l / 1e6).toFixed(0)} / ${(t / 1e6).toFixed(0)} MB`);
    } else if (m.stage === 'depth') status('Estimating depth…');
    else if (m.stage === 'mask') status('Finding the subject…');
    else status(m.stage);
    return;
  }
  if (m.type === 'error') {
    const retry = (patch: Partial<ModelRequest>, msg: string) => {
      // a failed WebGPU session can leave the runtime unusable, so retry in a fresh worker
      console.warn(msg, m.message);
      status(msg);
      modelWorker.terminate();
      modelWorker = newModelWorker();
      modelWorker.onmessage = onModelMessage;
      lastRequest = { ...lastRequest!, ...patch, id: ++analyzeId };
      modelWorker.postMessage(lastRequest);
    };
    if (lastRequest && lastRequest.maskModel === 'birefnet') {
      retry({ maskModel: 'ormbg' }, 'BiRefNet could not run on this device – retrying with ormbg…');
      return;
    }
    if (m.device === 'webgpu' && lastRequest) {
      retry({ device: 'wasm' }, 'WebGPU failed on this GPU – retrying on CPU (slower)…');
      return;
    }
    modelsRunning = false;
    status(`Model error: ${m.message}`, true);
    return;
  }
  modelsRunning = false;
  usedMaskModel = m.maskModel;
  $('device').textContent = m.device === 'webgpu' ? 'WebGPU' : 'WASM (CPU)';
  status(
    `Analysed in ${(m.ms / 1000).toFixed(1)} s on ${m.device === 'webgpu' ? 'WebGPU' : 'CPU (WASM)'}.` +
      (m.raw.crop ? ' Plain border around the picture trimmed off.' : ''),
  );
  if (m.raw.crop && lastFile) drawPhoto(lastFile, m.raw.crop);
  const t: Transferable[] = [m.raw.luminance.data.buffer, m.raw.depth.data.buffer];
  if (m.raw.mask) t.push(m.raw.mask.data.buffer);
  sendCompute({ type: 'inputs', slot: 'photo', models: true, raw: m.raw }, t);
  havePhoto = true;
  photoModels = true;
  busy = false;
  requestRelief();
}
modelWorker.onmessage = onModelMessage;

// ---- compute results -----------------------------------------------------------------------------
let exportId = 0;
let exportKind = '';
/** a file is being made (the buttons wait for it) */
let exporting = false;
computeWorker.onmessage = (ev: MessageEvent<ComputeResponse>) => {
  const m = ev.data;
  if (m.type === 'prepared') {
    drawGrid($<HTMLCanvasElement>('cvMask'), m.mask);
    drawGrid($<HTMLCanvasElement>('cvDepth'), m.depth);
    lastQuality = null;
    showMaskWarning(m.mask);
    return;
  }
  if (m.type === 'relief') {
    busy = false;
    lastStats = m.stats;
    let shown = m.z;
    if (m.mesh) {
      lithoSpace = { W: m.stats.widthMm, H: m.stats.heightMm, ...(m.mesh.axis ? lampSpace(sentParams, m.stats.heightMm) : { lamp: false, panels: 0, divider: 0 }) };
      lidSpace = m.lid ? { W: m.lid.size, H: m.lid.size, lamp: false, panels: 0, divider: 0 } : null;
      if (m.lid) {
        const { z, nx, ny, range } = m.lid;
        drawGray(lidCanvas, nx, ny, (i) => 255 * backlitBrightness(z[(ny - 1 - Math.floor(i / nx)) * nx + (i % nx)], range[0], range[1]));
      }
      preview.setLithoMesh(m.mesh.pos, m.mesh.idx, m.mesh.h, m.mesh.topTris, m.mesh.upright, m.mesh.axis, m.mesh.parts);
      applySpin();
      faceLithoText();
    }
    else {
      const view = viewMode();
      if (m.left && view === 'cut') {
        shown = new Float32Array(m.z.length);
        for (let k = 0; k < shown.length; k++) shown[k] = m.z[k] + m.left[k];
      }
      preview.setHeightfield(shown, m.nx, m.ny, m.stats.widthMm, m.stats.heightMm);
      preview.setReach(m.left && view === 'reach' ? m.left : null);
      lastDetailArea = m.stats.detailArea;
      if (m.paths) {
        // the toolpaths came with their times
        if (timesBusy && timesWorker) {
          timesWorker.terminate();
          timesWorker = null;
          timesBusy = false;
        }
        lastPaths = { ops: m.paths.ops.map((o) => ({ name: o.name, sec: o.sec })), total: m.paths.total };
        timesState = 'done';
        showTimes();
      } else if (!dirty) {
        // time the passes for this surface in the background
        const p = sentParams, s = m.stats;
        const layout = s.picW && s.picH ? resolveLayout(p, s.picW, s.picH) : undefined;
        requestTimes({ nx: m.nx, ny: m.ny, dx: s.dx, dy: s.heightMm / (m.ny - 1), widthMm: s.widthMm, heightMm: s.heightMm, z: new Float32Array(m.z), zMin: s.zMin, zMax: s.zMax, layout }, p);
      }
    }
    // the stock box and origin always show for a relief; the paths when ticked
    const stockTop = Math.max(m.stats.zMax, params.stockThick);
    preview.setToolpaths(m.paths?.ops ?? null, params.mode === 'relief' ? { stockTop, zeroZ: params.zZero === 'top' ? stockTop : 0 } : undefined);
    updateCamInfo();
    drawRelief(shown, m.nx, m.ny, m.stats);
    drawLayout();
    updateLithoTextInfo();
    drawLithoLayout();
    updateDims();
    setExportsEnabled(true);
    if (dirty) requestRelief();
    return;
  }
  if (m.type === 'progress') {
    exportInfo(`Fitting B-spline… ${m.message}`);
    return;
  }
  if (m.type === 'error') {
    if (m.id === exportId) {
      exportInfo(`Export failed: ${m.message}`, true);
      exporting = false;
      setExportsEnabled(Boolean(lastStats) && haveInputsFor());
    } else {
      busy = false;
      status(`Error: ${m.message}`, true);
    }
    return;
  }
  if (m.type === 'exported' && m.id === exportId) {
    exporting = false;
    if (m.kind === 'setup') {
      const html = new TextDecoder().decode(m.bytes);
      if (setupWin && !setupWin.closed) {
        setupWin.document.open();
        setupWin.document.write(html);
        setupWin.document.close();
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
        a.download = `${photoName}_setup.html`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
      setupWin = null;
      exportInfo('Setup sheet opened in a new tab (print it from there).');
      setExportsEnabled(true);
      return;
    }
    const FILES: Record<Exclude<ExportKind, 'setup'>, [string, string, string]> = {
      surface: ['_surface', 'step', 'application/step'],
      solid: ['_solid', 'step', 'application/step'],
      stl: ['', 'stl', 'model/stl'],
      '3mf': ['', '3mf', 'model/3mf'],
      png: ['_heightmap', 'png', 'image/png'],
      gcode: [`_${exportOp}`, 'nc', 'text/plain'],
      stand: ['_stand', 'stl', 'model/stl'],
      wedge: ['litho_test_strip', 'stl', 'model/stl'],
      lampBase: [isSpinKit(params) ? 'lamp_turntable' : 'lamp_base', 'stl', 'model/stl'],
      lampLid: ['lamp_lid', 'stl', 'model/stl'],
      lampFoot: [isMotorKit(params) ? 'lamp_foot_for_motor' : 'lamp_foot', 'stl', 'model/stl'],
      lampBox: ['lamp_motor_box', 'stl', 'model/stl'],
      lampDrive: ['lamp_motor_holder_and_wheel', 'stl', 'model/stl'],
      lampTray: ['lamp_puck_tray', 'stl', 'model/stl'],
      lampFit: [params.lampBearing === '608' ? 'lamp_bearing_test' : 'lamp_bearing_test_and_spacer', 'stl', 'model/stl'],
    };
    const [suffix, ext, mime] = FILES[m.kind];
    const blob = new Blob([m.bytes as BlobPart], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = m.kind === 'wedge' || isKitExport(m.kind) ? `${suffix}.${ext}` : `${isLamp() && m.kind !== 'stand' ? 'lamp_shade' : photoName}${suffix}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    exportInfo(`${exportKind}: ${(m.bytes.length / 1e6).toFixed(1)} MB — ${m.info}`);
    setExportsEnabled(Boolean(lastStats) && haveInputsFor());
  }
};

// ---- stock & border layout ---------------------------------------------------------------------
/** the layout as the panel shows it now (null before the first relief: the picture's shape is unknown) */
function currentLayout(): Layout | null {
  const s = lastStats;
  if (params.mode !== 'relief' || !s?.picW || !s.picH) return null;
  return resolveLayout(params, params.widthMm, (params.widthMm * s.picH) / s.picW);
}
let layoutK = 1;
let snapped = { x: false, y: false };

/** top view of the stock: the last shaded relief, the outline, the border and the picture frame */
function drawLayout() {
  const cv = $<HTMLCanvasElement>('layoutCv');
  const L = currentLayout();
  const info = $('stockInfo');
  if (!L) {
    cv.hidden = true;
    info.textContent = params.mode === 'relief' ? 'Load a photo to lay it out on the stock.' : '';
    return;
  }
  cv.hidden = false;
  const avail = Math.max(160, (cv.parentElement as HTMLElement).clientWidth || 300);
  const k = Math.min(avail / L.W, 240 / L.H);
  layoutK = k;
  const w = Math.max(1, Math.round(L.W * k)), h = Math.max(1, Math.round(L.H * k));
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#3a342c';
  ctx.fillRect(0, 0, w, h);
  // the shaded relief covers the stock as last computed
  const s = lastStats!;
  const rc = $<HTMLCanvasElement>('cvRelief');
  if (rc.width > 1 && Math.abs(s.widthMm - L.W) < 0.05 && Math.abs(s.heightMm - L.H) < 0.05) ctx.drawImage(rc, 0, 0, w, h);
  const X = (x: number) => x * k, Y = (y: number) => h - y * k;
  const path = (pts: [number, number][]) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.closePath();
  };
  const tol = 0.5 / k;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#e0b070';
  path(outlineLoop(L.outline, 0, tol));
  ctx.stroke();
  if (L.bw > 0) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(224,176,112,0.6)';
    path(outlineLoop(L.outline, -L.bw, tol));
    ctx.stroke();
  }
  // centre lines the picture snaps to
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 3]);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  if (snapped.x) ctx.moveTo(w / 2 + 0.5, 0), ctx.lineTo(w / 2 + 0.5, h);
  if (snapped.y) ctx.moveTo(0, h / 2 + 0.5), ctx.lineTo(w, h / 2 + 0.5);
  ctx.stroke();
  // the picture
  ctx.setLineDash([5, 4]);
  ctx.strokeStyle = '#7fc8ff';
  ctx.lineWidth = 1.5;
  const p = L.pic;
  ctx.strokeRect(X(p.x0) + 0.5, Y(p.y0 + p.h) + 0.5, p.w * k - 1, p.h * k - 1);
  ctx.setLineDash([]);
  // text items: their boxes, the picked one bold
  for (const t of params.texts) {
    const pts = textBox(t, L);
    if (!pts) continue;
    const on = t.id === textPanel.selected;
    ctx.setLineDash(on ? [] : [4, 3]);
    ctx.strokeStyle = on ? '#8ef08e' : 'rgba(142,240,142,0.8)';
    ctx.lineWidth = on ? 2 : 1.2;
    path(pts);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const fmtOff = (v: number) => (Math.abs(v) < 1e-6 ? '0' : (v > 0 ? '+' : '−') + fmtLen(Math.abs(v)));
  const o = L.outline;
  const lines = [
    `Stock ${fmtLen(L.W)} × ${fmtLen(L.H)}` + (params.stockThick > 0 ? ` × ${fmtLen(params.stockThick)}` : '') + (params.stockW || params.stockH ? '' : ' (fits the part)'),
    `Part ${fmtLen(2 * o.a)} × ${fmtLen(2 * o.b)}` + (params.partW || params.partH ? '' : ' (fits the picture)') + `, ${params.picX || params.picY ? `moved ${fmtOff(params.picX)} X, ${fmtOff(params.picY)} Y` : 'in the middle'}; picture ${fmtLen(p.w)} × ${fmtLen(p.h)}.`,
  ];
  if (o.cx - o.a < -0.01 || o.cy - o.b < -0.01 || o.cx + o.a > L.W + 0.01 || o.cy + o.b > L.H + 0.01)
    lines.push('The part runs off the stock: make the stock bigger, the part smaller, or move it.');
  // a board thicker than the part: the part sits that much lower, as a pocket in the board
  const partTop = params.baseThickness + Math.max(params.reliefHeight, L.bh);
  const extra = params.stockThick - partTop;
  if (extra > 0.1)
    lines.push(
      `The board is ${fmtLen(extra)} thicker than the part, so the part is ${params.cutoutOn ? 'faced down that much and cut out' : 'sunk that deep into the board'}. ` +
        `To carve only the relief from the top of the board, set Base thickness to ${fmtLen(params.baseThickness + extra)}.`,
    );
  if (L.border !== 'none' && isPattern(L.border)) lines.push(`Pattern repeat about ${fmtLen(L.pitch)} (fitted so the ends meet).`);
  // what falls outside the space inside the border
  const a = L.outline.a - L.window, b = L.outline.b - L.window, cx = L.outline.cx, cy = L.outline.cy;
  const over = p.x0 < cx - a - 0.01 || p.x0 + p.w > cx + a + 0.01 || p.y0 < cy - b - 0.01 || p.y0 + p.h > cy + b + 0.01;
  if (over || L.outline.kind === 'oval' || L.outline.kind === 'arch')
    lines.push(L.border !== 'none' || L.window > 0 ? 'What reaches past the border fades out before it.' : 'What reaches past the outline fades out at it.');
  if (L.border !== 'none' && params.outlineShape === 'rounded' && isPattern(L.border) && L.outline.c < L.bw / 2)
    lines.push('Tip: a corner radius of at least half the border width lets the pattern flow round the corners.');
  info.textContent = lines.join('\n');
  const auto = !(params.stockW > 0 || params.stockH > 0 || params.partW > 0 || params.partH > 0);
  ($('picFit') as HTMLButtonElement).disabled = auto;
  ($('picFill') as HTMLButtonElement).disabled = auto;
}

/** corners of a text item's box on the stock (mm), or null before its letters are drawn */
function textBox(t: TextItem, L: Layout): [number, number][] | null {
  const s = textSizes.get(rasterKey(t));
  if (!s) return null;
  const cx = L.W / 2 + t.x, cy = L.H / 2 + t.y, th = (t.rotation * Math.PI) / 180, c = Math.cos(th), si = Math.sin(th);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const x = (u * s.wMm) / 2, y = (v * s.hMm) / 2;
    return [cx + c * x - si * y, cy + si * x + c * y] as [number, number];
  });
}

/** the text item under a point on the stock (mm): the picked one first, then the top one */
function textAt(x: number, y: number, L: Layout): TextItem | null {
  const order = [...params.texts].reverse().sort((a, b) => Number(b.id === textPanel.selected) - Number(a.id === textPanel.selected));
  for (const t of order) {
    const s = textSizes.get(rasterKey(t));
    if (!s) continue;
    const th = (t.rotation * Math.PI) / 180, dx = x - (L.W / 2 + t.x), dy = y - (L.H / 2 + t.y);
    const lx = Math.cos(th) * dx + Math.sin(th) * dy, ly = -Math.sin(th) * dx + Math.cos(th) * dy;
    if (Math.abs(lx) <= s.wMm / 2 && Math.abs(ly) <= s.hMm / 2) return t;
  }
  return null;
}

/** tips for the text items: what they need to cut well */
function updateTextInfo() {
  const box = document.getElementById('textInfo');
  if (!box) return;
  const tips: string[] = [];
  const ts = params.texts;
  if (!ts.length) tips.push('Add text for a name, date or saying. Drag it into place in the top view under Stock & border.');
  if (ts.some((t) => t.style === 'vcarve') && !(params.detailOn && params.detailType === 'vbit'))
    tips.push('V-carved letters come out sharp only with a V-bit: turn on the Detail pass (G-code) with a 60° V-bit.');
  const minSize = Math.min(...ts.map((t) => t.size));
  if (ts.length && minSize < 6 * params.toolDiameter)
    tips.push(`Letters ${fmtLen(minSize)} high are small for the ${fmtLen(params.toolDiameter)} finishing tool: check Show → Missed areas, and use a detail pass with a smaller tapered ball or V-bit.`);
  if (ts.some((t) => !isCarved(t.style)))
    tips.push('Raised letters stand on the base: put them on the flat area round the picture, in the gap or on a cleared panel. On uncut board, use a carved style.');
  box.textContent = tips.join('\n');
}

function setParam<K extends keyof ReliefParams>(key: K, v: ReliefParams[K]) {
  params[key] = v;
  const e = inputs.get(key);
  if (e) e.input.value = String(v);
}

/**
 * Picture size that fits inside (or fills) the space inside the border: of the part size that was
 * set, or else of the biggest part the stock that was set takes (less the edge margin).
 */
function fitPicture(fill: boolean) {
  const L = currentLayout();
  if (!L) return;
  const aspect = L.pic.w / L.pic.h;
  const box = (part: number, stock: number) => (part > 0 ? part : stock > 0 ? stock - 2 * params.borderInset : Infinity);
  const wMax = box(params.partW, params.stockW) - 2 * L.window;
  const hMax = box(params.partH, params.stockH) - 2 * L.window;
  const byH = hMax * aspect;
  const w = Number.isFinite(wMax) && Number.isFinite(byH) ? (fill ? Math.max(wMax, byH) : Math.min(wMax, byH)) : Math.min(wMax, byH);
  if (!(w > 1) || !Number.isFinite(w)) return;
  params.widthMm = Math.round(w * 10) / 10;
  setParam('picX', 0);
  setParam('picY', 0);
  syncInputs();
  onParamsChanged();
}

{
  const cv = $<HTMLCanvasElement>('layoutCv');
  let drag: { x: number; y: number; px: number; py: number; text?: number } | null = null;
  const moveText = (id: number, nx: number, ny: number) => {
    const snap = 6 / layoutK;
    snapped = { x: Math.abs(nx) < snap, y: Math.abs(ny) < snap };
    textPanel.move(id, snapped.x ? 0 : Math.round(nx * 10) / 10, snapped.y ? 0 : Math.round(ny * 10) / 10);
    drawLayout();
    onParamsChanged();
  };
  const move = (nx: number, ny: number) => {
    // snap to the centre lines within a few pixels
    const snap = 6 / layoutK;
    snapped = { x: Math.abs(nx) < snap, y: Math.abs(ny) < snap };
    setParam('picX', snapped.x ? 0 : Math.round(nx * 10) / 10);
    setParam('picY', snapped.y ? 0 : Math.round(ny * 10) / 10);
    syncOutputs(true);
    onParamsChanged();
  };
  cv.addEventListener('pointerdown', (e) => {
    const L = currentLayout();
    const r = cv.getBoundingClientRect();
    const hit = L ? textAt((e.clientX - r.left) / layoutK, L.H - (e.clientY - r.top) / layoutK, L) : null;
    textPanel.select(hit ? hit.id : null);
    drawLayout();
    drag = hit ? { x: e.clientX, y: e.clientY, px: hit.x, py: hit.y, text: hit.id } : { x: e.clientX, y: e.clientY, px: params.picX, py: params.picY };
    cv.setPointerCapture(e.pointerId);
    cv.classList.add('dragging');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const nx = drag.px + (e.clientX - drag.x) / layoutK, ny = drag.py - (e.clientY - drag.y) / layoutK;
    if (drag.text !== undefined) moveText(drag.text, nx, ny);
    else move(nx, ny);
  });
  const end = () => {
    drag = null;
    snapped = { x: false, y: false };
    cv.classList.remove('dragging');
    drawLayout();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('keydown', (e) => {
    const step = (units === 'in' ? MM_PER_IN / 16 : 1) * (e.shiftKey ? 10 : 1);
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const sel = params.texts.find((t) => t.id === textPanel.selected);
    if (sel) {
      textPanel.move(sel.id, Math.round((sel.x + d[0]) * 100) / 100, Math.round((sel.y + d[1]) * 100) / 100);
      drawLayout();
      onParamsChanged();
      return;
    }
    setParam('picX', Math.round((params.picX + d[0]) * 100) / 100);
    setParam('picY', Math.round((params.picY + d[1]) * 100) / 100);
    syncOutputs(true);
    onParamsChanged();
  });
  $('picCentre').addEventListener('click', () => {
    setParam('picX', 0);
    setParam('picY', 0);
    syncOutputs(true);
    onParamsChanged();
  });
  $('picFit').addEventListener('click', () => fitPicture(false));
  $('picFill').addEventListener('click', () => fitPicture(true));
  window.addEventListener('resize', () => drawLayout());
}

const textPanel = new TextPanel<TextItem>($('textList'), $('textEdit'), {
  kind: reliefTextKind(() => Math.max(0.5, Math.min(3, params.reliefHeight / 2))),
  items: () => params.texts,
  setItems: (t) => {
    params.texts = t;
  },
  units: () => units,
  changed: () => {
    updateTextInfo();
    drawLayout();
    onParamsChanged();
  },
});
$('textAdd').addEventListener('click', () => textPanel.add());
textPanel.render();

// ---- text on a lithophane: an unrolled, backlit view to place it in ------------------------------
/** the lithophane last computed, which the view shows (null before the first one) */
let lithoSpace: LithoTextSpace | null = null;
/** the lamp's lid, when it is a lithophane */
let lidSpace: LithoTextSpace | null = null;
const lidCanvas = document.createElement('canvas');
const lampSpace = (p: ReliefParams, H: number) => {
  const s = lampShape(p);
  return { lamp: true, panels: lampPanels(p, lampImgs.list.length), divider: isDomeOver(p) ? 0 : p.lampDivider, scale: s.straight ? undefined : (y: number) => scaleAt(s, (y / H) * s.S) };
};
const onLid = (t: LithoText | undefined) => isLamp() && t?.place === 'lid';
const pickedText = () => params.lithoTexts.find((q) => q.id === lithoTextPanel.selected);
/** what a text is placed in, and what the view shows: the lid while a text on it is picked */
const spaceOf = (t: LithoText | undefined) => (onLid(t) ? lidSpace : lithoSpace);
const narrow = (s: LithoTextSpace, t: LithoText) => s.scale?.(s.H / 2 + t.y) ?? 1;
let lithoTextShape = '';
let lithoK = 1;
let lithoSnap = { x: false, y: false };

/** letters' size without the margin they are drawn with, turned like the text (mm) */
function lithoTextSize(t: LithoText): { w: number; h: number } | null {
  const s = textSizes.get(rasterKey(t));
  if (!s) return null;
  const w = Math.max(1, s.wMm - 2.4), h = Math.max(1, s.hMm - 2.4);
  const c = Math.abs(Math.cos((t.rotation * Math.PI) / 180)), si = Math.abs(Math.sin((t.rotation * Math.PI) / 180));
  return { w: c * w + si * h, h: si * w + c * h };
}

/** width of the lid's picture this far from its middle */
const lidWidthAt = (W: number, y: number) => {
  const n = lampSidesOf(params), r = (W / 2) * (n ? Math.cos(Math.PI / n) : 1);
  return 2 * Math.sqrt(Math.max(0, r * r - y * y));
};

/** width a text can fill: one copy's share of the shade, or a picture less its divider or frame */
function lithoTextRoom(t: LithoText, s: LithoTextSpace): number {
  const edge = t.back === 'none' ? 0 : t.edge;
  if (onLid(t)) return lidWidthAt(s.W, t.y) - 4 - 2 * edge;
  if (!s.lamp) return s.W - 2 * Math.max(params.lithoBorder, 1) - 2 * edge;
  const W = s.W * narrow(s, t);
  if (t.place === 'pics') return W / Math.max(1, s.panels) - s.divider - 2 * edge;
  return W / Math.max(1, Math.round(t.repeat)) - 2 * edge;
}

function fitLithoText(t: LithoText): { size: number; spacing: number } | null {
  const s = spaceOf(t), b = lithoTextSize(t);
  if (!s || !b) return null;
  // round the shade, a space is left between the end and the next start
  const wrap = s.lamp && t.place === 'wrap';
  const byWidth = wrap ? lithoTextRoom(t, s) / (b.w + 0.7 * t.size) : (0.94 * lithoTextRoom(t, s)) / b.w;
  const byHeight = (0.9 * (s.H - 2 * Math.max(lampRim(params), 1))) / b.h;
  const k = Math.min(byWidth, byHeight);
  return { size: Math.max(1, Math.floor(t.size * k * 10) / 10), spacing: Math.round(t.spacing * k * 100) / 100 };
}

/** the last result lit from behind, with the pictures' numbers and a box round each text */
function drawLithoLayout() {
  const cv = $<HTMLCanvasElement>('lithoTextCv'), lid = onLid(pickedText()), s = lid ? lidSpace : lithoSpace;
  const on = params.mode === 'lithophane' && s !== null && (lid || s.lamp === isLamp()) && haveInputsFor();
  cv.hidden = !on;
  if (!on || !s) return;
  const avail = Math.max(160, (cv.parentElement as HTMLElement).clientWidth || 300);
  const k = (lithoK = Math.min(avail / s.W, 260 / s.H));
  const w = Math.round(s.W * k), h = Math.round(s.H * k), dpr = window.devicePixelRatio || 1;
  cv.width = w * dpr;
  cv.height = h * dpr;
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  const c = cv.getContext('2d')!;
  c.scale(dpr, dpr);
  c.imageSmoothingQuality = 'high';
  c.drawImage(lid ? lidCanvas : $<HTMLCanvasElement>('cvRelief'), 0, 0, w, h);
  if (s.lamp) {
    c.font = '600 10px system-ui, sans-serif';
    c.textBaseline = 'top';
    for (let i = 0; i < s.panels; i++) {
      c.fillStyle = 'rgba(0,0,0,0.65)';
      c.fillRect((i * w) / s.panels + 1, 1, i < 9 ? 11 : 17, 12);
      c.fillStyle = '#fff';
      c.fillText(String(i + 1), (i * w) / s.panels + 3.5, 2.5);
    }
  }
  for (const t of params.lithoTexts) {
    const b = lithoTextSize(t);
    if (!b || onLid(t) !== lid) continue;
    const picked = t.id === lithoTextPanel.selected;
    c.strokeStyle = picked ? '#e0b070' : 'rgba(110,170,255,0.8)';
    c.lineWidth = picked ? 1.5 : 1;
    c.setLineDash(picked ? [] : [4, 3]);
    for (const p of lithoTextSpots(t, s)) {
      const bw = Math.min(b.w / narrow(s, t), p.x1 - p.x0) + 2, bh = b.h + 2;
      // a text over the seam shows at both ends
      for (const dx of s.lamp && t.place === 'wrap' ? [-s.W, 0, s.W] : [0]) c.strokeRect((p.cx + dx - bw / 2) * k, h - (p.cy + bh / 2) * k, bw * k, bh * k);
    }
  }
  c.setLineDash([]);
  if (lithoSnap.x || lithoSnap.y) {
    c.strokeStyle = 'rgba(224,176,112,0.7)';
    c.lineWidth = 1;
    c.beginPath();
    const t = params.lithoTexts.find((q) => q.id === lithoTextPanel.selected);
    if (lithoSnap.x && t) for (const p of lithoTextSpots(t, s)) { c.moveTo(p.cx * k, 0); c.lineTo(p.cx * k, h); }
    if (lithoSnap.y) { c.moveTo(0, h / 2); c.lineTo(w, h / 2); }
    c.stroke();
  }
}

/** the text under a point (mm from the bottom left): the picked one first, then the top one */
function lithoTextAt(x: number, y: number): LithoText | null {
  const lid = onLid(pickedText()), s = lid ? lidSpace : lithoSpace;
  if (!s) return null;
  const order = [...params.lithoTexts].reverse().sort((a, b) => Number(b.id === lithoTextPanel.selected) - Number(a.id === lithoTextPanel.selected));
  const slack = 5 / lithoK; // small letters are still easy to grab
  for (const t of order) {
    const b = lithoTextSize(t);
    if (!b || onLid(t) !== lid) continue;
    for (const p of lithoTextSpots(t, s)) {
      let dx = Math.abs(x - p.cx);
      if (s.lamp && t.place === 'wrap') dx = Math.min(dx, s.W - dx);
      if (dx <= b.w / 2 / narrow(s, t) + slack && Math.abs(y - p.cy) <= b.h / 2 + slack) return t;
    }
  }
  return null;
}

/** turns the lamp in the 3D view so the picked text faces you */
function faceLithoText() {
  const t = params.lithoTexts.find((q) => q.id === lithoTextPanel.selected);
  if (!isLamp()) return;
  if (!t || onLid(t)) {
    // the first picture; the lid's is upright from there too
    preview.face(isDomeOver(params) ? 0 : 0.5 / lampPanels(params, lampImgs.list.length));
    return;
  }
  const s = lithoSpace?.lamp ? lithoSpace : { W: Math.PI * params.lampDiameter, H: params.lampHeight, ...lampSpace(params, params.lampHeight) };
  const spot = lithoTextSpots(t, s)[0];
  if (spot) preview.face(spot.cx / s.W);
}

function updateLithoTextInfo() {
  const tips: string[] = [], ts = params.lithoTexts;
  if (!ts.length) tips.push(isLamp() ? 'Add a name, date or saying: around the whole shade, or on the pictures you pick.' : 'Add a name, date or saying to the picture.');
  for (const t of ts) {
    const b = lithoTextSize(t), name = `“${t.text.trim().slice(0, 24)}”`;
    if (!t.text.trim()) continue;
    if (isLamp() && t.place === 'pics' && !t.pics.some((k) => k < lampPanels(params, lampImgs.list.length))) tips.push(`${name}: pick at least one picture for it.`);
    if (t.size < 6) tips.push(`${name}: letters ${fmtLen(t.size)} high may print unclear. 6 mm (1/4") or more is safer.`);
    const s = spaceOf(t), lid = onLid(t);
    if (lid && !hasLithoLid()) tips.push(`${name} is not printed: it goes on a lid, so set Lid to Picture or text.`);
    if (!s || (!lid && s.lamp !== isLamp()) || !b) continue;
    const room = lithoTextRoom(t, s);
    if (b.w > room + 0.5) tips.push(`${name} is ${fmtLen(b.w)} long but has ${fmtLen(room)}, so its ends are cut off. Click Fit.`);
    if (!lid && Math.abs(t.y) + b.h / 2 > s.H / 2 - Math.max(lampRim(params) * Number(s.lamp), 1)) tips.push(`${name} runs over the ${t.y > 0 ? 'top' : 'bottom'} edge${s.lamp && lampRim(params) ? ', which stays solid for the lamp hardware' : ''}. Move it ${t.y > 0 ? 'down' : 'up'} or make it smaller.`);
  }
  $('lithoTextInfo').textContent = tips.join('\n');
}

const lithoTextPanel: TextPanel<LithoText> = new TextPanel<LithoText>($('lithoTextList'), $('lithoTextEdit'), {
  kind: lithoTextKind({
    isLamp,
    hasLid: hasLithoLid,
    // one a side on a shade with flat sides
    pictures: () => (lampImgs.list.length ? Array.from({ length: lampPanels(params, lampImgs.list.length) }, (_, k) => lampImgs.list[k % lampImgs.list.length]) : []),
    start: () => {
      // near the bottom, clear of the frame
      const H = isLamp() ? params.lampHeight : lithoSpace && !lithoSpace.lamp ? lithoSpace.H : 80;
      const size = Math.round(Math.min(14, Math.max(6, H * 0.1)));
      return { size, y: -Math.round(H / 2 - Math.max(params.lithoBorder, isLamp() ? lampRim(params) : 0) - 1.4 * size) };
    },
    fit: fitLithoText,
  }),
  items: () => params.lithoTexts,
  setItems: (t) => {
    params.lithoTexts = t;
  },
  units: () => units,
  changed: () => {
    updateLithoTextInfo();
    drawLithoLayout();
    faceLithoText();
    onParamsChanged();
  },
  picked: () => {
    drawLithoLayout();
    faceLithoText();
  },
});
$('lithoTextAdd').addEventListener('click', () => lithoTextPanel.add());
lithoTextPanel.render();
{
  const cv = $<HTMLCanvasElement>('lithoTextCv');
  let drag: { x: number; y: number; t: LithoText } | null = null;
  const place = (t: LithoText, x: number, y: number) => {
    // round the shade there is no end: keep the number small
    const W = lithoSpace ? lithoSpace.W * narrow(lithoSpace, t) : 0;
    if (lithoSpace?.lamp && t.place === 'wrap' && W) x = ((((x + W / 2) % W) + W) % W) - W / 2;
    lithoTextPanel.move(t.id, Math.round(x * 100) / 100, Math.round(y * 100) / 100);
    updateLithoTextInfo();
    drawLithoLayout();
    faceLithoText();
    onParamsChanged();
  };
  cv.addEventListener('pointerdown', (e) => {
    const r = cv.getBoundingClientRect();
    const t = lithoTextAt((e.clientX - r.left) / lithoK, (r.bottom - e.clientY) / lithoK);
    lithoTextPanel.select(t?.id ?? null);
    drawLithoLayout();
    if (!t) return;
    drag = { x: e.clientX, y: e.clientY, t };
    cv.setPointerCapture(e.pointerId);
    cv.classList.add('dragging');
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || (e.clientX === drag.x && e.clientY === drag.y)) return;
    const sp = spaceOf(drag.t);
    const x = drag.t.x + ((e.clientX - drag.x) / lithoK) * (sp ? narrow(sp, drag.t) : 1), y = drag.t.y - (e.clientY - drag.y) / lithoK, snap = 5 / lithoK;
    lithoSnap = { x: Math.abs(x) < snap, y: Math.abs(y) < snap };
    place(drag.t, lithoSnap.x ? 0 : Math.round(x * 10) / 10, lithoSnap.y ? 0 : Math.round(y * 10) / 10);
  });
  const end = () => {
    drag = null;
    lithoSnap = { x: false, y: false };
    cv.classList.remove('dragging');
    drawLithoLayout();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('keydown', (e) => {
    const step = (units === 'in' ? MM_PER_IN / 16 : 1) * (e.shiftKey ? 10 : 1);
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    const t = params.lithoTexts.find((q) => q.id === lithoTextPanel.selected);
    if (!d || !t) return;
    e.preventDefault();
    place(t, t.x + d[0], t.y + d[1]);
  });
  window.addEventListener('resize', drawLithoLayout);
}

let exportOp: GcodeOp = 'finishing';
let setupWin: Window | null = null;
function doExport(kind: ExportKind, label: string, op?: GcodeOp) {
  if (!haveInputsFor() && !isKitExport(kind)) return;
  exportKind = label;
  exporting = true;
  if (op) exportOp = op;
  setExportsEnabled(false);
  exportInfo(kind === 'surface' || kind === 'solid' ? 'Fitting B-spline surface…' : `Building ${label}…`);
  sendCompute({ type: 'export', id: ++exportId, params: { ...params }, kind, name: photoName, units, op });
}

// ---- wiring --------------------------------------------------------------------------------------
buildFields();
initTooltips();
if (saved.preset) ($('preset') as HTMLSelectElement).value = saved.preset;
if (saved.maskModel) ($('maskModel') as HTMLSelectElement).value = saved.maskModel;
if (saved.device) ($('deviceSel') as HTMLSelectElement).value = saved.device;
syncInputs();
if (params.mode === 'lithophane') {
  ($('finish') as HTMLSelectElement).value = 'backlit';
  preview.setFinish('backlit');
}

setExportsEnabled(false);

$('preset').addEventListener('change', applyPreset);
$('presetReset').addEventListener('click', applyPreset);
$('mode').addEventListener('change', () => {
  params.mode = ($('mode') as HTMLSelectElement).value as ReliefParams['mode'];
  const fin = $('finish') as HTMLSelectElement;
  // show a lithophane with light behind it; a relief with raking light
  if (params.mode === 'lithophane') fin.value = 'backlit';
  else if (fin.value === 'backlit') fin.value = 'clay';
  preview.setFinish(fin.value as Finish);
  syncOutputs();
  // a photo loaded for a relief still needs its brightness sent for a lithophane, and vice versa
  if (params.mode === 'lithophane' && lastFile && !havePhoto && !modelsRunning) loadPhoto(lastFile);
  onParamsChanged();
});
$('resetAll').addEventListener('click', () => {
  // back to factory settings + the selected preset; keep the part size and stock the user chose
  // (and the G-code / machine settings: they belong to the shop, not the picture)
  const { mode, widthMm, reliefHeight, baseThickness } = params;
  const cam = Object.fromEntries([...CAM_KEYS, ...LAYOUT_KEYS].map((k) => [k, params[k]]));
  params = { ...DEFAULT_PARAMS, ...cam, mode, widthMm, reliefHeight, baseThickness };
  applyPreset();
});
updatePresetModified();
$('units').addEventListener('change', () => {
  units = ($('units') as HTMLSelectElement).value as Units;
  textPanel.render();
  lithoTextPanel.render();
  syncInputs();
  persist();
});
$('width').addEventListener('change', () => {
  const v = Number(($('width') as HTMLInputElement).value);
  if (!(v > 0)) return;
  params.widthMm = units === 'in' ? v * MM_PER_IN : v;
  syncOutputs();
  onParamsChanged();
});
for (const id of ['maskModel', 'deviceSel']) $(id).addEventListener('change', persist);

const fileInput = $<HTMLInputElement>('file');
fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) loadPhoto(f);
});
const drop = $('drop');
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer?.files?.[0];
  if (f && f.type.startsWith('image/')) loadPhoto(f);
});

const light = () => {
  const az = Number(($('lightAz') as HTMLInputElement).value);
  const el = Number(($('lightEl') as HTMLInputElement).value);
  // UI azimuth: 0 = light from the right, 90 = from the top
  preview.setLight(az, el);
};
$('lightAz').addEventListener('input', light);
$('lightEl').addEventListener('input', light);
light();
$('finish').addEventListener('change', () => preview.setFinish(($('finish') as HTMLSelectElement).value as Finish));
$('resetView').addEventListener('click', () => preview.resetView());
const backdropSel = $('backdrop') as HTMLSelectElement;
try {
  backdropSel.value = localStorage.getItem('relief-generator:backdrop') === 'dark' ? 'dark' : 'light';
} catch {
  /* storage unavailable */
}
preview.setBackdrop(backdropSel.value as 'light' | 'dark');
backdropSel.addEventListener('change', () => {
  preview.setBackdrop(backdropSel.value as 'light' | 'dark');
  try {
    localStorage.setItem('relief-generator:backdrop', backdropSel.value);
  } catch {
    /* storage unavailable */
  }
});

$('expSurface').addEventListener('click', () => doExport('surface', 'STEP surface'));
$('expSolid').addEventListener('click', () => doExport('solid', 'STEP solid'));
$('expStl').addEventListener('click', () => doExport('stl', 'STL'));
$('exp3mf').addEventListener('click', () => doExport('3mf', '3MF'));
$('expPng').addEventListener('click', () => doExport('png', 'Height map'));
$('expStand').addEventListener('click', () => doExport('stand', 'Stand STL'));
$('expWedge').addEventListener('click', () => doExport('wedge', 'Test strip STL'));
$('expBase').addEventListener('click', () => doExport('lampBase', isSpinKit(params) ? 'Turntable STL' : 'Base STL'));
$('expFoot').addEventListener('click', () => doExport('lampFoot', 'Foot STL'));
$('expBox').addEventListener('click', () => doExport('lampBox', 'Motor box STL'));
$('expDrive').addEventListener('click', () => doExport('lampDrive', 'Motor holder + wheel STL'));
$('expTray').addEventListener('click', () => doExport('lampTray', 'Puck tray STL'));
$('expFit').addEventListener('click', () => doExport('lampFit', 'Bearing test STL'));
$('expLid').addEventListener('click', () => doExport('lampLid', 'Lid STL'));
$('kitView').addEventListener('change', () => preview.setKitView(($('kitView') as HTMLSelectElement).value as KitView));
$('expRough').addEventListener('click', () => doExport('gcode', 'Roughing G-code', 'roughing'));
$('expFinish').addEventListener('click', () => doExport('gcode', 'Finishing G-code', 'finishing'));
$('expDetail').addEventListener('click', () => doExport('gcode', 'Detail G-code', 'detail'));
$('expCutout').addEventListener('click', () => doExport('gcode', 'Cutout G-code', 'cutout'));
$('expAll').addEventListener('click', () => doExport('gcode', 'G-code (all tools)', 'all'));
$('expSetup').addEventListener('click', () => {
  // open the tab now, while the click still counts (pop-up blockers), and fill it in when ready
  setupWin = window.open('', '_blank');
  setupWin?.document.write('<p style="font:14px system-ui">Building the setup sheet…</p>');
  doExport('setup', 'Setup sheet');
});
$('showPaths').addEventListener('change', () => {
  if (!showPaths()) preview.setToolpaths(null);
  updateCamInfo();
  requestRelief();
});
$('camRecommend').addEventListener('click', () => {
  const mat = params.camMaterial as Material;
  const m = { minRpm: params.minRpm, maxRpm: params.maxRpm, maxFeed: params.maxFeed };
  const fin = recommend(mat, finishTool(), params.finFlutes, 'finish', m);
  const rough = recommend(mat, roughToolNow(), params.roughFlutes, 'rough', m);
  const det = recommend(mat, detailToolNow(), params.detailFlutes, 'finish', m);
  Object.assign(params, {
    finRpm: fin.rpm,
    finFeed: fin.feed,
    finPlunge: fin.plunge,
    finStepover: fin.stepover,
    roughRpm: rough.rpm,
    roughFeed: rough.feed,
    roughPlunge: rough.plunge,
    roughStepdown: rough.stepdown,
    roughStepover: rough.stepover,
    detailRpm: det.rpm,
    detailFeed: det.feed,
    detailPlunge: det.plunge,
    detailStepover: det.stepover,
  });
  const name = (($('p_camMaterial') as HTMLSelectElement).selectedOptions[0]?.textContent ?? mat).split(' (')[0];
  recNote = `Recommended speeds, feeds and stepovers filled in for ${name.toLowerCase()}.`;
  syncInputs();
  onParamsChanged();
  setTimeout(() => {
    recNote = '';
    updateCamInfo();
  }, 6000);
});

// ---- settings file: keep a job's settings with the photo, or move them to another computer -----
$('saveSettings').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ app: 'relief-generator', version: 1, units, params }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${photoName}_settings.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});
const settingsFile = $<HTMLInputElement>('settingsFile');
settingsFile.addEventListener('change', async () => {
  const f = settingsFile.files?.[0];
  settingsFile.value = '';
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (!j || typeof j.params !== 'object') throw new Error('not a Relief Generator settings file');
    params = { ...DEFAULT_PARAMS, ...j.params };
    if (j.units === 'mm' || j.units === 'in') units = j.units;
    if (!Array.isArray(params.texts)) params.texts = [];
    if (!Array.isArray(params.lithoTexts)) params.lithoTexts = [];
    syncInputs();
    textPanel.render();
    lithoTextPanel.render();
    onParamsChanged();
    status(`Settings loaded from ${f.name}.`);
  } catch (e) {
    status(`Could not load ${f.name}: ${e instanceof Error ? e.message : e}`, true);
  }
});
$('view').addEventListener('change', () => {
  updateDims();
  requestRelief();
});
let spinning = false;
/** spin settings → preview; the strobe needs one flash per lamp picture */
function applySpin() {
  const rpm = Math.min(300, Math.max(1, Number(($('rpm') as HTMLInputElement).value) || 10));
  const n = lampPanels(params, lampImgs.list.length);
  const strobe = ($('strobe') as HTMLInputElement).checked && isLamp() && n > 1;
  $('fps').textContent = strobe ? `${((rpm * n) / 60).toFixed(1)} pictures/s` : '';
  preview.setSpin(spinning, rpm, strobe ? n : 0);
}
$('spin').addEventListener('click', () => {
  spinning = !spinning;
  $('spin').classList.toggle('on', spinning);
  applySpin();
});
for (const id of ['rpm', 'strobe']) $(id).addEventListener('change', applySpin);
$('rpm').addEventListener('input', applySpin);
$('cropBtn').addEventListener('click', async () => {
  if (!lastFile) return;
  const f = await cropDialog(lastFile);
  if (f) loadPhoto(f);
});
const lampFiles = $<HTMLInputElement>('lampFiles');
lampFiles.addEventListener('change', () => {
  if (lampFiles.files) lampImgs.add([...lampFiles.files]);
  lampFiles.value = '';
});
$<HTMLInputElement>('lidFile').addEventListener('change', (e) => {
  const inp = e.target as HTMLInputElement, f = inp.files?.[0];
  inp.value = '';
  if (f) setLidPicture(f);
});
$('lidAdjust').addEventListener('click', adjustLid);
$('lidClear').addEventListener('click', () => {
  lidImg?.bmp.close();
  lidImg = null;
  lidChanged();
});
for (const id of ['lidAdjust', 'lidClear']) $(id).hidden = true;
$('lampClear').addEventListener('click', () => lampImgs.clear());
const lampBox = $('lampBox');
lampBox.addEventListener('dragover', (e) => {
  e.preventDefault();
  lampBox.classList.add('over');
});
lampBox.addEventListener('dragleave', () => lampBox.classList.remove('over'));
lampBox.addEventListener('drop', (e) => {
  e.preventDefault();
  lampBox.classList.remove('over');
  if (e.dataTransfer?.files) lampImgs.add([...e.dataTransfer.files]);
});

// offline support (production builds only)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('service worker registration failed', e));
}
