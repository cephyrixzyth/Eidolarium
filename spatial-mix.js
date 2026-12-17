// Spatial mixing view: each clip layer is a dot on a circle. The closer a dot
// sits to the centre, the stronger that layer is in the mix (its opacity).
// Full strength is a small inner ring, so the dots of full layers stay apart.
export const INNER = 0.18;

/** Opacity for a point dx, dy from the centre of a circle of radius r. */
export function opacityAt(dx, dy, r) {
  if (!(r > 0)) return 0;
  const out = (Math.hypot(dx, dy) / r - INNER) / (1 - INNER);
  return Math.round(Math.min(1, Math.max(0, 1 - out)) * 100) / 100;
}

/** Where layer i of n sits for a given opacity: [x, y] offsets from the centre. */
export function dotAt(i, n, opacity, r) {
  const angle = -Math.PI / 2 + (i / Math.max(1, n)) * Math.PI * 2;
  const d = (INNER + (1 - INNER) * (1 - Math.min(1, Math.max(0, opacity)))) * r;
  return [Math.cos(angle) * d, Math.sin(angle) * d];
}

export function mountSpatialMix(host, { getGrid, setOpacity, label = (i) => 'Layer ' + (i + 1) }) {
  const doc = host.ownerDocument;
  const box = doc.createElement('details');
  box.className = 'spatial-mix';
  box.id = 'clip-spatial';
  const summary = doc.createElement('summary');
  summary.textContent = 'Spatial mix';
  const hint = doc.createElement('p');
  hint.className = 'spatial-hint';
  hint.textContent = 'Drag a layer toward the centre to bring it up, out to the edge to take it away. Arrow keys work too.';
  const field = doc.createElement('div');
  field.className = 'spatial-field';
  field.setAttribute('role', 'group');
  field.setAttribute('aria-label', 'Spatial mix of the clip layers');
  box.append(summary, hint, field);
  host.append(box);
  let dragging = -1;
  const radius = () => Math.max(1, field.clientWidth / 2 - 14);
  function render() {
    if (!box.open) return;
    const layers = getGrid().layers;
    const r = radius();
    while (field.children.length > layers.length) field.lastChild.remove();
    layers.forEach((layer, i) => {
      let dot = field.children[i];
      if (!dot) {
        dot = doc.createElement('button');
        dot.type = 'button';
        dot.className = 'spatial-dot';
        dot.dataset.layer = i;
        dot.addEventListener('pointerdown', (e) => {
          if (e.button) return;
          dragging = i;
          dot.setPointerCapture?.(e.pointerId);
          e.preventDefault();
        });
        dot.addEventListener('keydown', (e) => {
          const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
          if (step === undefined) return;
          e.preventDefault();
          const now = getGrid().layers[i]?.opacity ?? 0;
          setOpacity(i, Math.round(Math.min(1, Math.max(0, now + step)) * 100) / 100);
          render();
        });
        field.append(dot);
      }
      const [x, y] = dotAt(i, layers.length, layer.opacity, r);
      dot.style.transform = `translate(${x}px, ${y}px)`;
      dot.textContent = String(i + 1);
      if (layer.color) dot.dataset.color = layer.color;
      else delete dot.dataset.color;
      const pct = Math.round(layer.opacity * 100);
      dot.setAttribute('aria-label', label(i) + ': ' + pct + '%');
      dot.title = label(i) + ' · ' + pct + '%';
    });
  }
  field.addEventListener('pointermove', (e) => {
    if (dragging < 0) return;
    const rect = field.getBoundingClientRect();
    const dx = e.clientX - (rect.left + rect.width / 2),
      dy = e.clientY - (rect.top + rect.height / 2);
    setOpacity(dragging, opacityAt(dx, dy, radius()));
    render();
  });
  const stop = () => (dragging = -1);
  field.addEventListener('pointerup', stop);
  field.addEventListener('pointercancel', stop);
  box.addEventListener('toggle', render);
  return { render };
}
