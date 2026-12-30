/** What the Text section shows for a lithophane: place, pictures, tone and background of a text. */
import { MAX_EDGE, type LithoText } from '../core/lithoText';
import { baseNums, select, type Num, type TextKind } from './textPanel';

export interface LithoTextDeps {
  isLamp: () => boolean;
  /** the lamp has a lid that can carry text */
  hasLid: () => boolean;
  /** thumbnails of the lamp's pictures */
  pictures: () => { name: string; thumb: string }[];
  /** height and position of a new text */
  start: () => { size: number; y: number };
  /** size that makes a text fill the width it has, or null while that is not known */
  fit: (t: LithoText) => { size: number; spacing: number } | null;
}

const SIZE = 'About 6 mm (1/4") is the smallest that prints and reads well with a 0.4 mm nozzle.';
const VIEW = 'the view above';
const NUMS = {
  wrap: baseNums('the unrolled shade', VIEW, SIZE),
  pics: baseNums('each picture', VIEW, SIZE),
  flat: baseNums('the picture', VIEW, SIZE),
  lid: baseNums('the lid', VIEW, SIZE),
};

export const lithoTextKind = (d: LithoTextDeps): TextKind<LithoText> => ({
  create: (b) => ({ ...b, font: 'Montserrat', ...d.start(), place: 'wrap', pics: [0], repeat: 1, tone: 'light', back: 'outline', edge: 1.2 }),

  rows(t, row, panel) {
    if (d.isLamp()) {
      row(
        'Place',
        select([['wrap', 'Around the whole shade'], ['pics', 'On the pictures I pick'], ...(d.hasLid() || t.place === 'lid' ? [['lid', 'On the lid'] as [string, string]] : [])], t.place, (v) => panel.update({ place: v as LithoText['place'], x: 0, ...(v === 'lid' || t.place === 'lid' ? { y: 0 } : {}) }, false, true)),
        'Around the whole shade: one line that runs round the lamp, over the dividers and the seam. On the pictures I pick: the same text on each picture you select, cut off at the picture\'s edges. On the lid: needs Lid set to Picture or text.',
      );
      if (t.place === 'pics')
        row('Pictures', picturePicker(d.pictures(), t, (pics) => panel.update({ pics }, false, true)), 'Click the pictures that get this text. They keep it when you change their order.');
    }
    row(
      'Letters',
      select([['light', 'Glowing (thin)'], ['dark', 'Dark (thick)']], t.tone, (v) => panel.update({ tone: v as LithoText['tone'] }, false)),
      'Glowing letters are printed at Min thickness, so the light shines through. Dark letters are printed at Max thickness.',
    );
    row(
      'Background',
      select([['none', 'None'], ['outline', 'Outline'], ['strip', 'Solid strip']], t.back, (v) => panel.update({ back: v as LithoText['back'] }, false, true)),
      'Makes the letters readable on a photo, in the opposite tone (dark round glowing letters). Outline follows the letters; Solid strip is a band right across the picture, or right round the shade.',
    );
  },

  nums(t) {
    const n: Num<LithoText>[] = [...(d.isLamp() ? NUMS[t.place] : NUMS.flat)];
    if (t.back !== 'none')
      n.push({ key: 'edge', label: t.back === 'outline' ? 'Outline width' : 'Strip margin', length: true, min: 0.4, max: MAX_EDGE, step: 0.1, help: t.back === 'outline' ? 'Width of the outline round the letters.' : 'How far the strip reaches above and below the letters.' });
    if (d.isLamp() && t.place === 'wrap')
      n.push({ key: 'repeat', label: 'Repeat', min: 1, max: 24, step: 1, unit: '×', help: 'How many times the text goes round the shade, evenly spaced.' });
    return n;
  },

  centreHelp: 'Put this text in the middle, left to right',
  buttons: [
    {
      label: 'Fit',
      help: 'Sizes the letters so the text goes once round the shade (or its copies fill it), or fills the width of the picture',
      run: (panel) => {
        const t = panel.item(), f = t && d.fit(t);
        if (f) panel.update(f, false, true);
      },
    },
  ],
});

function pick(t: LithoText, k: number): number[] {
  return t.pics.includes(k) ? t.pics.filter((q) => q !== k) : [...t.pics, k].sort((a, b) => a - b);
}

function picturePicker(pictures: { name: string; thumb: string }[], t: LithoText, set: (pics: number[]) => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'pic-pick';
  const button = (label: string, help: string, on: boolean, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = help;
    b.setAttribute('aria-label', help);
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', run);
    box.appendChild(b);
    return b;
  };
  pictures.forEach((im, k) => {
    button(String(k + 1), `Picture ${k + 1}: ${im.name}`, t.pics.includes(k), () => set(pick(t, k))).style.backgroundImage = `url("${im.thumb}")`;
  });
  const all = pictures.length > 0 && pictures.every((_, k) => t.pics.includes(k));
  if (pictures.length > 1) button(all ? 'None' : 'All', all ? 'Take the text off every picture' : 'Put the text on every picture', false, () => set(all ? [] : pictures.map((_, k) => k))).className = 'all';
  if (!pictures.length) box.textContent = 'Add pictures first.';
  return box;
}
