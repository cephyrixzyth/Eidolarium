// The "Patch" layer: blocks wired together on a board (patch-graph.js turns them
// into a shader, shader-lab.js runs it).
import { BLOCKS, EXAMPLES, GROUPS, MAX_NODES, MAX_SHOWN, hexToRgba, inputOf, needs, newBlock, patchSource, rgbaToHex, shownName, validatePatch } from './patch-graph.js';
import { shaderLab, testCompile } from './shader-lab.js';

const cache = new Map();
/** The shader layer's settings for a patch. Where blocks stand on the board does not matter to it. */
function asShader(s) {
  const key = JSON.stringify(s.nodes.map(({ id, type, values, links, shown }) => [id, type, values, links, shown]));
  let source = cache.get(key);
  if (!source) {
    source = patchSource(s);
    if (cache.size > 60) cache.clear();
    cache.set(key, source);
  }
  return { source, values: s.values };
}
function validate(raw) {
  const s = validatePatch(raw);
  asShader(s);
  return s;
}
function player(canvas, s, prepared, options) {
  const inner = shaderLab.createPlayer(canvas, asShader(s), prepared, options);
  return { ...inner, canSetSettings: (next) => inner.canSetSettings(asShader(next)), setSettings: (next) => inner.setSettings(asShader(next)) };
}

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const SVG = 'http://www.w3.org/2000/svg';
const pathOf = (a, b) => {
  const bend = Math.max(30, Math.abs(b[0] - a[0]) / 2);
  return `M${a[0]} ${a[1]}C${a[0] + bend} ${a[1]} ${b[0] - bend} ${b[1]} ${b[0]} ${b[1]}`;
};

