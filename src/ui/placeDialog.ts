/**
 * Placing a picture on its panel of the lamp: drag the picture to move it, drag a corner to scale it.
 * What lies inside the panel's outline is printed.
 */
import { COVER, pictureBox, type LampImage, type Panel, type Place } from './images';

export interface PlaceOpts {
  images: LampImage[];
  start: number;
  /** name of picture k ("Picture 2 of 6") */
  title: (k: number) => string;
  panel: Panel;
  fill: 'light' | 'dark';
  setFill?: (f: 'light' | 'dark') => void;
  done: (changed: boolean) => void;
}

const HANDLE = 9;

export function placeDialog(o: PlaceOpts) {
  const places: Place[] = o.images.map((i) => ({ ...i.place }));
  let k = o.start, fill = o.fill;
  const dlg = document.createElement('dialog');
  dlg.className = 'crop place';
  dlg.innerHTML = `
    <div class="crop-bar">
      <button type="button" class="small" data-a="prev" aria-label="Previous picture">◀</button>
      <strong data-a="title"></strong>
      <button type="button" class="small" data-a="next" aria-label="Next picture">▶</button>
      <span class="crop-hint">Drag the picture to move it, drag a corner to scale it.</span>
    </div>
    <canvas tabindex="0" aria-label="Picture on its panel. Arrow keys move it, plus and minus scale it."></canvas>
    <div class="crop-bar">
      <button type="button" class="small" data-a="fill" title="Smallest size that leaves no empty space, centred">Fill the panel</button>
      <button type="button" class="small" data-a="whole" title="Shows the whole picture, centred">Whole picture</button>
      <button type="button" class="small" data-a="centre" title="Centres it and keeps its size">Centre</button>
      ${o.setFill ? '<label>Empty space <select data-a="bg"><option value="light">Light (glows)</option><option value="dark">Dark (solid)</option></select></label>' : ''}
    </div>
    <div class="crop-bar end">
      <button type="button" class="small" data-a="cancel">Cancel</button>
      <button type="button" data-a="ok">Done</button>
    </div>`;
  document.body.appendChild(dlg);
  const cv = dlg.querySelector('canvas')!, ctx = cv.getContext('2d')!;
  const el = <T extends HTMLElement>(a: string) => dlg.querySelector<T>(`[data-a="${a}"]`)!;
  const { w: W, h: H } = o.panel;
  const cw = Math.min(760, Math.round(window.innerWidth * 0.85)), ch = Math.min(560, Math.round(window.innerHeight * 0.6)), dpr = window.devicePixelRatio || 1;
  cv.width = cw * dpr;
  cv.height = ch * dpr;
  cv.style.width = `${cw}px`;
  cv.style.height = `${ch}px`;

  // the view: px per mm, and the panel's middle on the canvas
  let s = 1, ox = cw / 2, oy = ch / 2;
  const box = () => pictureBox(o.images[k].bmp, places[k], W, H); // mm from the panel's top left
  const X = (x: number) => ox + (x - W / 2) * s, Y = (y: number) => oy + (y - H / 2) * s;
  /** shows the whole panel, and all of the picture as long as the panel stays a good size */
  const fitView = () => {
    const b = box();
    const x0 = Math.min(0, b.x), x1 = Math.max(W, b.x + b.w), y0 = Math.min(0, b.y), y1 = Math.max(H, b.y + b.h);
    const all = Math.min((cw - 50) / (x1 - x0), (ch - 50) / (y1 - y0)), panel = Math.min((cw - 50) / W, (ch - 50) / H);
    if (all > 0.3 * panel) {
      s = all;
      ox = cw / 2 - ((x0 + x1) / 2 - W / 2) * s;
      oy = ch / 2 - ((y0 + y1) / 2 - H / 2) * s;
    } else {
      s = 0.3 * panel;
      ox = cw / 2;
      oy = ch / 2;
    }
  };
  const outline = () => {
    const p = new Path2D(), n = 80;
    if (o.panel.sides) {
      for (let i = 0; i < o.panel.sides; i++) {
        const a = Math.PI / 2 + ((i + 0.5) * 2 * Math.PI) / o.panel.sides;
        p.lineTo(X((W / 2) * (1 + Math.cos(a))), Y((H / 2) * (1 + Math.sin(a))));
      }
      p.closePath();
      return p;
    }
    if (o.panel.round) {
      p.ellipse(X(W / 2), Y(H / 2), (W / 2) * s, (H / 2) * s, 0, 0, 2 * Math.PI);
      return p;
    }
    const half = (i: number) => (o.panel.scale(1 - i / n) * W) / 2;
    for (let i = 0; i <= n; i++) p.lineTo(X(W / 2 + half(i)), Y((H * i) / n));
    for (let i = n; i >= 0; i--) p.lineTo(X(W / 2 - half(i)), Y((H * i) / n));
    p.closePath();
    return p;
  };
  /** handles sit on the picture's corners, held inside the canvas so they can always be reached */
  const handles = () => {
    const b = box(), c = (v: number, m: number) => Math.min(m - 12, Math.max(12, v));
    return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => ({ i, j, x: c(X(b.x + i * b.w), cw), y: c(Y(b.y + j * b.h), ch) }));
  };
  let snap = { x: false, y: false };
  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const b = box(), path = outline(), bmp = o.images[k].bmp;
    const picture = () => ctx.drawImage(bmp, X(b.x), Y(b.y), b.w * s, b.h * s);
    ctx.globalAlpha = 0.28;
    picture();
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.clip(path);
    ctx.fillStyle = fill === 'light' ? '#fff' : '#000';
    ctx.fillRect(0, 0, cw, ch);
    ctx.filter = 'grayscale(1)';
    picture();
    ctx.restore();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#6eaaff';
    ctx.stroke(path);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#e0b070';
    ctx.strokeRect(X(b.x), Y(b.y), b.w * s, b.h * s);
    ctx.beginPath();
    if (snap.x) { ctx.moveTo(X(W / 2), 0); ctx.lineTo(X(W / 2), ch); }
    if (snap.y) { ctx.moveTo(0, Y(H / 2)); ctx.lineTo(cw, Y(H / 2)); }
    ctx.stroke();
    ctx.fillStyle = '#e0b070';
    ctx.strokeStyle = '#1b1c1e';
    for (const h of handles()) {
      ctx.fillRect(h.x - HANDLE / 2 - 1, h.y - HANDLE / 2 - 1, HANDLE + 2, HANDLE + 2);
      ctx.strokeRect(h.x - HANDLE / 2 - 1, h.y - HANDLE / 2 - 1, HANDLE + 2, HANDLE + 2);
    }
    el('title').textContent = o.title(k);
  };
  const limit = (z: number) => Math.min(10, Math.max(0.1, z));
  const set = (p: Partial<Place>, refit = true) => {
    Object.assign(places[k], p);
    if (refit) fitView();
    draw();
  };
  const whole = () => {
    const b = pictureBox(o.images[k].bmp, COVER, W, H);
    return Math.min(W / b.w, H / b.h);
  };

  type Drag = { x: number; y: number; p: Place; corner?: { fx: number; fy: number; px: number; py: number; len: number; dx: number; dy: number } };
  let drag: Drag | null = null;
  const at = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * cw) / r.width, y: ((e.clientY - r.top) * ch) / r.height };
  };
  const grab = (q: { x: number; y: number }, reach: number) => handles().find((h) => Math.max(Math.abs(q.x - h.x), Math.abs(q.y - h.y)) <= reach);
  cv.addEventListener('pointerdown', (e) => {
    const q = at(e), h = grab(q, e.pointerType === 'touch' ? 24 : 12), b = box();
    drag = { ...q, p: { ...places[k] } };
    if (h) {
      // the opposite corner stays where it is
      const dx = (h.i ? 1 : -1) * b.w, dy = (h.j ? 1 : -1) * b.h, len = Math.hypot(dx, dy);
      drag.corner = { fx: b.x + (h.i ? 0 : b.w), fy: b.y + (h.j ? 0 : b.h), px: 0, py: 0, len, dx, dy };
    }
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    const q = at(e);
    if (!drag) {
      const h = grab(q, 12);
      cv.style.cursor = h ? (h.i === h.j ? 'nwse-resize' : 'nesw-resize') : 'grab';
      return;
    }
    const mx = (q.x - drag.x) / s, my = (q.y - drag.y) / s;
    if (drag.corner) {
      const c = drag.corner, z = limit(drag.p.zoom * (1 + (mx * c.dx + my * c.dy) / (c.len * c.len))), f = z / drag.p.zoom;
      set({ zoom: z, x: (c.fx + (c.dx * f) / 2) / W - 0.5, y: (c.fy + (c.dy * f) / 2) / H - 0.5 }, false);
      return;
    }
    cv.style.cursor = 'grabbing';
    let x = drag.p.x + mx / W, y = drag.p.y + my / H;
    snap = { x: Math.abs(x) * W * s < 6, y: Math.abs(y) * H * s < 6 };
    if (snap.x) x = 0;
    if (snap.y) y = 0;
    // some of it always stays on the panel
    const b = box(), mxx = (0.5 * b.w) / W + 0.4, mxy = (0.5 * b.h) / H + 0.4;
    set({ x: Math.min(mxx, Math.max(-mxx, x)), y: Math.min(mxy, Math.max(-mxy, y)) }, false);
  });
  const end = () => {
    if (!drag) return;
    drag = null;
    snap = { x: false, y: false };
    cv.style.cursor = 'grab';
    fitView();
    draw();
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    set({ zoom: limit(places[k].zoom * Math.exp(-e.deltaY * 0.0015)) }, false);
  }, { passive: false });
  cv.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], mm = e.shiftKey ? 10 : 1, p = places[k];
    if (d) set({ x: p.x + (d[0] * mm) / W, y: p.y + (d[1] * mm) / H });
    else if (e.key === '+' || e.key === '=') set({ zoom: limit(p.zoom * 1.05) });
    else if (e.key === '-') set({ zoom: limit(p.zoom / 1.05) });
    else return;
    e.preventDefault();
  });

  const finish = (ok: boolean) => {
    dlg.close();
    dlg.remove();
    if (!ok) return o.done(false);
    let changed = false;
    o.images.forEach((im, i) => {
      const a = im.place, b = places[i];
      if (a.x !== b.x || a.y !== b.y || a.zoom !== b.zoom) changed = true;
      im.place = b;
    });
    if (fill !== o.fill) {
      changed = true;
      o.setFill?.(fill);
    }
    o.done(changed);
  };
  const go = (d: number) => {
    k = (k + d + o.images.length) % o.images.length;
    fitView();
    draw();
  };
  dlg.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).dataset.a;
    if (a === 'prev') go(-1);
    else if (a === 'next') go(1);
    else if (a === 'fill') set({ ...COVER });
    else if (a === 'whole') set({ x: 0, y: 0, zoom: whole() });
    else if (a === 'centre') set({ x: 0, y: 0 });
    else if (a === 'cancel') finish(false);
    else if (a === 'ok') finish(true);
  });
  el('prev').hidden = el('next').hidden = o.images.length < 2;
  if (o.setFill) {
    const bg = el<HTMLSelectElement>('bg');
    bg.value = fill;
    bg.addEventListener('change', () => {
      fill = bg.value as typeof fill;
      draw();
    });
  }
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    finish(false);
  });
  dlg.showModal();
  cv.focus();
  fitView();
  draw();
}
