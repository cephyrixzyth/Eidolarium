// AI pictures: prompts saved with the show that ask an image model for a picture
// by hand, from a cue, every few bars or when the music changes, and a layer that
// fades and drifts from one picture to the next. The panel is at the bottom; the
// rest is pure.
export const MAX_PROMPTS = 24;
export const WHEN = [
  ['hand', 'By hand or from a cue'],
  ['bars', 'Every few bars'],
  ['section', 'When the music changes section'],
  ['drop', 'On a drop'],
  ['build', 'When a build-up starts'],
];
export const BLENDS = [
  ['source-over', 'Normal'],
  ['screen', 'Screen'],
  ['lighter', 'Add'],
  ['multiply', 'Multiply'],
  ['overlay', 'Overlay'],
  ['difference', 'Difference'],
];
export const MOVES = [
  ['none', 'Still'],
  ['in', 'Push in'],
  ['out', 'Pull out'],
  ['left', 'Pan left'],
  ['right', 'Pan right'],
  ['roll', 'Slow roll'],
];
const DEFAULTS = { style: '', avoid: '', from: 'nothing', change: 0.6, opacity: 1, blend: 'source-over', move: 'in', fade: 2 };
const ID = /^p[a-z0-9]{6,16}$/;
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const oneOf = (list, v, d) => (list.some(([k]) => k === v) ? v : d);
export const newPrompt = (n = 1) => ({ id: 'p' + Math.random().toString(36).slice(2, 12).padEnd(8, '0'), name: 'Prompt ' + n, text: '', when: 'hand' });

export function validateAiPictures(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  return {
    style: str(r.style, 1000),
    avoid: str(r.avoid, 1000),
    from: r.from === 'program' ? 'program' : 'nothing',
    change: num(r.change, 0, 1, DEFAULTS.change),
    opacity: num(r.opacity, 0, 1, DEFAULTS.opacity),
    blend: oneOf(BLENDS, r.blend, DEFAULTS.blend),
    move: oneOf(MOVES, r.move, DEFAULTS.move),
    fade: num(r.fade, 0, 30, DEFAULTS.fade),
    prompts: (Array.isArray(r.prompts) ? r.prompts : []).slice(0, MAX_PROMPTS).flatMap((p) => {
      if (!p || !ID.test(p.id) || seen.has(p.id)) return [];
      seen.add(p.id);
      const out = { id: p.id, name: str(p.name, 40).trim() || 'Prompt', text: str(p.text, 4000), when: oneOf(WHEN, p.when, 'hand') };
      if (out.when === 'bars') out.bars = Math.round(num(p.bars, 1, 256, 16));
      return [out];
    }),
  };
}
/** Whether a show has anything here worth saving. */
export const usesAiPictures = (s) => s.prompts.length > 0 || Object.entries(DEFAULTS).some(([k, v]) => s[k] !== v);

/** Chooses what to ask for: each line of a prompt is one picture, in turn. */
export function createPromptTurns() {
  const next = new Map();
  return {
    take(prompt, style = '', words = {}) {
      const lines = prompt.text.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return '';
      const k = next.get(prompt.id) ?? 0;
      next.set(prompt.id, k + 1);
      const line = lines[k % lines.length].replace(/\{(\w+)\}/g, (all, key) => (Object.hasOwn(words, key) ? String(words[key]) : all));
      return style.trim() ? line + ', ' + style.trim() : line;
    },
  };
}
/** The prompts that are due for the events of one moment (see createEventFinder). */
export function duePrompts(prompts, events) {
  return prompts.filter((p) =>
    events.some((e) => (p.when === 'bars' ? e.event === 'bar' && e.value % p.bars === 0 : p.when !== 'hand' && e.event === p.when)),
  );
}