function mountEditor(host, initial, edit, context = {}) {
  let s = structuredClone(initial),
    picked = null, // the block whose output waits for an input
    last = JSON.stringify(s);
  const example = el('select', { ariaLabel: 'Start from an example' });
  example.append(new Option('Start from an example…', ''), ...Object.entries(EXAMPLES).map(([id, e]) => new Option(e.name, id)));
  const add = el('select', { ariaLabel: 'Add a block' });
  add.append(new Option('Add a block…', ''));
  for (const g of GROUPS) {
    const group = el('optgroup', { label: g });
    group.append(...Object.entries(BLOCKS).filter(([, b]) => b.group === g).map(([id, b]) => new Option(b.label, id)));
    add.append(group);
  }
  const save = el('button', { type: 'button', className: 'secondary', textContent: 'Copy as ISF' });
  const clear = el('button', { type: 'button', className: 'secondary', textContent: 'Clear trails' });
  const status = el('span', { role: 'status' });
  status.dataset.patch = 'status';
  const wires = document.createElementNS(SVG, 'svg');
  wires.setAttribute('aria-hidden', 'true');
  const field = el('div', { className: 'patch-field' });
  const board = el('div', { className: 'patch-board', tabIndex: 0, role: 'group', ariaLabel: 'Patch board' }, field);
  host.replaceChildren(
    el('div', { className: 'ws-buttons' }, example, add, save, clear),
    el('p', { className: 'ws-hint', textContent: 'Press the dot on the right of a block, then the dot of an input, or drag from one to the other. Press a connected input to take the link off. ☆ makes a value a control of the layer, for the stage, keyframes and MIDI.' }),
    board, status);

  // Applies a change once it makes a working shader; what does not is taken back.
  function commit(next, redraw = true) {
    try {
      const checked = validatePatch(next);
      const { source } = asShader(checked);
      if (JSON.stringify(checked.nodes.map((b) => [b.type, b.links, b.shown, b.id])) !== JSON.stringify(s.nodes.map((b) => [b.type, b.links, b.shown, b.id]))) testCompile(source);
      s = checked;
      status.textContent = '';
      const now = JSON.stringify(s);
      if (now !== last) edit(structuredClone(s));
      last = now;
    } catch (e) {
      status.textContent = e.message;
      redraw = true;
    }
    if (redraw) draw();
  }
  const change = (id, fn, redraw) => {
    const next = structuredClone(s);
    fn(next.nodes.find((b) => b.id === id), next);
    commit(next, redraw);
  };
  function link(from, to, input) {
    const target = s.nodes.find((b) => b.id === to);
    if (from === to || needs(s.nodes, from, to)) {
      status.textContent = 'That would run in a circle. Use The frame before for feedback.';
      return;
    }
    if (!target || !['image', 'number'].includes(inputOf(target, input)?.type)) return;
    picked = null;
    change(to, (b) => {
      b.links[input] = from;
      b.shown = b.shown.filter((x) => x !== input);
    });
  }

  const dots = new Map(); // "b1" or "b1.in": the dot
  const middle = (dot) => {
    const a = dot.getBoundingClientRect(),
      f = field.getBoundingClientRect();
    return [a.left + a.width / 2 - f.left, a.top + a.height / 2 - f.top];
  };
  let loose = null;
  function drawWires() {
    wires.replaceChildren();
    const line = (a, b, cls) => {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', pathOf(a, b));
      path.setAttribute('class', cls);
      wires.append(path);
    };
    for (const b of s.nodes)
      for (const [input, from] of Object.entries(b.links)) {
        const a = dots.get(from),
          z = dots.get(b.id + '.' + input);
        if (a && z) line(middle(a), middle(z), BLOCKS[s.nodes.find((x) => x.id === from).type].out);
      }
    if (loose) line(middle(dots.get(loose.from)), loose.at, 'loose');
  }

  function drawBlock(b) {
    const block = BLOCKS[b.type],
      title = block.label;
    const card = el('section', { className: 'patch-block', ariaLabel: title });
    card.dataset.id = b.id;
    card.dataset.type = b.type;
    card.style.left = b.x + 'px';
    card.style.top = b.y + 'px';
    const head = el('header', { title: block.help || 'Drag to move' }, el('b', { textContent: title }));
    if (b.type !== 'out') {
      const remove = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Remove ' + title, ariaLabel: 'Remove ' + title });
      remove.onclick = () => {
        const next = structuredClone(s);
        next.nodes = next.nodes.filter((x) => x.id !== b.id);
        if (picked === b.id) picked = null;
        commit(next);
      };
      head.append(remove);
    }
    if (block.out) {
      const dot = el('button', { type: 'button', className: 'patch-dot out ' + block.out, title: 'Link ' + title + ' to…', ariaLabel: 'Link ' + title + ' to an input' });
      dot.setAttribute('aria-pressed', String(picked === b.id));
      dot.onclick = () => {
        picked = picked === b.id ? null : b.id;
        for (const d of dots.values()) if (d.classList.contains('out')) d.setAttribute('aria-pressed', String(d === dot && !!picked));
        status.textContent = picked ? 'Now press the dot of an input.' : '';
      };
      dot.onpointerdown = (e) => {
        if (e.button) return;
        const moveTo = (m) => {
          const f = field.getBoundingClientRect();
          if (!loose && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return;
          loose = { from: b.id, at: [m.clientX - f.left, m.clientY - f.top] };
          drawWires();
        };
        const end = (m) => {
          removeEventListener('pointermove', moveTo);
          removeEventListener('pointerup', end);
          removeEventListener('pointercancel', end);
          if (!loose) return;
          loose = null;
          const row = m.type === 'pointerup' && document.elementFromPoint(m.clientX, m.clientY)?.closest?.('[data-input]');
          if (row && field.contains(row)) link(b.id, row.closest('.patch-block').dataset.id, row.dataset.input);
          drawWires();
        };
        addEventListener('pointermove', moveTo);
        addEventListener('pointerup', end);
        addEventListener('pointercancel', end);
      };
      dots.set(b.id, dot);
      head.append(dot);
    }
    head.onpointerdown = (e) => {
      if (e.button || e.target.closest('button')) return;
      const x = e.clientX - b.x,
        y = e.clientY - b.y;
      head.setPointerCapture(e.pointerId);
      head.onpointermove = (m) => {
        b.x = Math.min(6000, Math.max(0, Math.round(m.clientX - x)));
        b.y = Math.min(6000, Math.max(0, Math.round(m.clientY - y)));
        card.style.left = b.x + 'px';
        card.style.top = b.y + 'px';
        size();
        drawWires();
      };
      head.onpointerup = head.onpointercancel = () => {
        head.onpointermove = head.onpointerup = head.onpointercancel = null;
        change(b.id, (t) => Object.assign(t, { x: b.x, y: b.y }), false);
      };
    };
    card.append(head);
    for (const i of block.inputs) {
      const from = b.links[i.id] && s.nodes.find((x) => x.id === b.links[i.id]);
      const row = el('div', { className: 'patch-row' });
      row.dataset.input = i.id;
      if (i.type === 'image' || i.type === 'number') {
        const dot = el('button', { type: 'button', className: 'patch-dot in ' + i.type, title: from ? 'Take off the link from ' + BLOCKS[from.type].label : i.label, ariaLabel: title + ', ' + i.label + (from ? ': linked to ' + BLOCKS[from.type].label + ', press to take the link off' : '') });
        dot.onclick = () => {
          if (picked) link(picked, b.id, i.id);
          else if (from) change(b.id, (t) => delete t.links[i.id]);
          else status.textContent = 'Press the dot on the right of another block first.';
        };
        dots.set(b.id + '.' + i.id, dot);
        row.append(dot);
      }
      const label = el('label', {}, el('span', { textContent: i.label }));
      row.append(label);
      const shown = b.shown.includes(i.id),
        name = shownName(b, i.id);
      if (from) label.append(el('i', { textContent: BLOCKS[from.type].label }));
      else if (i.type === 'menu') {
        const m = el('select');
        m.append(...i.options.map(([v, l]) => new Option(l, v)));
        m.value = b.values[i.id];
        m.onchange = () => change(b.id, (t) => (t.values[i.id] = m.value), false);
        label.append(m);
      } else if (i.type === 'color') {
        const c = el('input', { type: 'color', value: shown ? rgbaToHex(s.values[name]) : b.values[i.id] });
        c.oninput = () => change(b.id, (t, all) => (shown ? (all.values[name] = hexToRgba(c.value)) : (t.values[i.id] = c.value)), false);
        label.append(c);
      } else if (i.type === 'number') {
        const v = el('input', { type: 'number', step: 'any', min: i.min, max: i.max, value: shown ? s.values[name] : b.values[i.id] });
        v.oninput = () => v.value !== '' && v.checkValidity() && change(b.id, (t, all) => (shown ? (all.values[name] = v.valueAsNumber) : (t.values[i.id] = v.valueAsNumber)), false);
        label.append(v);
      }
      if (!from && ['number', 'color'].includes(i.type)) {
        const star = el('button', { type: 'button', className: 'patch-star', textContent: shown ? '★' : '☆', title: shown ? 'No longer a control of the layer' : 'Make this a control of the layer', ariaLabel: 'Control of the layer: ' + title + ', ' + i.label });
        star.setAttribute('aria-pressed', String(shown));
        star.onclick = () => {
          if (!shown && Object.keys(s.values).length >= MAX_SHOWN) return void (status.textContent = 'A patch shows up to ' + MAX_SHOWN + ' controls.');
          change(b.id, (t, all) => {
            // The value goes along, either way.
            if (shown) {
              t.values[i.id] = i.type === 'color' ? rgbaToHex(all.values[name]) : all.values[name];
              t.shown = t.shown.filter((x) => x !== i.id);
            } else t.shown.push(i.id);
          });
        };
        row.append(star);
      }
      card.append(row);
    }
    return card;
  }
  function size() {
    const w = Math.max(board.clientWidth, ...s.nodes.map((b) => b.x + 230)),
      h = Math.max(board.clientHeight - 4, ...s.nodes.map((b) => b.y + 60 + BLOCKS[b.type].inputs.length * 32));
    field.style.width = w + 'px';
    field.style.height = h + 'px';
    wires.setAttribute('width', w);
    wires.setAttribute('height', h);
  }
  function draw() {
    // Redrawing keeps the focus on the same button.
    const active = document.activeElement,
      place = field.contains(active) ? [active.closest('.patch-block')?.dataset.id, active.getAttribute('aria-label')] : null;
    dots.clear();
    field.replaceChildren(wires, ...s.nodes.map(drawBlock));
    clear.hidden = !s.nodes.some((b) => b.type === 'before');
    size();
    drawWires();
    if (place) [...(field.querySelector('[data-id="' + place[0] + '"]')?.querySelectorAll('button') || [])].find((x) => x.getAttribute('aria-label') === place[1])?.focus({ preventScroll: true });
  }
  add.onchange = () => {
    const type = add.value;
    add.value = '';
    if (!type) return;
    if (s.nodes.length >= MAX_NODES) return void (status.textContent = 'A patch holds ' + MAX_NODES + ' blocks.');
    const next = structuredClone(s);
    // The first free place in view, else further down.
    const tall = (t) => 40 + BLOCKS[t].inputs.length * 33;
    const taken = (x, y) => next.nodes.some((b) => x < b.x + 215 && b.x < x + 215 && y < b.y + tall(b.type) && b.y < y + tall(type));
    const left = board.scrollLeft + 16,
      across = Math.max(1, Math.floor((board.clientWidth - 16) / 110));
    let y = board.scrollTop + 12,
      x = left;
    search: for (; ; y += 40) for (let k = 0; k < across - 1; k++) if (!taken((x = left + k * 110), y)) break search;
    next.nodes.push(newBlock(type, next.nodes, x, y));
    commit(next);
    field.lastElementChild.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  example.onchange = () => {
    const e = EXAMPLES[example.value];
    example.value = '';
    if (e) commit(e.patch());
  };
  save.onclick = async () => {
    try {
      await navigator.clipboard.writeText(asShader(s).source);
      status.textContent = 'Copied. Paste it in an ISF shader layer here, or in another program that runs ISF.';
    } catch {
      status.textContent = 'The browser did not allow copying.';
    }
  };
  clear.onclick = () => context.clearHistory?.();
  const watch = new ResizeObserver(() => (size(), drawWires()));
  watch.observe(board);
  draw();
  return () => watch.disconnect();
}

export const patchLab = {
  id: 'patch',
  title: 'Patch',
  defaults: () => validate(EXAMPLES.smoke.patch()),
  validate,
  inputOrder: (s) => shaderLab.inputOrder(asShader(s)),
  liveInputs: (s) => shaderLab.liveInputs(asShader(s)),
  motionTargets: (s) => shaderLab.motionTargets(asShader(s)),
  mountEditor,
  createPlayer: player,
};
