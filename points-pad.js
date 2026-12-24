// The points of a shader (vanishing points, where the viewer stands) as numbered
// dots on a small picture of the surface, to drag or to move with the arrow keys.

/** points: [{ name, label, min, max, value }], y counted from the bottom. onMove(name, [x, y], done). */
export function pointsPad(doc, points, onMove) {
  const pad = doc.createElement('div');
  pad.className = 'points-pad';
  const share = (p, k) => (p.max[k] > p.min[k] ? (p.value[k] - p.min[k]) / (p.max[k] - p.min[k]) : 0.5);
  const held = (p, k, s) => Number((p.min[k] + Math.min(1, Math.max(0, s)) * (p.max[k] - p.min[k])).toFixed(3));
  points.forEach((p, i) => {
    const dot = doc.createElement('button');
    dot.type = 'button';
    dot.textContent = String(i + 1);
    dot.dataset.point = p.name;
    const place = () => {
      dot.style.left = share(p, 0) * 100 + '%';
      dot.style.top = (1 - share(p, 1)) * 100 + '%';
      dot.title = p.label;
      dot.setAttribute('aria-label', p.label + ', ' + p.value.join(', ') + '. Arrow keys move it.');
    };
    const move = (x, y, done) => {
      const value = [held(p, 0, x), held(p, 1, y)];
      if (value[0] === p.value[0] && value[1] === p.value[1] && !done) return;
      p.value = value;
      place();
      onMove(p.name, value, done);
    };
    let grip = null;
    dot.addEventListener('pointerdown', (e) => {
      const box = dot.getBoundingClientRect();
      grip = [e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2];
      dot.setPointerCapture(e.pointerId);
    });
    const drag = (e, done) => {
      if (!grip) return;
      const box = pad.getBoundingClientRect();
      move((e.clientX - grip[0] - box.left) / box.width, 1 - (e.clientY - grip[1] - box.top) / box.height, done);
      if (done) grip = null;
    };
    dot.addEventListener('pointermove', (e) => drag(e, false));
    dot.addEventListener('pointerup', (e) => drag(e, true));
    dot.addEventListener('pointercancel', () => (grip = null));
    dot.addEventListener('keydown', (e) => {
      const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!by) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.1 : 0.01;
      move(share(p, 0) + by[0] * step, share(p, 1) + by[1] * step, true);
    });
    place();
    pad.append(dot);
  });
  return pad;
}