/** Keeps to the hourly limit and adds up what was spent. */
export function createSpend({ now = () => Date.now() } = {}) {
  let made = [],
    count = 0,
    cost = 0;
  return {
    /** '' when another picture may be asked for, or why not. */
    check(limit) {
      made = made.filter((t) => t > now() - 3600_000);
      return limit > 0 && made.length >= limit ? 'The limit of ' + limit + ' AI pictures an hour is reached (Settings, AI pictures).' : '';
    },
    add(price) {
      made.push(now());
      count++;
      cost += price;
    },
    text: (price) => count + (count === 1 ? ' picture' : ' pictures') + ' made since the page opened' + (price > 0 || cost > 0 ? ', about ' + cost.toFixed(2) + ' spent' : ''),
  };
}

/** Where a picture of pw×ph lies on w×h after `age` seconds of its camera move. */
export function placePicture(pw, ph, w, h, move, age, id = 0) {
  const cover = Math.max(w / pw, h / ph);
  // A move slows down but never stops or runs out of picture.
  const t = 1 - Math.exp(-age / 40);
  const zoom = { none: 1, in: 1 + 0.35 * t, out: 1.35 - 0.35 * t, left: 1.2, right: 1.2, roll: 1.25 }[move] ?? 1;
  const dw = pw * cover * zoom,
    dh = ph * cover * zoom,
    slack = dw - w;
  const x = move === 'left' ? -slack * t : move === 'right' ? -slack * (1 - t) : -slack / 2;
  return { x, y: (h - dh) / 2, w: dw, h: dh, turn: move === 'roll' ? (id % 2 ? -1 : 1) * 0.06 * t : 0 };
}

/** Draws the current picture, fading from the one before. */
export function createPicturePainter() {
  let list = []; // { image, since, id }, oldest first
  let id = 0,
    leaving = null;
  const size = (p) => [p.image.width, p.image.height];
  return {
    show(image, now) {
      list.push({ image, since: now, id: id++ });
      leaving = null;
    },
    clear(now) {
      if (list.length && leaving === null) leaving = now;
    },
    get shown() {
      return list.length > 0 && leaving === null;
    },
    /** True while something is on screen, so the picture keeps being drawn. */
    paint(ctx, w, h, s, now) {
      if (!list.length) return false;
      const fade = Math.max(0.001, s.fade) * 1000;
      const out = leaving === null ? 1 : 1 - (now - leaving) / fade;
      const full = list.findLastIndex((p) => now - p.since >= fade);
      for (const p of list.splice(0, Math.max(0, full))) p.image.close?.();
      if (out <= 0) {
        for (const p of list) p.image.close?.();
        list = [];
        leaving = null;
        return true;
      }
      ctx.save();
      ctx.globalCompositeOperation = s.blend;
      list.forEach((p, k) => {
        const [pw, ph] = size(p);
        const at = placePicture(pw, ph, w, h, s.move, (now - p.since) / 1000, p.id);
        const isIn = Math.min(1, (now - p.since) / fade);
        // With Normal the new picture covers the old one; other blends cross over.
        const under = s.blend !== 'source-over' && list[k + 1] ? 1 - Math.min(1, (now - list[k + 1].since) / fade) : 1;
        ctx.globalAlpha = Math.max(0, s.opacity * isIn * under * out);
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(at.turn);
        ctx.drawImage(p.image, at.x - w / 2, at.y - h / 2, at.w, at.h);
        ctx.restore();
      });
      ctx.restore();
      return true;
    },
  };
}

/**
 * Runs the prompts. ask(prompt text) resolves to a Blob; one request runs at a
 * time and only the newest one waits, so a slow model never falls behind.
 */
