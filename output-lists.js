// A playlist of its own for each output: a projector or screen steps through
// the scenes of one playlist at its own pace, while the others follow the
// program. A cue that names the output still decides, until a cue lets it go.
import { TRANSITIONS } from './cue-timing.js';
import { MAX_OUTPUTS } from './cue-outputs.js';

export const POOLS = [
  ['rated', 'Rated 3 stars and up'],
  ['top', '5-star scenes'],
  ['all', 'Every scene of the show'],
];
export const UNITS = [
  ['s', 'seconds'],
  ['beats', 'beats'],
];
export const ORDERS = [
  ['order', 'In order'],
  ['shuffle', 'Shuffled'],
];
const ID = /^[\w:.-]{1,120}$/;
const has = (list, v) => list.some(([k]) => k === v);
const known = (id) => has(TRANSITIONS, id) || (typeof id === 'string' && /^gl:[\w-]{1,60}$/.test(id));

/** The `outputLists` field of a show, cleaned; what makes no sense is left out. */
export function validateOutputLists(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).flatMap((o) => {
    if (!o || !Number.isInteger(o.n) || o.n < 0 || o.n >= MAX_OUTPUTS || seen.has(o.n)) return [];
    const from = has(POOLS, o.from) ? o.from : 'playlist',
      name = typeof o.name === 'string' ? o.name.trim().slice(0, 40) : '';
    if (from === 'playlist' && !name) return [];
    seen.add(o.n);
    const out = {
      n: o.n,
      from,
      every: Number.isFinite(o.every) ? Math.min(3600, Math.max(1, Math.round(o.every * 10) / 10)) : 20,
      unit: has(UNITS, o.unit) ? o.unit : 's',
      order: has(ORDERS, o.order) ? o.order : 'order',
      fade: Number.isFinite(o.fade) ? Math.min(60, Math.max(0, Math.round(o.fade * 100) / 100)) : 2,
    };
    // Playlists stay on the computer they were made on, so the show carries the scenes too.
    if (from === 'playlist') Object.assign(out, { name, scenes: [...new Set((Array.isArray(o.scenes) ? o.scenes : []).filter((id) => ID.test(id)))].slice(0, 500) });
    if (known(o.transition) && o.transition !== 'fade') out.transition = o.transition;
    return [out];
  });
}

/** The next scene after `now`; `bag` holds what a shuffled list has yet to play. */
export function nextInList(ids, now, order, bag, random = Math.random) {
  if (!ids.length) return null;
  if (order !== 'shuffle') return ids[(ids.indexOf(now) + 1) % ids.length];
  const left = bag.filter((id) => ids.includes(id));
  bag.length = 0;
  bag.push(...(left.length ? left : ids));
  // A new round never starts with the scene that ended the last one.
  const from = bag.length > 1 ? bag.filter((id) => id !== now) : bag,
    pick = from[Math.min(from.length - 1, Math.floor(random() * from.length))];
  bag.splice(bag.indexOf(pick), 1);
  return pick;
}

/**
 * Steps the lists. ids(list): the scenes to choose from now. load(id): the
 * scene, or a promise of it. outputs: createOutputCues().
 */
