// "Make a loop" in the Clip layers panel: choose a picture, colours and a length
// in bars, watch it, and put it into the next empty slot.
import { LOOPS, LOOP_SIZES, createLoopPainter, makeLoop } from './loop-maker.js';

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

/** seconds(bars): how long that many bars last; place(file): stores the clip. */
export function mountLoopMaker(host, { seconds, hasRoom, place, notify }) {
  const look = el('select', { id: 'make-loop-look' }, ...LOOPS.map((l) => new Option(l.name, l.id))),
    light = el('input', { type: 'color', value: '#58e6ff', id: 'make-loop-light' }),
    dark = el('input', { type: 'color', value: '#05060f', id: 'make-loop-dark' }),
    detail = el('input', { type: 'range', min: 2, max: 14, step: 1, value: 6, id: 'make-loop-detail' }),
    bars = el('select', { id: 'make-loop-bars' }, ...[1, 2, 4, 8].map((n) => new Option(n === 1 ? '1 bar' : n + ' bars', n, n === 4, n === 4))),
    size = el('select', { id: 'make-loop-size' }, ...Object.keys(LOOP_SIZES).map((s) => new Option(s.replace('x', ' × '), s))),
    make = el('button', { type: 'button', className: 'secondary', id: 'make-loop', textContent: 'Make the loop' }),
    view = el('canvas', { width: 256, height: 144, className: 'loop-view' });
  view.setAttribute('role', 'img');
  view.setAttribute('aria-label', 'The loop as it will play');
  const box = el('details', { className: 'loop-maker', id: 'loop-maker' }, el('summary', {}, 'Make a loop'));
  box.append(
    el('p', { className: 'clip-hint', textContent: 'Pictures the studio draws itself, that end exactly where they began. The length follows the tempo, and the clip is yours to use anywhere.' }),
    el('div', { className: 'loop-row' }, view, el('div', { className: 'loop-fields' }, ...[['Picture', look], ['Colour', light], ['Background', dark], ['Detail', detail], ['Length', bars], ['Size', size]].map(([text, field]) => el('label', {}, text + ' ', field)), make)),
  );
  host.append(box);
  const chosen = () => ({ id: look.value, light: light.value, dark: dark.value, detail: Number(detail.value) });
  let painter = null,
    raf = 0;
  const stop = () => {
    cancelAnimationFrame(raf);
    painter?.dispose();
    painter = null;
  };
  function play() {
    stop();
    if (!box.open) return;
    try {
      const [w, h] = LOOP_SIZES[size.value],
        fit = Math.min(256 / w, 144 / h);
      view.width = Math.round(w * fit);
      view.height = Math.round(h * fit);
      painter = createLoopPainter(chosen(), view.width, view.height);
    } catch (e) {
      return notify(e.message);
    }
    const ctx = view.getContext('2d');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = (now) => {
      if (!box.isConnected) return stop();
      raf = still ? 0 : requestAnimationFrame(step);
      if (!view.offsetParent) return;
      painter.draw((now / 1000 / seconds(Number(bars.value))) % 1);
      ctx.drawImage(painter.canvas, 0, 0);
    };
    raf = requestAnimationFrame(step);
  }
  box.addEventListener('toggle', play);
  for (const field of [look, light, dark, detail, bars, size]) field.addEventListener('input', play);
  make.onclick = async () => {
    if (!hasRoom()) return notify('Every slot is full. Add a column or clear a slot first.');
    make.disabled = true;
    try {
      const file = await makeLoop({ ...chosen(), size: size.value, seconds: seconds(Number(bars.value)), progress: (p) => (make.textContent = 'Making ' + Math.round(p * 100) + '%') });
      await place(file);
    } catch (e) {
      notify('Could not make the loop. ' + e.message);
    } finally {
      make.disabled = false;
      make.textContent = 'Make the loop';
    }
  };
}