export function createAiPictures({ get, ask, allowed, decode = (blob) => createImageBitmap(blob), words = () => ({}), notify = () => {}, onChange = () => {}, now = () => performance.now(), keep = 12 }) {
  const painter = createPicturePainter(),
    turns = createPromptTurns();
  let armed = false,
    busy = '',
    waiting = null,
    stopped = 0;
  const made = []; // { id, text, blob }, newest first
  let serial = 0;
  async function put(item) {
    painter.show(await decode(item.blob), now());
    onChange();
  }
  async function make(text) {
    if (!text) return notify('This prompt is empty.');
    if (busy) {
      waiting = text;
      onChange();
      return;
    }
    const why = allowed();
    if (why) return notify(why);
    busy = text;
    const mine = stopped;
    onChange();
    try {
      const blob = await ask(text);
      const item = { id: ++serial, text, blob };
      made.unshift(item);
      made.length = Math.min(made.length, keep);
      if (mine === stopped) await put(item);
    } catch (e) {
      // A server that is down would fail again at every bar.
      if (mine === stopped) waiting = null;
      if (armed) armed = false;
      notify('AI picture: ' + e.message);
    } finally {
      busy = '';
      const next = waiting;
      waiting = null;
      onChange();
      if (next) make(next);
    }
  }
  const run = (prompt) => make(turns.take(prompt, get().style, words()));
  return {
    painter,
    made,
    make: (text) => make(get().style.trim() && text.trim() ? text.trim() + ', ' + get().style.trim() : text.trim()),
    run,
    /** From a cue: by name, or off. Returns an error text or ''. */
    cue(name) {
      if (/^off$/i.test(name)) {
        this.clear();
        return '';
      }
      const p = get().prompts.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!p) return 'There is no AI picture prompt called ' + name + '.';
      run(p);
      return '';
    },
    put,
    clear() {
      stopped++;
      waiting = null;
      painter.clear(now());
      onChange();
    },
    events(events) {
      if (!armed || !events.length) return;
      const due = duePrompts(get().prompts, events);
      if (due.length) run(due.at(-1));
    },
    get armed() {
      return armed;
    },
    set armed(on) {
      armed = on;
      if (!on) waiting = null;
      onChange();
    },
    get status() {
      return { busy, waiting };
    },
  };
}

// ── Panel ─────────────────────────────────────────────────────────────────
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

