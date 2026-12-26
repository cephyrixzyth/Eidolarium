// Moving a panel by the grip on its title bar: with the mouse, a finger or a
// pen, and with the arrow keys. The page says which panels there are and does
// the moving; this file finds the place and shows it.
import { icon } from './icons.js';

/** Where a panel dropped at (x, y) goes: beside which panel, and on which side.
 *  `boxes` are the panels on show, `pageWidth` tells a full row from one that shares its row. */
export function dropPlace(boxes, x, y, pageWidth) {
  let best = null, least = Infinity;
  for (const box of boxes) {
    const dx = Math.max(box.left - x, 0, x - box.left - box.width), dy = Math.max(box.top - y, 0, y - box.top - box.height);
    // The nearest row counts first, then the nearest panel in it.
    const far = dy * 4 + dx;
    if (far < least) [best, least] = [box, far];
  }
  if (!best) return null;
  const shares = best.width < pageWidth * 0.9;
  const after = shares ? x > best.left + best.width / 2 : y > best.top + best.height / 2;
  return { id: best.id, side: after ? 'after' : 'before', shares };
}

/** The same list with `id` taken out and put back beside `target`. */
export function placeBeside(order, id, target, side) {
  if (id === target || !order.includes(id) || !order.includes(target)) return order;
  const rest = order.filter((x) => x !== id);
  rest.splice(rest.indexOf(target) + (side === 'after' ? 1 : 0), 0, id);
  return rest.every((x, i) => x === order[i]) ? order : rest;
}

const EDGE = 70; // Closer than this to the top or bottom of the window, the page scrolls along.

/** A grip for the panel `id`. `panels()` lists { id, el } for the panels on show,
 *  `drop(id, target, side)` moves one, and `step(id, delta)` moves it one place. */
export function panelGrip({ id, name, page, panels, drop, step }) {
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'icon-button panel-grip';
  grip.dataset.grip = id;
  grip.innerHTML = icon('grip');
  grip.ariaLabel = 'Move ' + name;
  grip.title = 'Drag to move ' + name + '. With the keyboard: arrow up and arrow down.';

  grip.addEventListener('keydown', (e) => {
    const delta = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!delta || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    step(id, delta);
    // Moving the panel in the page takes the focus off its grip.
    grip.focus();
  });

  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    grip.focus({ preventScroll: true });
    const own = panels().find((p) => p.id === id)?.el;
    if (!own) return;
    const start = { x: e.clientX, y: e.clientY };
    let at = start, place = null, moving = false, frame = 0;
    const line = document.createElement('div');
    line.className = 'panel-drop-line';
    const look = () => {
      const pageBox = page.getBoundingClientRect();
      const others = panels().filter((p) => p.id !== id).map((p) => {
        const { left, top, width, height } = p.el.getBoundingClientRect();
        return { id: p.id, left, top, width, height };
      }).filter((b) => b.width && b.height);
      place = dropPlace(others, at.x, at.y, pageBox.width);
      line.hidden = !place;
      if (!place) return;
      const box = others.find((b) => b.id === place.id), after = place.side === 'after';
      Object.assign(line.style, place.shares
        ? { left: box.left + (after ? box.width + 4 : -7) + 'px', top: box.top + 'px', width: '3px', height: box.height + 'px' }
        : { left: box.left + 'px', top: box.top + (after ? box.height + 4 : -7) + 'px', width: box.width + 'px', height: '3px' });
    };
    const scroll = () => {
      const by = at.y < EDGE ? at.y - EDGE : at.y > innerHeight - EDGE ? at.y - innerHeight + EDGE : 0;
      if (by) scrollBy(0, by / 4);
      look();
      frame = requestAnimationFrame(scroll);
    };
    const move = (ev) => {
      at = { x: ev.clientX, y: ev.clientY };
      if (moving || Math.hypot(at.x - start.x, at.y - start.y) < 5) return;
      moving = true;
      own.classList.add('panel-moving');
      document.body.append(line);
      scroll();
    };
    const end = (keep) => {
      cancelAnimationFrame(frame);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', cancel);
      grip.removeEventListener('lostpointercapture', cancel);
      removeEventListener('keydown', escape, true);
      own.classList.remove('panel-moving');
      line.remove();
      if (!keep || !moving) return;
      look();
      if (place) drop(id, place.id, place.side);
      grip.focus({ preventScroll: true });
    };
    const up = () => end(true), cancel = () => end(false);
    const escape = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', cancel);
    grip.addEventListener('lostpointercapture', cancel);
    addEventListener('keydown', escape, true);
  });
  return grip;
}