export function createOutputLists({ outputs, ids, load, onError = () => {}, random = Math.random }) {
  const runs = new Map();
  async function step(run) {
    const { list } = run,
      pool = ids(list).filter((id) => !run.broken.has(id)),
      id = nextInList(pool, run.now, list.order, run.bag, random);
    if (!id || (id === run.now && outputs.listed(list.n))) return;
    run.busy = true;
    try {
      const scene = await load(id);
      if (!scene) throw new Error('the scene is no longer in this show');
      if (runs.get(list.n) !== run) return;
      outputs.step(list.n, scene, list.fade, run.list.transition);
      run.now = id;
      run.name = scene.name;
    } catch (e) {
      run.broken.add(id);
      run.wait = 0;
      onError(list.n, e);
    } finally {
      run.busy = false;
    }
  }
  return {
    set(lists) {
      for (const n of [...runs.keys()]) if (!lists.some((l) => l.n === n)) runs.delete(n);
      for (const list of lists) {
        const old = runs.get(list.n),
          same = old && old.list.from === list.from && old.list.name === list.name;
        if (same) Object.assign(old, { list, broken: new Set() });
        else runs.set(list.n, { list, now: null, wait: 0, mark: null, bag: [], broken: new Set(), busy: false });
      }
      outputs.follow(lists.map((l) => l.n));
      for (const [n, run] of runs) if (!outputs.listed(n)) run.wait = 0;
    },
    /** dt: seconds of show time since the last call. beat: where the tempo clock is. */
    tick(dt, beat) {
      for (const run of runs.values()) {
        const { list } = run;
        // While a cue has the output, the list waits.
        if (run.busy || !outputs.following(list.n)) continue;
        const mark = Math.floor(beat / list.every);
        run.wait -= dt;
        const due = !outputs.listed(list.n) ? run.wait <= 0 : list.unit === 'beats' ? dt > 0 && mark !== run.mark : run.wait <= 0;
        if (!due) continue;
        run.mark = mark;
        run.wait = list.unit === 'beats' ? 1 : list.every;
        void step(run);
      }
    },
    skip(n) {
      const run = runs.get(n);
      if (run && !run.busy && outputs.following(n)) {
        run.wait = run.list.every;
        void step(run);
      }
    },
    /** The name of the scene that output n is at. */
    now: (n) => runs.get(n)?.name || '',
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
/** The card on the Projection page. playlists(): [[name, how many scenes]]. */
export function mountOutputLists({ host, getLists, change, playlists, scenesOf, now, skip }) {
  const root = el('details', { className: 'output-lists', id: 'output-lists' });
  const rows = el('div', { className: 'output-list-rows' }),
    add = el('button', { type: 'button', className: 'secondary', textContent: 'Give an output a playlist' });
  add.dataset.ol = 'add';
  root.append(
    el('summary', { textContent: 'Playlists for single outputs' }),
    el('p', { className: 'hint', textContent: 'An output with a playlist steps through its scenes by itself, while the other outputs follow the program. Make playlists in the scene library on the Live stage. A cue that names the output comes first.' }),
    rows,
    add,
  );
  host.append(root);
  const patch = (n, values) => change(getLists().map((l) => (l.n === n ? { ...l, ...values } : l)));
  const select = (options, value, label, set) => {
    const s = el('select');
    s.append(...options.map(([v, l]) => new Option(l, v)));
    s.value = value;
    s.setAttribute('aria-label', label);
    s.onchange = () => set(s.value);
    return s;
  };
  const number = (value, min, max, step, label, set) => {
    const i = el('input', { type: 'number', min, max, step, value });
    i.setAttribute('aria-label', label);
    i.onchange = () => {
      const v = Number(i.value);
      if (i.value !== '' && v >= min && v <= max) set(v);
      else i.value = value;
    };
    return i;
  };
  const field = (label, ...kids) => el('span', { className: 'output-list-field' }, el('span', { textContent: label }), ...kids);
  function render() {
    const lists = getLists(),
      made = playlists();
    rows.replaceChildren(
      ...lists.map((l) => {
        const name = 'Output ' + (l.n + 1) + ' ';
        const own = l.from === 'playlist' && !made.some(([m]) => m === l.name) ? [['playlist:' + l.name, l.name + ' (' + l.scenes.length + ')']] : [];
        const row = el('div', { className: 'output-list' });
        row.dataset.output = l.n;
        const free = Array.from({ length: MAX_OUTPUTS }, (_, n) => n).filter((n) => n === l.n || !lists.some((o) => o.n === n));
        const nowLine = el('small', { className: 'output-list-now' });
        nowLine.dataset.now = l.n;
        const next = el('button', { type: 'button', className: 'text-button', textContent: 'Next scene', onclick: () => skip(l.n) }),
          remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', onclick: () => change(getLists().filter((o) => o.n !== l.n)) });
        next.setAttribute('aria-label', name + 'next scene');
        remove.setAttribute('aria-label', name + 'remove its playlist');
        row.append(
          select(free.map((n) => [String(n), 'Output ' + (n + 1)]), String(l.n), name + 'number', (v) => patch(l.n, { n: Number(v) })),
          field(
            'plays',
            select([...made.map(([m, count]) => ['playlist:' + m, m + ' (' + count + ')']), ...own, ...POOLS], l.from === 'playlist' ? 'playlist:' + l.name : l.from, name + 'playlist', (v) => {
              if (v.startsWith('playlist:')) patch(l.n, { from: 'playlist', name: v.slice(9), scenes: scenesOf(v.slice(9)) });
              else patch(l.n, { from: v, name: undefined, scenes: undefined });
            }),
          ),
          select(ORDERS, l.order, name + 'order', (v) => patch(l.n, { order: v })),
          field('every', number(l.every, 1, 3600, 1, name + 'change every', (v) => patch(l.n, { every: v })), select(UNITS, l.unit, name + 'seconds or beats', (v) => patch(l.n, { unit: v }))),
          field('fade', number(l.fade, 0, 60, 0.1, name + 'fade in seconds', (v) => patch(l.n, { fade: v })), 's'),
          select([...TRANSITIONS, ...(l.transition && !has(TRANSITIONS, l.transition) ? [[l.transition, l.transition.replace('gl:', '')]] : [])], l.transition || 'fade', name + 'transition', (v) => patch(l.n, { transition: v })),
          next,
          remove,
          nowLine,
        );
        return row;
      }),
    );
    add.hidden = lists.length >= MAX_OUTPUTS;
    showNow();
  }
  function showNow() {
    if (!root.open) return;
    for (const line of rows.querySelectorAll('[data-now]')) {
      const { name, waiting } = now(Number(line.dataset.now)),
        text = waiting ? 'A cue has this output now.' : name ? 'Now: ' + name : 'No scenes to play yet.';
      if (line.textContent !== text) line.textContent = text;
    }
  }
  add.onclick = () => {
    const lists = getLists(),
      n = Array.from({ length: MAX_OUTPUTS }, (_, k) => k).find((k) => !lists.some((l) => l.n === k)),
      first = playlists()[0]?.[0];
    change([...lists, { n, ...(first ? { from: 'playlist', name: first, scenes: scenesOf(first) } : { from: 'all' }) }]);
  };
  root.ontoggle = showNow;
  render();
  return { render, showNow };
}