export function mountAiPictures({ host, pictures, get, change, spendText, ready, toClip, notify }) {
  const now = el('input', { type: 'text', id: 'ai-picture-now', maxLength: 1000, placeholder: 'Describe a picture', ariaLabel: 'Picture to make now' });
  const go = el('button', { type: 'submit', className: 'primary', textContent: 'Make' });
  const off = el('button', { type: 'button', className: 'secondary', textContent: 'Clear picture' });
  const arm = el('button', { type: 'button', className: 'secondary', id: 'ai-picture-arm', textContent: 'Follow the music' });
  arm.title = 'Lets the prompts below make pictures by themselves. Always off when a show opens.';
  const add = el('button', { type: 'button', className: 'secondary', textContent: 'Add prompt' });
  const status = el('p', { className: 'notes-empty' });
  status.setAttribute('role', 'status');
  const strip = el('div', { className: 'overlay-images', id: 'ai-picture-list' });
  const look = el('div', { className: 'overlay-edit' });
  const list = el('div', { className: 'seq-tracks', id: 'ai-prompt-list' });
  const form = el('form', { className: 'media-search-form' }, now, go, off);
  host.append(
    el('section', { className: 'panel seq-panel', id: 'ai-pictures-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'AI pictures' }), el('div', { className: 'seq-tools' }, arm, add)),
      el('p', { className: 'notes-empty', textContent: 'Pictures from the image model set under Settings, AI pictures, laid over the running look. A cue can start a prompt with the message: picture and the prompt’s name, or picture off.' }),
      form, status, strip, look, list),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    if (now.value.trim()) pictures.make(now.value);
  };
  off.onclick = () => pictures.clear();
  arm.onclick = () => {
    const why = ready();
    if (why && !pictures.armed) return notify(why);
    pictures.armed = !pictures.armed;
  };
  add.onclick = () => {
    const s = get();
    if (s.prompts.length >= MAX_PROMPTS) return notify('A show holds ' + MAX_PROMPTS + ' prompts.');
    change({ ...s, prompts: [...s.prompts, newPrompt(s.prompts.length + 1)] });
    render();
  };
  const set = (patch) => change({ ...get(), ...patch });
  const urls = new Map(); // made item -> object URL
  function sync() {
    const { busy, waiting } = pictures.status;
    arm.setAttribute('aria-pressed', String(pictures.armed));
    status.textContent = busy ? 'Making: ' + busy.slice(0, 120) + (waiting ? ' (one more is waiting)' : '') : spendText();
    for (const [item, url] of urls)
      if (!pictures.made.includes(item)) {
        URL.revokeObjectURL(url);
        urls.delete(item);
      }
    strip.replaceChildren(
      ...pictures.made.map((item) => {
        if (!urls.has(item)) urls.set(item, URL.createObjectURL(item.blob));
        const show = el('button', { type: 'button', className: 'secondary', title: item.text, ariaLabel: 'Show again: ' + item.text }, el('img', { src: urls.get(item), alt: '' }), ' Show');
        show.onclick = () => pictures.put(item).catch((e) => notify(e.message));
        const clip = el('button', { type: 'button', className: 'secondary', textContent: 'To a clip slot', ariaLabel: 'Keep in a clip slot: ' + item.text });
        clip.onclick = async () => {
          clip.disabled = true;
          await toClip(item).catch((e) => notify(e.message));
          clip.disabled = false;
        };
        return el('div', {}, show, clip);
      }),
    );
  }
  const choice = (label, options, value, use) => {
    const s = el('select');
    s.append(...options.map(([v, l]) => new Option(l, v)));
    s.value = value;
    s.onchange = () => use(s.value);
    return field(label, s);
  };
  const number = (label, value, min, max, step, use) => {
    const i = el('input', { type: 'number', min, max, step, value });
    i.onchange = () => i.value !== '' && i.checkValidity() && use(i.valueAsNumber);
    return field(label, i);
  };
  const text = (label, value, max, use, rows = 0) => {
    const i = el(rows ? 'textarea' : 'input', { value, maxLength: max, ...(rows && { rows }) });
    i.oninput = () => use(i.value);
    return field(label, i);
  };
  function render() {
    const s = get();
    look.replaceChildren(
      text('Style for every picture', s.style, 1000, (style) => set({ style })),
      text('Avoid', s.avoid, 1000, (avoid) => set({ avoid })),
      choice('Start from', [['nothing', 'Nothing'], ['program', 'The picture on screen (WebUI servers)']], s.from, (from) => (set({ from }), render())),
      ...(s.from === 'program' ? [number('How much to change %', Math.round(s.change * 100), 0, 100, 5, (v) => set({ change: v / 100 }))] : []),
      number('Opacity %', Math.round(s.opacity * 100), 0, 100, 1, (v) => set({ opacity: v / 100 })),
      choice('Blend', BLENDS, s.blend, (blend) => set({ blend })),
      choice('Camera', MOVES, s.move, (move) => set({ move })),
      number('Fade, s', s.fade, 0, 30, 0.1, (fade) => set({ fade })),
    );
    const edit = (id, patch) => set({ prompts: get().prompts.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
    list.replaceChildren(
      ...s.prompts.map((p) => {
        const run = el('button', { type: 'button', className: 'secondary', textContent: 'Make', ariaLabel: 'Make ' + p.name });
        run.onclick = () => pictures.run(get().prompts.find((x) => x.id === p.id));
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', ariaLabel: 'Remove ' + p.name });
        remove.onclick = () => {
          set({ prompts: get().prompts.filter((x) => x.id !== p.id) });
          render();
        };
        return el('div', { className: 'overlay-edit' },
          text('Name', p.name, 40, (name) => edit(p.id, { name })),
          text('Prompts, one per line, used in turn', p.text, 4000, (t) => edit(p.id, { text: t }), 3),
          choice('When', WHEN, p.when, (when) => {
            edit(p.id, { when, ...(when === 'bars' && { bars: p.bars ?? 16 }) });
            render();
          }),
          ...(p.when === 'bars' ? [number('Bars', p.bars, 1, 256, 1, (bars) => edit(p.id, { bars }))] : []),
          run, remove);
      }),
    );
    sync();
  }
  render();
  return { render, sync };
}
