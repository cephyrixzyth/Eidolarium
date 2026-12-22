// The part of the cue timeline under the cue blocks: one automation lane to
// edit (the others show faintly behind it), and the markers on the ruler.
import { LANE_EASES, LANE_TARGETS, MARK_ACTIONS, addMark, cueAtTime, laneValue, layoutLanes, removeMark, reshape, writeLane } from './show-lanes.js';
import { TARGET } from './performance-model.js';

export const LANE_HEIGHT = 92;
const PAD = 8;
const make = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const button = (textContent, title = '', className = 'text-button') => make('button', { type: 'button', textContent, title, className });

export function createTimelineLanes(host, { cues, playhead, liveValue, changed, notify, snapTimes = () => [] }) {
  let target = '',
    picked = new Set(), // indexes into the lane's points
    mark = null, // { cue, index }
    drag = null;
  const lane = make('select', { id: 'lane-target' });
  lane.setAttribute('aria-label', 'Automation lane');
  const addPoint = button('Add a point', 'At the playhead, with the value the control has now', 'secondary');
  addPoint.id = 'lane-add';
  const addMarker = button('Add a marker', 'At the playhead. You can also double-click the ruler.', 'secondary');
  addMarker.id = 'marker-add';
  const editor = make('span', { className: 'lane-editor' });
  editor.id = 'lane-editor';
  host.append(make('label', {}, 'Automate ', lane), addPoint, addMarker, editor);

  const layout = () => layoutLanes(cues());
  const pointsOf = () => (target && layout().lanes.get(target)) || [];
  const strip = (p) => ({ t: p.t, v: p.v, ...(p.ease && { ease: p.ease }) });
  const range = () => TARGET.get(target);
  const yOf = (v, top, t = range()) => top + PAD + (1 - (v - t.min) / (t.max - t.min)) * (LANE_HEIGHT - 2 * PAD);
  const valueAt = (y, top) => {
    const t = range();
    return t.min + Math.min(1, Math.max(0, 1 - (y - top - PAD) / (LANE_HEIGHT - 2 * PAD))) * (t.max - t.min);
  };

  function save(points, keep = []) {
    try {
      writeLane(cues(), target, points);
    } catch (e) {
      notify(e.message);
      return false;
    }
    const now = pointsOf();
    picked = new Set(keep.map((p) => now.findIndex((q) => Math.abs(q.t - p.t) < 0.002 && Math.abs(q.v - p.v) < 0.002)).filter((i) => i >= 0));
    return true;
  }
  function commit() {
    changed();
    render();
  }
  function fill() {
    const used = layout().lanes;
    lane.replaceChildren(new Option('nothing', ''), ...LANE_TARGETS.map(([id, name]) => new Option((used.has(id) ? '● ' : '') + name, id)));
    lane.value = target;
  }
  lane.onchange = () => {
    target = lane.value;
    picked = new Set();
    mark = null;
    render();
  };
  addPoint.onclick = () => {
    if (!cues().length) return notify('Add a cue first.');
    if (!target) return notify('Choose a control to automate first.');
    const p = { t: playhead(), v: liveValue(target) };
    if (save([...pointsOf().map(strip).filter((q) => Math.abs(q.t - p.t) > 0.01), p], [p])) commit();
  };
  function putMark(t) {
    if (!cues().length) return notify('Add a cue first.');
    try {
      mark = addMark(cues(), t, { name: 'Marker ' + (layout().marks.length + 1) });
      picked = new Set();
      commit();
      editor.querySelector('input')?.focus();
    } catch (e) {
      notify(e.message);
    }
  }
  addMarker.onclick = () => putMark(playhead());

  const number = (label, value, step, set) => {
    const input = make('input', { type: 'number', step, value: Math.round(value * 1000) / 1000 });
    input.onchange = () => Number.isFinite(input.valueAsNumber) && set(input.valueAsNumber);
    return make('label', {}, label + ' ', input);
  };
  const choice = (label, list, value, set) => {
    const pick = make('select');
    for (const [id, name] of list) pick.append(new Option(name, id));
    pick.value = value;
    pick.onchange = () => set(pick.value);
    return make('label', {}, label + ' ', pick);
  };
  const act = (text, run) => {
    const b = button(text);
    b.onclick = run;
    return b;
  };
  function drawEditor() {
    if (mark) {
      const all = layout().marks;
      const m = cues()[mark.cue]?.marks?.[mark.index];
      const shown = all.find((x) => x.cue === mark.cue && x.index === mark.index);
      if (!m || !shown) {
        mark = null;
        return drawEditor();
      }
      const name = make('input', { type: 'text', value: m.name, maxLength: 72 });
      name.setAttribute('aria-label', 'Marker name');
      name.onchange = () => {
        const old = m.name;
        m.name = name.value.trim();
        // Jumps to this marker follow its new name.
        if (old) for (const c of cues()) for (const x of c.marks || []) if (x.action === 'jump' && x.to === old) x.to = m.name;
        commit();
      };
      const parts = [
        make('label', {}, 'Marker ', name),
        number('at', shown.t, 0.1, (t) => {
          removeMark(cues(), mark);
          mark = addMark(cues(), Math.max(0, t), m);
          commit();
        }),
        choice('then', MARK_ACTIONS, m.action || '', (v) => {
          if (v) m.action = v;
          else delete m.action;
          delete m.to;
          delete m.times;
          commit();
        }),
      ];
      if (m.action === 'jump') {
        const names = [...new Set(all.map((x) => x.name).filter(Boolean))].map((n) => [n, n]);
        parts.push(
          choice('to', [['', 'Choose…'], ...names], m.to || '', (v) => {
            m.to = v;
            commit();
          }),
          number('times (0 is always)', m.times || 0, 1, (n) => {
            if (n >= 1 && n <= 999) m.times = Math.round(n);
            else delete m.times;
            commit();
          }),
        );
      }
      parts.push(
        act('Delete marker', () => {
          removeMark(cues(), mark);
          mark = null;
          commit();
        }),
      );
      return editor.replaceChildren(...parts);
    }
    const points = pointsOf();
    const sel = points.filter((_, i) => picked.has(i));
    if (!target) return editor.replaceChildren();
    if (!sel.length)
      return editor.replaceChildren(make('span', { className: 'ct-hint', textContent: 'Click the lane to add a point, drag to move it, shift-drag to select several.' }));
    const rest = points.filter((_, i) => !picked.has(i)).map(strip);
    const swap = (next) => save([...rest, ...next], next) && commit();
    const first = sel[0];
    const parts =
      sel.length === 1
        ? [
            number('Time', first.t, 0.1, (t) => swap([{ ...strip(first), t: Math.max(0, t) }])),
            number('Value', first.v, (range().max - range().min) / 100, (v) => swap([{ ...strip(first), v: Math.min(range().max, Math.max(range().min, v)) }])),
          ]
        : [
            make('span', { textContent: sel.length + ' points' }),
            ...[['Stronger', 'louder'], ['Weaker', 'softer'], ['Upside down', 'flip'], ['Backwards', 'reverse']].map(([text, shape]) => act(text, () => swap(reshape(sel.map(strip), shape, target)))),
            act('Repeat after', () => {
              const length = sel.at(-1).t - sel[0].t;
              const gap = sel.length > 1 ? length / (sel.length - 1) : 1;
              const copy = sel.map((p) => ({ ...strip(p), t: p.t + length + gap }));
              if (save([...points.map(strip), ...copy], copy)) commit();
            }),
          ];
    parts.push(
      choice('To the next', LANE_EASES, first.ease || 'linear', (ease) => swap(sel.map((p) => ({ t: p.t, v: p.v, ...(ease !== 'linear' && { ease }) })))),
      act(sel.length === 1 ? 'Delete point' : 'Delete points', removePicked),
    );
    editor.replaceChildren(...parts);
  }
  function removePicked() {
    if (save(pointsOf().filter((_, i) => !picked.has(i)).map(strip))) commit();
  }
  function render() {
    fill();
    drawEditor();
  }
  const snap = (t, k, alt) => {
    if (alt) return Math.max(0, t);
    let best = t,
      gap = 6 / k;
    for (const s of snapTimes()) if (Math.abs(s - t) < gap) [best, gap] = [s, Math.abs(s - t)];
    return Math.max(0, best);
  };
  const near = (x, y, k, top) => pointsOf().findIndex((p) => Math.hypot(p.t * k - x, yOf(p.v, top) - y) < 9);

  render();
  return {
    render,
    get height() {
      return target ? LANE_HEIGHT : 0;
    },
    draw(g, { left, view, k, top, colors }) {
      const { lanes, marks } = layout();
      if (target) {
        g.fillStyle = colors.line;
        g.fillRect(left, top, view, 1);
        const curve = (points, t, style, width) => {
          if (!points?.length) return;
          g.strokeStyle = style;
          g.lineWidth = width;
          g.beginPath();
          for (let x = Math.floor(left); x <= left + view; x += 2) g.lineTo(x, yOf(laneValue(points, x / k), top, t));
          g.stroke();
          g.lineWidth = 1;
        };
        for (const [id, points] of lanes) if (id !== target) curve(points, TARGET.get(id), colors.line, 1);
        const points = lanes.get(target) || [];
        curve(points, range(), colors.accent, 1.5);
        points.forEach((p, i) => {
          g.fillStyle = picked.has(i) ? colors.ink : colors.accent;
          g.beginPath();
          g.arc(p.t * k, yOf(p.v, top), picked.has(i) ? 5 : 3.5, 0, 7);
          g.fill();
        });
        g.fillStyle = colors.muted;
        g.fillText(range().label, left + 4, top + 12);
        if (drag?.box) {
          g.strokeStyle = colors.ink;
          g.strokeRect(Math.min(drag.x, drag.box) + 0.5, top + 1, Math.abs(drag.box - drag.x), LANE_HEIGHT - 2);
        }
      }
      for (const m of marks) {
        const x = m.t * k;
        if (x < left - 120 || x > left + view) continue;
        const on = mark && m.cue === mark.cue && m.index === mark.index;
        g.fillStyle = m.action ? '#7fb8d6' : '#a6c7a5';
        g.fillRect(x, 10, 1, 40);
        g.beginPath();
        g.moveTo(x, 10);
        g.lineTo(x + 9, 14);
        g.lineTo(x, 18);
        g.fill();
        if (on) {
          g.strokeStyle = colors.ink;
          g.stroke();
        }
        g.fillText(({ hold: '⏸ ', jump: '↪ ', stop: '■ ' }[m.action] || '') + m.name, x + 3, 60);
      }
    },
    // Pointer handling. x and y are in timeline pixels; each returns true when it used the event.
    down(e, { x, y, k, top }) {
      const m = layout().marks.find((q) => x >= q.t * k - 3 && x <= q.t * k + 10 && y >= 8 && y <= 20);
      if (m) {
        mark = { cue: m.cue, index: m.index };
        picked = new Set();
        drag = { mark: true, x, moved: false, was: { ...cues()[m.cue].marks[m.index] }, t: m.t };
        drawEditor();
        return true;
      }
      if (!target || y < top) return false;
      mark = null;
      const i = near(x, y, k, top);
      if (e.shiftKey && i < 0) {
        drag = { x, box: x, k };
        return true;
      }
      if (i < 0) {
        const p = { t: Math.round(snap(x / k, k, e.altKey) * 1000) / 1000, v: Math.round(valueAt(y, top) * 1000) / 1000 };
        const at = cueAtTime(cues(), p.t);
        if (!at) return true;
        if (!save([...pointsOf().map(strip), p], [p])) return true;
        drag = { x, y, moved: true };
      } else {
        if (e.shiftKey) {
          if (picked.has(i)) picked.delete(i);
          else picked.add(i);
          drawEditor();
          return true;
        }
        if (!picked.has(i)) picked = new Set([i]);
        drag = { x, y, moved: false };
      }
      const all = pointsOf();
      drag.points = all.filter((_, j) => picked.has(j)).map(strip);
      drag.rest = all.filter((_, j) => !picked.has(j)).map(strip);
      drawEditor();
      return true;
    },
    move(e, { x, y, k, top }) {
      if (!drag) return false;
      if (drag.box !== undefined) {
        drag.box = x;
        drag.k = k;
        return true;
      }
      if (!drag.moved && Math.abs(x - drag.x) < 3 && Math.abs(y - (drag.y ?? y)) < 3) return true;
      drag.moved = true;
      if (drag.mark) {
        removeMark(cues(), mark);
        mark = addMark(cues(), snap(drag.t + (x - drag.x) / k, k, e.altKey), drag.was);
        return true;
      }
      const first = drag.points[0];
      let dt = snap(first.t + (x - drag.x) / k, k, e.altKey) - first.t;
      dt = Math.max(dt, -first.t);
      const dv = valueAt(y, top) - valueAt(drag.y, top);
      const { min, max } = range();
      const next = drag.points.map((p) => ({ ...p, t: Math.round((p.t + dt) * 1000) / 1000, v: Math.round(Math.min(max, Math.max(min, p.v + dv)) * 1000) / 1000 }));
      save([...drag.rest, ...next], next);
      return true;
    },
    up() {
      if (!drag) return false;
      const was = drag;
      drag = null;
      if (was.box !== undefined) {
        const [a, b] = [Math.min(was.x, was.box), Math.max(was.x, was.box)];
        const k = was.k;
        picked = new Set(pointsOf().flatMap((p, i) => (p.t * k >= a && p.t * k <= b ? [i] : [])));
        drawEditor();
      } else if (was.moved) commit();
      return true;
    },
    key(e) {
      if (!['Delete', 'Backspace'].includes(e.key)) return false;
      if (mark) {
        removeMark(cues(), mark);
        mark = null;
        commit();
      } else if (picked.size) removePicked();
      else return false;
      return true;
    },
    putMark,
    mark: (t, name) => addMark(cues(), t, { name }),
  };
}
