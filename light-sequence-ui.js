// "Light sequences" under the lights: load .fseq files, say where their channels go, play
// them, and see them. The files are kept in this browser.
import { MAX_UNIVERSES, OPTIONS_KEY, cleanOptions, createSequencePlayer, openSequence, readOrder } from './light-sequence.js';
import { createSongStore } from './song-ear-ui.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const button = (text, props = {}) => el('button', { type: 'button', className: 'secondary', textContent: text, ...props });
const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

export function mountLightSequences(host, { notify, protocol }) {
  const store = createSongStore('eidolarium-light-sequences');
  let files = [], // { id, title, file }
    options = null,
    current = null, // the file that plays
    turn = 0;
  try {
    options = JSON.parse(localStorage.getItem(OPTIONS_KEY));
  } catch {}
  // Controllers that take plain pixel streams count from universe 0, sACN from 1.
  options = cleanOptions(options || { universe: protocol() === 'sacn' ? 1 : 0, size: protocol() === 'ddp' ? 510 : 512 });
  const player = createSequencePlayer({ onEnd: () => ((current = null), render()) });
  player.options = options;

  const pick = el('input', { type: 'file', accept: '.fseq', multiple: true, hidden: true, id: 'light-sequence-file' }),
    load = button('Load light sequences (.fseq)', { id: 'light-sequence-load' }),
    list = el('div', { className: 'cx-list', id: 'light-sequence-list' }),
    where = el('p', { className: 'cx-note', id: 'light-sequence-where' }),
    view = el('canvas', { width: 320, height: 80, className: 'cx-monitor', id: 'light-sequence-view', hidden: true }),
    number = (key, min, max) => el('input', { type: 'number', min, max, step: 1, value: options[key], id: 'light-sequence-' + key, onchange: (e) => change(key, e.target) }),
    check = (key) => el('input', { type: 'checkbox', checked: options[key], id: 'light-sequence-' + key, onchange: (e) => change(key, e.target) });
  view.style.imageRendering = 'pixelated';
  view.setAttribute('role', 'img');
  view.setAttribute('aria-label', 'The channels of the sequence as coloured pixels');
  where.setAttribute('role', 'status');
  load.onclick = () => pick.click();
  const box = el(
    'details',
    { id: 'light-sequences', className: 'cx-extra' },
    el('summary', { textContent: 'Light sequences' }),
    el('p', { className: 'cx-note', textContent: 'Finished light shows from a sequencing program such as xLights, saved as .fseq, played over or beside the lights of the studio. A cue starts one with the message: sequence and its name.' }),
    el('div', { className: 'cx-toolbar' }, load, pick),
    list,
    el(
      'div',
      { className: 'cx-fixture-grid' },
      field('First universe', number('universe', 0, 63999)),
      field('Channels in each universe', number('size', 3, 512)),
      field('Leave out the first channels', number('skip', 0, 16777215)),
      field('Lights ahead of the sound (ms)', number('offset', -10000, 10000)),
      field('Instead of the studio’s own colours', check('instead')),
      field('Again and again', check('repeat')),
    ),
    where,
    view,
  );
  host.append(box);

  function change(key, input) {
    options = cleanOptions({ ...options, [key]: input.type === 'checkbox' ? input.checked : input.valueAsNumber });
    if (input.type === 'checkbox') input.checked = options[key];
    else input.value = options[key];
    player.options = options;
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
    } catch {
      notify('Local storage is full, so this was not saved.');
    }
    describe();
  }
  function describe() {
    const s = player.show;
    if (!s) return (where.textContent = '');
    const top = Math.max(...s.spans.map((p) => p.start + p.length)) - options.skip,
      count = Math.max(0, Math.ceil(top / options.size)),
      last = options.universe + Math.min(count, MAX_UNIVERSES) - 1;
    where.textContent = !count
      ? 'Every channel is left out, so nothing is sent.'
      : `${s.channels} channels, ${Math.round(1000 / s.step)} pictures a second, on universe ${options.universe}${last > options.universe ? ' to ' + last : ''}.` +
        (count > MAX_UNIVERSES ? ` Only the first ${MAX_UNIVERSES} universes are sent.` : '') +
        (s.media ? ` Made for ${s.media}.` : '');
  }
  function render() {
    list.replaceChildren(
      ...files.map((f) => {
        const on = current === f,
          go = button(on ? 'Stop' : 'Play'),
          remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove' });
        go.setAttribute('aria-label', (on ? 'Stop ' : 'Play ') + f.title);
        remove.setAttribute('aria-label', 'Remove ' + f.title);
        go.onclick = async () => {
          const error = await order(on ? { off: true } : { name: f.title, from: 0 });
          if (error) notify(error);
        };
        remove.onclick = async () => {
          if (on) await order({ off: true });
          files = files.filter((x) => x !== f);
          render();
          await store.remove(f.id).catch((e) => notify(e.message));
        };
        return el('div', { className: 'cx-toolbar' }, go, el('span', { textContent: f.title }), el('span', { className: 'cx-note light-sequence-time' }), remove);
      }),
    );
    view.hidden = !current;
    describe();
  }
  async function order(o) {
    const mine = ++turn;
    if (o.off) {
      player.stop();
      current = null;
      render();
      return '';
    }
    const f = files.find((x) => x.title === o.name);
    try {
      const began = performance.now(),
        show = await openSequence(f.file, { onError: (e) => notify(f.title + ' could not be read to its end. ' + e.message) });
      if (o.from >= show.seconds) return f.title + ' lasts only ' + clock(show.seconds) + '.';
      await show.ready(Math.floor((o.from * 1000) / show.step));
      if (mine !== turn) return '';
      // Reading took a moment; the show began when it was asked for.
      player.start(show, began, o.from);
      current = f;
      render();
      return '';
    } catch (e) {
      return f.title + ' cannot be played. ' + e.message;
    }
  }
  pick.onchange = async () => {
    const chosen = [...pick.files];
    pick.value = '';
    for (const file of chosen) {
      const title = file.name.replace(/\.fseq$/i, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Sequence';
      try {
        await openSequence(file);
        const old = files.find((f) => f.title.toLowerCase() === title.toLowerCase()),
          entry = { id: old?.id || crypto.randomUUID(), title, file: new Blob([file]) };
        if (old && current === old) await order({ off: true });
        await store.put(entry);
        files = [...files.filter((f) => f !== old), entry].sort((a, b) => a.title.localeCompare(b.title));
      } catch (e) {
        notify(file.name + ': ' + e.message);
      }
    }
    render();
  };
  const ready = store
    .all()
    .then((all) => ((files = all.sort((a, b) => a.title.localeCompare(b.title))), render()))
    .catch(() => {});

  function draw() {
    const levels = player.last;
    if (!levels) return;
    const pixels = Math.min(Math.floor(levels.length / 3), 40000),
      w = Math.max(1, Math.ceil(Math.sqrt(pixels * 4))),
      h = Math.max(1, Math.ceil(pixels / w));
    if (view.width !== w || view.height !== h) Object.assign(view, { width: w, height: h });
    const g = view.getContext('2d', { willReadFrequently: true }),
      picture = g.createImageData(w, h);
    for (let i = 0; i < pixels; i++) {
      for (let c = 0; c < 3; c++) picture.data[i * 4 + c] = levels[i * 3 + c];
      picture.data[i * 4 + 3] = 255;
    }
    g.putImageData(picture, 0, 0);
  }
  return {
    get playing() {
      return player.playing;
    },
    mix(universes, now, master) {
      player.mix(universes, now, master);
      if (!current || !box.open || !box.offsetParent) return;
      draw();
      const time = list.children[files.indexOf(current)]?.querySelector('.light-sequence-time');
      if (time && player.show) time.textContent = clock(player.seconds(now)) + ' of ' + clock(player.show.seconds);
    },
    async order(text) {
      await ready;
      const o = readOrder(text, files.map((f) => f.title));
      return o ? order(o) : 'there is no light sequence called ' + text + '. Load it in Settings, Light fixtures.';
    },
  };
}
