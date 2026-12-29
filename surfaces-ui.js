// The Surfaces editor on the Projection page: a list, the settings of the
// chosen surfaces, arranging tools, and direct editing on the preview (corners,
// drawn shapes, moving, scaling and turning several at once).
import { mountCameraMap } from './camera-map.js';
import { createSurfaceTracking, FOLLOWS } from './surface-tracking.js';
import { followHead } from './model3d.js';
import { placedCorners } from './output-depth.js';
import { cameraStatus, enableCamera, keepCamera } from './media-camera.js';
import { embedImage, storeClip } from './media-assets.js';
import {
  ARRAYS, EFFECTS, FITS, MAX_PATH, MAX_SURFACES, ORDERS, OUTLINES, SHAPES,
  alignSurfaces, arrayCopies, boundsOf, cleanSurface, followArrays, freeOfArray, isPath, linkedArray, moveSurface, newSurface, outlineOf, snapBox, splitSurface, surfaceBounds, transformSurface,
} from './surfaces.js';

const options = (list) => list.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
const isVideo = (file) => file.type.startsWith('video/') || /\.(mp4|webm|ogv|mov|avi)$/i.test(file.name);

// Number fields: key, label, range, step, how it is read from and written to a surface.
const part = (key, i) => ({ get: (s) => s[key][i], set: (s, v) => ({ ...s, [key]: s[key].map((n, k) => (k === i ? v : n)) }) });
const own = (key, def) => ({ get: (s) => s[key] ?? def, set: (s, v) => ({ ...s, [key]: v }) });
const inner = (key, name, def) => ({ get: (s) => s[key]?.[name] ?? def, set: (s, v) => ({ ...s, [key]: { ...s[key], [name]: v } }) });
const bow = (i) => ({ get: (s) => s.bows?.[i] ?? 0, set: (s, v) => ({ ...s, bows: (s.bows ?? [0, 0, 0, 0]).map((n, k) => (k === i ? v : n)) }) });
const NUMBERS = {
  opacity: { label: 'Opacity %', low: 0, high: 100, step: 1, of: 100, ...own('opacity', 1) },
  cropX: { label: 'Left %', low: 0, high: 99, step: 0.5, of: 100, ...part('crop', 0) },
  cropY: { label: 'Top %', low: 0, high: 99, step: 0.5, of: 100, ...part('crop', 1) },
  cropW: { label: 'Width %', low: 1, high: 100, step: 0.5, of: 100, ...part('crop', 2) },
  cropH: { label: 'Height %', low: 1, high: 100, step: 0.5, of: 100, ...part('crop', 3) },
  viewX: { label: 'Slide across %', low: -200, high: 200, step: 1, of: 100, ...inner('view', 'x', 0) },
  viewY: { label: 'Slide down %', low: -200, high: 200, step: 1, of: 100, ...inner('view', 'y', 0) },
  zoom: { label: 'Zoom %', low: 5, high: 2000, step: 5, of: 100, ...inner('view', 'zoom', 1) },
  turn: { label: 'Turn °', low: -360, high: 360, step: 1, of: 1, ...inner('view', 'turn', 0) },
  radius: { label: 'Corner radius %', low: 0, high: 50, step: 1, of: 100, only: ['rounded'], ...own('radius', 0.15) },
  soft: { label: 'Soft edge %', low: 0, high: 50, step: 1, of: 100, only: ['quad', 'ellipse', 'rounded', 'triangle'], ...own('soft', 0) },
  wrap: { label: 'Curved wall °', low: -170, high: 170, step: 5, of: 1, ...own('wrap', 0), title: 'The picture as on a round column (above 0) or a hollow wall (below 0) this many degrees across' },
  wrapY: { label: 'Curved up and down °', low: -170, high: 170, step: 5, of: 1, ...own('wrapY', 0) },
  bulge: { label: 'Bulge %', low: -100, high: 100, step: 5, of: 100, ...own('bulge', 0) },
  bowT: { label: 'Top edge %', low: -50, high: 50, step: 1, of: 100, only: ['quad', 'ellipse', 'rounded', 'triangle'], ...bow(0) },
  bowR: { label: 'Right edge %', low: -50, high: 50, step: 1, of: 100, only: ['quad', 'ellipse', 'rounded', 'triangle'], ...bow(1) },
  bowB: { label: 'Bottom edge %', low: -50, high: 50, step: 1, of: 100, only: ['quad', 'ellipse', 'rounded', 'triangle'], ...bow(2) },
  bowL: { label: 'Left edge %', low: -50, high: 50, step: 1, of: 100, only: ['quad', 'ellipse', 'rounded', 'triangle'], ...bow(3) },
  lineWidth: { label: 'Width %', low: 0, high: 20, step: 0.1, of: 100, ...inner('outline', 'width', 0.006) },
  lineBeats: { label: 'Beats', low: 0.25, high: 256, step: 0.25, of: 1, ...inner('outline', 'beats', 4) },
  lineLength: { label: 'Length %', low: 1, high: 100, step: 1, of: 100, ...inner('outline', 'length', 0.2) },
};
const numberField = (k) => `<label data-only="${NUMBERS[k].only?.join(' ') ?? ''}" title="${NUMBERS[k].title ?? ''}">${NUMBERS[k].label}<input type="number" data-num="${k}" min="${NUMBERS[k].low}" max="${NUMBERS[k].high}" step="${NUMBERS[k].step}"></label>`;
const numbers = (...keys) => keys.map(numberField).join('');

export function mountSurfaces(root, stage, { output, changed, onStatus, redraw, active, activate, cornerMatrix, hasWindow, show }) {
  const section = document.createElement('section');
  section.className = 'mp-panel mp-surfaces';
  section.innerHTML = `<div class="mp-heading"><h3>Surfaces</h3><span data-sf="count"></span></div>
    <p>Place several shapes in one output, each with its own part of the picture or its own media. Add one here, or drop a photo or video on the preview.</p>
    <div class="mp-options-row"><label>New<select data-sf="new-shape">${options(SHAPES)}</select></label><button type="button" data-sf="add">Add surface</button>
    <button type="button" data-sf="draw" aria-pressed="false" title="Click for sharp points, drag for curves, double-click or Enter to finish">Draw on the preview</button>
    <label class="mp-check"><input type="checkbox" data-sf="over">Show the program behind</label>
    <label class="mp-check" title="Ignore chases in the preview while you edit"><input type="checkbox" data-sf="all">Preview without effects</label></div>
    <ul class="mp-surface-list" data-sf="list" aria-label="Surfaces, bottom layer first"></ul>
    <div data-sf="edit" hidden>
      <div class="mp-options-row"><label>Name<input type="text" data-sf="name" maxlength="60"></label><label>Shape<select data-sf="shape">${options(SHAPES)}</select></label>${numbers('opacity')}
      <label class="mp-check"><input type="checkbox" data-flag="additive">Add light</label><label class="mp-check" title="Left and right change places, as for a screen seen from behind or in glass"><input type="checkbox" data-flag="mirror">Mirror the picture</label><label class="mp-check"><input type="checkbox" data-flag="hidden">Hidden</label><label class="mp-check"><input type="checkbox" data-flag="locked">Locked</label></div>
      <h4>Picture</h4><div class="mp-options-row"><label>Shows<select data-sf="source"><option value="program">The program</option><option value="colour">A colour</option><option value="media">Its own media</option></select></label>
      <label data-source="colour">Colour<input type="color" data-sf="colour"></label><button type="button" data-source="media" data-sf="media">Add media…</button>
      <label data-source="media" title="0 stays on the first item">Change every (s)<input type="number" data-sf="seconds" min="0" max="86400" step="1"></label><label class="mp-check" data-source="media"><input type="checkbox" data-sf="shuffle">Shuffle</label>
      <label>Fit<select data-sf="fit">${options(FITS)}</select></label></div>
      <ul class="mp-surface-media" data-source="media" data-sf="items"></ul>
      <div class="mp-options-row" data-block="crop">${numbers('cropX', 'cropY', 'cropW', 'cropH')}<button type="button" data-sf="from-place" title="Show the part of the program that lies under the surface">Use its place</button></div>
      <div class="mp-options-row">${numbers('viewX', 'viewY', 'zoom', 'turn')}</div>
      <details><summary>Curves and edges</summary><div class="mp-options-row">${numbers('radius', 'soft', 'wrap', 'wrapY', 'bulge', 'bowT', 'bowR', 'bowB', 'bowL')}</div></details>
      <details><summary>Outline</summary><div class="mp-options-row"><label class="mp-check"><input type="checkbox" data-sf="outline">Draw the outline</label>${numbers('lineWidth')}
      <label>Colour<input type="color" data-sf="line-colour"></label><label class="mp-check"><input type="checkbox" data-sf="line-picture">Use the picture</label>
      <label>Effect<select data-sf="line-effect">${options(OUTLINES)}</select></label>${numbers('lineBeats', 'lineLength')}</div></details>
      <details><summary>Group</summary><div class="mp-options-row"><label>Group name<input type="text" data-sf="group" maxlength="40" list="mp-surface-groups"></label><datalist id="mp-surface-groups"></datalist>
      <button type="button" data-sf="select-group">Select the group</button><label class="mp-check" title="One picture across the whole group"><input type="checkbox" data-flag="span">Span one picture</label>
      <label>Effect<select data-sf="group-effect">${options(EFFECTS)}</select></label><label>Beats per round<input type="number" data-sf="group-beats" min="0.25" max="256" step="0.25"></label><label>Order<select data-sf="group-order">${options(ORDERS)}</select></label></div></details>
      <details><summary>Follow the camera</summary><div class="mp-options-row"><label>Follow<select data-sf="follow"><option value="">Nothing</option><option value="marker">A printed marker</option>${options(FOLLOWS)}</select></label>
      <label data-follow="marker">Marker number<input type="number" data-sf="marker" min="0" max="1023" value="0"></label><label data-follow="on">Smoothing %<input type="number" data-sf="follow-smooth" min="0" max="98" step="1"></label>
      <label class="mp-check" data-follow="on" title="Also turn, tilt and grow with it"><input type="checkbox" data-sf="follow-whole">Turn and scale too</label><button type="button" data-follow="on" data-sf="attach">Attach here</button><button type="button" data-follow="on" data-sf="camera-on">Turn the camera on</button><span data-sf="follow-state"></span></div></details>
      <details><summary>Arrange</summary><div class="mp-options-row"><label>Align<select data-sf="align"><option value="left">Left edges</option><option value="centre">Centres across</option><option value="right">Right edges</option><option value="top">Top edges</option><option value="middle">Centres down</option><option value="bottom">Bottom edges</option><option value="space-x">Equal gaps across</option><option value="space-y">Equal gaps down</option></select></label><button type="button" data-sf="do-align">Align</button></div>
      <div class="mp-options-row"><label>Columns<input type="number" data-sf="split-c" min="1" max="16" value="2"></label><label>Rows<input type="number" data-sf="split-r" min="1" max="16" value="1"></label><label>Gap %<input type="number" data-sf="split-g" min="0" max="50" value="0"></label><button type="button" data-sf="split">Split</button></div>
      <div class="mp-options-row"><label>Copies<select data-sf="array">${options(ARRAYS)}</select></label><label>Total<input type="number" data-sf="array-n" min="2" max="64" value="4"></label><label title="Distance for a row or column, degrees for a fan">Step<input type="number" data-sf="array-d" min="-100" max="100" value="12"></label><label class="mp-check" title="Change one and the others change with it"><input type="checkbox" data-sf="array-follow" checked>They follow each other</label><button type="button" data-sf="do-array">Make copies</button></div>
      <div class="mp-options-row" data-sf="array-set" hidden><span data-sf="array-state"></span><button type="button" data-sf="array-select">Select them all</button><button type="button" data-sf="array-change" title="Use the kind, total and step above for this set">Change the set</button><button type="button" data-sf="array-bake" title="They stay where they are and stop following each other">Make them separate</button></div>
      <div class="mp-options-row"><label>Turn °<input type="number" data-sf="tr-turn" min="-360" max="360" value="0"></label><label>Scale %<input type="number" data-sf="tr-scale" min="1" max="1000" value="100"></label><button type="button" data-sf="transform">Apply</button></div></details>
      <div class="mp-options-row"><button type="button" data-sf="up">Bring forward</button><button type="button" data-sf="down">Send back</button><button type="button" data-sf="duplicate">Duplicate</button><button type="button" data-sf="copy">Copy settings</button><button type="button" data-sf="paste">Paste settings</button><button type="button" data-sf="delete">Delete</button></div>
    </div><input type="file" data-sf="file" accept="image/*,video/*,.hdr,.exr,.tif,.tiff,.psd,.psb,.tga" multiple hidden>`;
  root.append(section);
  const get = (k) => section.querySelector('[data-sf="' + k + '"]');
  const overlay = document.createElement('div');
  overlay.className = 'mp-surface-overlay';
  overlay.hidden = true;
  const canvas = document.createElement('canvas');
  const handles = document.createElement('div');
  overlay.append(canvas, handles);
  stage.append(overlay);
  const ctx = canvas.getContext('2d');

  let chosen = new Set(),
    drag = null,
    pen = null, // points being drawn
    settings = null, // copied settings
    shownSet = '', // the set of copies whose figures the fields hold
    seen = null;
  const list = () => output().surfaces ?? [];
  const picked = () => [...chosen].filter((i) => i < list().length).sort((a, b) => a - b);
  const aspect = () => {
    const r = stage.getBoundingClientRect();
    return (r.width || 16) / (r.height || 9);
  };

  // Every edit goes through here: surfaces are replaced, never changed in place.
  function commit(next) {
    if (next.length > MAX_SURFACES) return void onStatus('An output holds up to ' + MAX_SURFACES + ' surfaces.');
    const o = output();
    let clean;
    try {
      clean = followArrays(list(), next).map((s) => (list().includes(s) ? s : cleanSurface(s)));
    } catch (error) {
      onStatus(error.message.replace('Invalid surface corners.', 'That would fold the surface or move it too far off the output.'));
      return false;
    }
    if (clean.length) o.surfaces = clean;
    else {
      delete o.surfaces;
      delete o.surfaceGroups;
      delete o.surfacesOver;
    }
    changed();
    return true;
  }
  const edit = (fn, only = () => true) => {
    const ok = commit(list().map((s, i) => (chosen.has(i) && only(s) ? fn(s, i) : s)));
    sync();
    return ok;
  };
  function add(surfaces) {
    const from = list().length;
    if (commit([...list(), ...surfaces]) === true) {
      chosen = new Set(surfaces.map((_, i) => from + i));
      activate();
    }
    sync();
  }

  // ---- Settings ----
  function rows() {
    const all = list();
    get('list').replaceChildren(
      ...all.map((s, i) => {
        const li = document.createElement('li'),
          b = document.createElement('button');
        b.type = 'button';
        b.textContent = s.name || 'Surface ' + (i + 1);
        b.setAttribute('aria-pressed', String(chosen.has(i)));
        b.title = SHAPES.find(([k]) => k === s.shape)[1] + (s.group ? ' · ' + s.group : '') + (s.hidden ? ' · hidden' : '') + (s.locked ? ' · locked' : '');
        b.classList.toggle('is-hidden', !!s.hidden);
        b.onclick = (e) => {
          if (e.shiftKey || e.ctrlKey || e.metaKey) chosen.has(i) ? chosen.delete(i) : chosen.add(i);
          else chosen = new Set([i]);
          activate();
          sync();
        };
        li.append(b);
        return li;
      }),
    );
  }
  function sync() {
    const o = output();
    if (seen !== o) {
      seen = o;
      cameraMap.sync();
      chosen.clear();
      pen = null;
    }
    chosen = new Set(picked());
    rows();
    const all = list(),
      first = all[picked()[0]];
    get('count').textContent = all.length ? all.length + (all.length === 1 ? ' surface' : ' surfaces') + (chosen.size > 1 ? ' · ' + chosen.size + ' selected' : '') : '';
    get('over').checked = !!o.surfacesOver;
    get('over').disabled = !all.length;
    get('edit').hidden = !first;
    if (first) {
      get('name').value = chosen.size === 1 ? first.name : '';
      get('name').disabled = chosen.size !== 1;
      get('shape').value = first.shape;
      get('fit').value = first.fit;
      for (const input of section.querySelectorAll('[data-num]')) {
        const f = NUMBERS[input.dataset.num];
        input.value = +(f.get(first) * f.of).toFixed(3);
        const only = input.closest('label').dataset.only;
        input.closest('label').hidden = !!only && !only.split(' ').includes(first.shape);
      }
      for (const input of section.querySelectorAll('[data-flag]')) input.checked = !!first[input.dataset.flag];
      const { type } = first.source;
      get('source').value = type;
      for (const node of section.querySelectorAll('[data-source]')) node.hidden = node.dataset.source !== type;
      if (type === 'colour') get('colour').value = first.source.colour;
      if (type === 'media') {
        get('seconds').value = first.source.seconds;
        get('shuffle').checked = !!first.source.shuffle;
        get('items').replaceChildren(
          ...first.source.items.map((m, i) => {
            const li = document.createElement('li'),
              x = document.createElement('button');
            li.append(m.name + ' ');
            x.type = 'button';
            x.textContent = 'Remove';
            x.setAttribute('aria-label', 'Remove ' + m.name);
            x.onclick = () => edit((s) => ({ ...s, source: { ...s.source, items: s.source.items.filter((_, k) => k !== i) } }), (s) => s === first);
            li.append(x);
            return li;
          }),
        );
      }
      section.querySelector('[data-block="crop"]').hidden = type === 'colour';
      const line = first.outline;
      get('outline').checked = !!line;
      get('outline').disabled = first.shape === 'line';
      get('line-colour').value = line?.colour ?? '#ffffff';
      get('line-effect').value = line?.effect ?? 'solid';
      get('line-picture').checked = !!line?.picture;
      get('group').value = first.group ?? '';
      get('select-group').disabled = !first.group;
      const g = o.surfaceGroups?.[first.group];
      get('group-effect').value = g?.effect ?? 'none';
      get('group-beats').value = g?.beats ?? 4;
      get('group-order').value = g?.order ?? 'forward';
      for (const k of ['group-effect', 'group-beats', 'group-order']) get(k).disabled = !first.group;
      section.querySelector('datalist').replaceChildren(...[...new Set(all.map((s) => s.group).filter(Boolean))].map((name) => new Option(name)));
      get('paste').disabled = !settings;
      const set = first.array;
      get('array-set').hidden = !set;
      if (set) {
        const there = all.filter((s) => s.array?.id === set.id).length;
        if (set.id !== shownSet) {
          get('array').value = set.kind;
          get('array-n').value = set.count;
          get('array-d').value = +(set.step * 100).toFixed(3);
        }
        get('array-state').textContent = ARRAYS.find(([k]) => k === set.kind)[1] + ': ' + there + ' follow each other.';
        get('do-array').textContent = 'Copy these copies';
      } else get('do-array').textContent = 'Make copies';
      shownSet = set?.id;
      const { track } = first;
      get('follow').value = track ? (track.to.startsWith('marker') ? 'marker' : track.to) : '';
      if (track?.to.startsWith('marker')) get('marker').value = track.to.slice(7);
      get('follow-smooth').value = Math.round((track?.smooth ?? 0.6) * 100);
      get('follow-whole').checked = !!track?.whole;
      get('follow-state').textContent = track ? (track.from ? 'Attached' : 'Not attached yet') : '';
      for (const node of section.querySelectorAll('[data-follow]')) node.hidden = !track || (node.dataset.follow === 'marker' && !track.to.startsWith('marker'));
      if (cameraStatus().stream) get('camera-on').hidden = true;
    }
    draw();
  }
  for (const input of section.querySelectorAll('[data-num]'))
    input.onchange = () => {
      const f = NUMBERS[input.dataset.num];
      const v = Math.min(f.high, Math.max(f.low, Number(input.value) || 0)) / f.of;
      edit((s) => {
        const next = f.set(s, v);
        // Moving a full-size source area makes it smaller instead of refusing.
        if (input.dataset.num.startsWith('crop')) {
          const [x, y, w, h] = next.crop;
          next.crop = [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)];
        }
        return next;
      });
    };
  for (const input of section.querySelectorAll('[data-flag]')) input.onchange = () => edit((s) => ({ ...s, [input.dataset.flag]: input.checked }));
  get('name').onchange = () => edit((s) => ({ ...s, name: get('name').value.trim() }));
  get('fit').onchange = () => edit((s) => ({ ...s, fit: get('fit').value }));
  get('shape').onchange = () => {
    const shape = get('shape').value;
    edit((s) => {
      const next = { ...s, shape };
      if (shape === 'path' && !isPath(s)) next.path = s.corners.map((p) => ({ p }));
      if (shape === 'line' && !isPath(s)) next.path = [{ p: s.corners[0] }, { p: s.corners[1] }];
      if (shape === 'path' && s.path?.length < 3) next.path = s.corners.map((p) => ({ p }));
      if (!isPath(next)) {
        if (isPath(s)) {
          const b = surfaceBounds(s);
          next.corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];
        }
        delete next.path;
      }
      return next;
    });
  };
  get('source').onchange = () => {
    const type = get('source').value;
    edit((s) => ({ ...s, source: type === 'colour' ? { type, colour: '#ffffff' } : type === 'media' ? { type, items: [], seconds: 0 } : { type } }));
    if (type === 'media') get('file').click();
  };
  get('colour').oninput = () => edit((s) => ({ ...s, source: { type: 'colour', colour: get('colour').value } }));
  get('seconds').onchange = () => edit((s) => ({ ...s, source: { ...s.source, seconds: Math.max(0, Number(get('seconds').value) || 0) } }), (s) => s.source.type === 'media');
  get('shuffle').onchange = () => edit((s) => ({ ...s, source: { ...s.source, shuffle: get('shuffle').checked } }), (s) => s.source.type === 'media');
  get('media').onclick = () => get('file').click();
  async function assets(files) {
    const out = [];
    for (const file of files) {
      try {
        out.push(isVideo(file) ? await storeClip(file) : await embedImage(file));
      } catch (error) {
        onStatus(file.name + ': ' + error.message);
      }
    }
    return out;
  }
  get('file').onchange = async () => {
    const files = [...get('file').files];
    get('file').value = '';
    const o = output(),
      targets = picked(),
      kept = list().length;
    const items = await assets(files);
    if (!items.length) return;
    // An edit in the meantime makes new objects, but leaves them in their places.
    if (output() !== o || list().length !== kept) return onStatus('The surfaces changed while the file was read, so it was not used. Choose it again.');
    commit(list().map((s, i) => (targets.includes(i) ? { ...s, source: { type: 'media', seconds: 10, ...(s.source.type === 'media' ? s.source : {}), items: [...(s.source.items ?? []), ...items] } } : s)));
    sync();
  };
  get('outline').onchange = () =>
    edit((s) => {
      const { outline, ...rest } = s;
      return get('outline').checked ? { ...rest, outline: outline ?? {} } : rest;
    });
  const line = (patch) => edit((s) => ({ ...s, outline: { ...s.outline, ...patch } }));
  get('line-colour').oninput = () => line({ colour: get('line-colour').value });
  get('line-effect').onchange = () => line({ effect: get('line-effect').value });
  get('line-picture').onchange = () => line({ picture: get('line-picture').checked });
  get('from-place').onclick = () =>
    edit((s) => {
      const [ox, oy, ow, oh] = output().crop,
        b = surfaceBounds(s),
        hold = (v) => Math.min(1, Math.max(0, v));
      const x = hold(b.x),
        y = hold(b.y);
      return { ...s, crop: [ox + x * ow, oy + y * oh, Math.max(0.005, (hold(b.x + b.w) - x) * ow), Math.max(0.005, (hold(b.y + b.h) - y) * oh)] };
    });
  get('group').onchange = () =>
    edit((s) => {
      const { group: _group, span: _span, ...rest } = s,
        name = get('group').value.trim();
      return name ? { ...rest, group: name, ...(s.span ? { span: true } : {}) } : rest;
    });
  get('select-group').onclick = () => {
    const name = list()[picked()[0]]?.group;
    chosen = new Set(list().flatMap((s, i) => (s.group === name ? [i] : [])));
    sync();
  };
  for (const k of ['group-effect', 'group-beats', 'group-order'])
    get(k).onchange = () => {
      const o = output(),
        name = list()[picked()[0]]?.group;
      if (!name) return;
      const groups = { ...o.surfaceGroups };
      if (get('group-effect').value === 'none') delete groups[name];
      else groups[name] = { effect: get('group-effect').value, beats: Math.min(256, Math.max(0.25, Number(get('group-beats').value) || 4)), order: get('group-order').value };
      if (Object.keys(groups).length) o.surfaceGroups = groups;
      else delete o.surfaceGroups;
      changed();
      sync();
    };
  get('over').onchange = () => {
    if (get('over').checked) output().surfacesOver = true;
    else delete output().surfacesOver;
    changed();
  };
  get('all').onchange = redraw;
  get('add').onclick = () => add([newSurface(get('new-shape').value, list().length)]);
  get('delete').onclick = () => {
    const keep = list().filter((_, i) => !chosen.has(i));
    chosen.clear();
    commit(keep);
    sync();
  };
  get('duplicate').onclick = () => add(picked().map((i) => ({ ...structuredClone(freeOfArray(moveSurface(list()[i], 0.03, 0.03))), name: list()[i].name + ' copy' })));
  function restack(step) {
    const all = [...list()],
      marks = all.map((_, i) => chosen.has(i));
    const order = step > 0 ? [...all.keys()].reverse() : [...all.keys()];
    for (const i of order) {
      const j = i + step;
      if (!marks[i] || j < 0 || j >= all.length || marks[j]) continue;
      [all[i], all[j]] = [all[j], all[i]];
      [marks[i], marks[j]] = [marks[j], marks[i]];
    }
    chosen = new Set(marks.flatMap((m, i) => (m ? [i] : [])));
    commit(all);
    sync();
  }
  get('up').onclick = () => restack(1);
  get('down').onclick = () => restack(-1);
  get('copy').onclick = () => {
    const { name: _name, corners: _corners, path: _path, shape: _shape, array: _array, ...rest } = list()[picked()[0]];
    settings = structuredClone(rest);
    sync();
  };
  get('paste').onclick = () =>
    edit((s) => ({ name: s.name, corners: s.corners, shape: s.shape, ...(s.path ? { path: s.path } : {}), ...(s.array ? { array: s.array } : {}), ...structuredClone(settings) }));
  const swap = (indexes, next) => {
    const all = [...list()];
    indexes.forEach((i, k) => (all[i] = next[k]));
    commit(all);
    sync();
  };
  const free = () => picked().filter((i) => !list()[i].locked);
  get('do-align').onclick = () => swap(free(), alignSurfaces(free().map((i) => list()[i]), get('align').value));
  const whole = (k, low, high) => Math.min(high, Math.max(low, Math.round(Number(get(k).value) || low)));
  get('split').onclick = () => {
    try {
      const gap = whole('split-g', 0, 50) / 100,
        c = whole('split-c', 1, 16),
        r = whole('split-r', 1, 16);
      const pieces = list().flatMap((s, i) => (chosen.has(i) ? splitSurface(s, c, r, gap / Math.max(c, r)) : [s]));
      const kept = new Set(list());
      if (commit(pieces)) chosen = new Set(pieces.flatMap((s, i) => (kept.has(s) ? [] : [i])));
      sync();
    } catch (error) {
      onStatus(error.message);
    }
  };
  const wanted = () => ({ kind: get('array').value, count: whole('array-n', 2, MAX_SURFACES), step: (Number(get('array-d').value) || 0) / 100, aspect: aspect() });
  const freshSet = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  get('do-array').onclick = () => {
    const from = picked(), { kind, count, step } = wanted();
    if (!get('array-follow').checked || from.some((i) => list()[i].array)) return add(arrayCopies(from.map((i) => list()[i]), kind, count, step, aspect()));
    const sets = new Map(from.map((i) => [i, freshSet()]));
    if (commit(list().flatMap((s, i) => (sets.has(i) ? linkedArray(s, wanted(), sets.get(i)) : [s])))) pickFirst([...sets.values()]);
    sync();
  };
  const pickFirst = (ids) => (chosen = new Set(list().flatMap((s, i) => (s.array?.k === 0 && ids.includes(s.array.id) ? [i] : []))));
  const chosenSets = () => new Set(picked().map((i) => list()[i].array?.id).filter(Boolean));
  get('array-select').onclick = () => {
    const ids = chosenSets();
    chosen = new Set(list().flatMap((s, i) => (ids.has(s.array?.id) ? [i] : [])));
    sync();
  };
  get('array-bake').onclick = () => {
    const ids = chosenSets();
    commit(list().map((s) => (ids.has(s.array?.id) ? freeOfArray(s) : s)));
    sync();
  };
  get('array-change').onclick = () => {
    const ids = chosenSets(), made = new Map();
    // The first one that is left leads the new set.
    const next = list().flatMap((s) => {
      if (!ids.has(s.array?.id)) return [s];
      if (made.has(s.array.id)) return [];
      made.set(s.array.id, freshSet());
      return linkedArray(s, wanted(), made.get(s.array.id));
    });
    if (commit(next)) pickFirst([...made.values()]);
    sync();
  };
  get('transform').onclick = () => {
    const at = free(),
      items = at.map((i) => list()[i]);
    if (!at.length) return;
    const b = groupBox(items),
      k = Math.max(0.01, Number(get('tr-scale').value) / 100 || 1);
    swap(at, items.map((s) => transformSurface(s, { cx: b.x + b.w / 2, cy: b.y + b.h / 2, sx: k, sy: k, turn: Number(get('tr-turn').value) || 0, aspect: aspect() })));
  };
  const groupBox = (items) => boundsOf(items.map(surfaceBounds).flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y + b.h]]));

  // ---- Following the camera ----
  const tracking = createSurfaceTracking();
  const target = () => (get('follow').value === 'marker' ? 'marker:' + whole('marker', 0, 1023) : get('follow').value);
  const setTrack = (patch) =>
    edit((s) => {
      const { track, ...rest } = s;
      const to = target();
      if (!to) return rest;
      // A new target needs attaching again.
      const same = track?.to === to ? track : {};
      return { ...rest, track: { smooth: 0.6, ...same, ...patch, to } };
    });
  get('follow').onchange = get('marker').onchange = () => setTrack({});
  get('follow-smooth').onchange = () => setTrack({ smooth: whole('follow-smooth', 0, 98) / 100 });
  get('follow-whole').onchange = () => setTrack({ whole: get('follow-whole').checked });
  async function cameraOn() {
    // Held while permission is being asked for; tracking holds it afterwards.
    const release = keepCamera(() => {});
    try {
      if (!cameraStatus().stream) await enableCamera();
      tracking.place(output(), target());
      sync();
      return true;
    } catch (error) {
      onStatus(error.message);
      return false;
    } finally {
      release();
    }
  }
  get('camera-on').onclick = cameraOn;
  get('attach').onclick = async () => {
    if (!output().cameraDots) return onStatus('First line the camera up: Map from a camera or photo, below.');
    if (!(await cameraOn())) return;
    const o = output(),
      to = target(),
      items = new Set(picked());
    get('follow-state').textContent = 'Looking…';
    for (let n = 0; n < 60; n++) {
      const from = tracking.place(o, to);
      if (output() !== o) return;
      if (from) {
        commit(list().map((s, i) => (items.has(i) && s.track?.to === to ? { ...s, track: { ...s.track, from } } : s)));
        sync();
        return onStatus('Attached. The surface now moves with it.');
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    get('follow-state').textContent = 'Not seen';
    onStatus('The camera does not see that yet. Check the light and that the whole marker or person is in the picture.');
  };
  const cameraMap = mountCameraMap(section, {
    output,
    show,
    hasWindow,
    addSurfaces: add,
    setDots(points) {
      output().cameraDots = points;
      changed();
    },
    onStatus,
  });

  // ---- On the preview ----
  const matrix = () => cornerMatrix(placedCorners(output().corners, output().rotate), 1, 1);
  function toStage([u, v], h = matrix()) {
    const z = h[3] * u + h[7] * v + 1;
    return [(h[0] * u + h[4] * v + h[12]) / z, (h[1] * u + h[5] * v + h[13]) / z];
  }
  function at(e) {
    const r = stage.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height;
    const h = matrix(),
      a = h[0] - x * h[3],
      b = h[4] - x * h[7],
      c = h[1] - y * h[3],
      d = h[5] - y * h[7],
      det = a * d - b * c;
    return [(d * (x - h[12]) - b * (y - h[13])) / det, (a * (y - h[13]) - c * (x - h[12])) / det];
  }
  // The points that can be dragged on the one selected surface.
  function nodes() {
    const i = picked();
    if (i.length !== 1) return [];
    const s = list()[i[0]];
    if (s.locked) return [];
    if (!isPath(s)) return s.corners.map((p, k) => ({ p, kind: 'corner', k, name: ['Top left', 'Top right', 'Bottom right', 'Bottom left'][k] + ' corner' }));
    return s.path.flatMap((n, k) => [
      { p: n.p, kind: 'p', k, name: 'Point ' + (k + 1) },
      ...(n.in ? [{ p: n.in, kind: 'in', k, name: 'Point ' + (k + 1) + ' curve in' }] : []),
      ...(n.out ? [{ p: n.out, kind: 'out', k, name: 'Point ' + (k + 1) + ' curve out' }] : []),
    ]);
  }
  function boxNodes() {
    const items = free().map((i) => list()[i]);
    if (items.length < 2) return [];
    const b = groupBox(items);
    return [
      { p: [b.x + b.w, b.y + b.h], kind: 'scale', name: 'Scale the selection' },
      { p: [b.x + b.w / 2, b.y - 0.05], kind: 'turn', name: 'Turn the selection' },
    ];
  }
  function draw() {
    overlay.hidden = !active();
    if (overlay.hidden) return;
    const w = Math.max(1, stage.clientWidth),
      h = Math.max(1, stage.clientHeight);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    const m = matrix();
    const stroke = (points, closed) => {
      ctx.beginPath();
      points.forEach((p, i) => {
        const [x, y] = toStage(p, m);
        i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h);
      });
      if (closed) ctx.closePath();
      ctx.stroke();
    };
    list().forEach((s, i) => {
      ctx.strokeStyle = chosen.has(i) ? '#ffcf8f' : 'rgba(210,225,205,.55)';
      ctx.lineWidth = chosen.has(i) ? 2 : 1;
      ctx.setLineDash(s.hidden ? [4, 4] : []);
      stroke(outlineOf(s), s.shape !== 'line');
    });
    ctx.setLineDash([]);
    const points = [...nodes(), ...boxNodes()];
    for (const n of points)
      if (n.kind === 'in' || n.kind === 'out') {
        ctx.strokeStyle = 'rgba(255,207,143,.6)';
        ctx.lineWidth = 1;
        stroke([list()[picked()[0]].path[n.k].p, n.p]);
      }
    if (boxNodes().length) {
      const b = groupBox(free().map((i) => list()[i]));
      ctx.strokeStyle = 'rgba(120,220,255,.8)';
      stroke([[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]], true);
    }
    if (pen?.length) {
      ctx.strokeStyle = '#fff';
      stroke(pen.length > 1 ? outlineOf({ shape: 'line', path: pen }) : [pen[0].p, pen[0].p]);
      ctx.fillStyle = '#fff';
      for (const n of pen) {
        const [x, y] = toStage(n.p, m);
        ctx.fillRect(x * w - 3, y * h - 3, 6, 6);
      }
    }
    if (drag?.kind === 'marquee') {
      const [a, b] = [drag.from, drag.to];
      ctx.strokeStyle = 'rgba(120,220,255,.9)';
      stroke([a, [b[0], a[1]], b, [a[0], b[1]]], true);
    }
    if (handles.childElementCount !== points.length)
      handles.replaceChildren(
        ...points.map((_, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.node = i;
          return b;
        }),
      );
    [...handles.children].forEach((b, i) => {
      const [x, y] = toStage(points[i].p, m);
      b.style.left = x * 100 + '%';
      b.style.top = y * 100 + '%';
      b.dataset.kind = points[i].kind;
      b.setAttribute('aria-label', points[i].name);
    });
  }
  const contains = (s, [x, y]) => {
    const o = outlineOf(s);
    if (s.shape === 'line')
      return o.some((p, i) => {
        if (!i) return false;
        const q = o[i - 1],
          dx = p[0] - q[0],
          dy = p[1] - q[1],
          t = Math.min(1, Math.max(0, ((x - q[0]) * dx + (y - q[1]) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(q[0] + dx * t - x, q[1] + dy * t - y) < 0.015;
      });
    let inside = false;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++)
      if (o[i][1] > y !== o[j][1] > y && x < ((o[j][0] - o[i][0]) * (y - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) inside = !inside;
    return inside;
  };
  function setNode(s, n, p) {
    if (n.kind === 'corner') return { ...s, corners: s.corners.map((q, k) => (k === n.k ? p : q)) };
    return {
      ...s,
      path: s.path.map((q, k) => {
        if (k !== n.k) return q;
        if (n.kind !== 'p') return { ...q, [n.kind]: p };
        const d = [p[0] - q.p[0], p[1] - q.p[1]],
          shift = (v) => v && [v[0] + d[0], v[1] + d[1]];
        return { p, ...(q.in ? { in: shift(q.in) } : {}), ...(q.out ? { out: shift(q.out) } : {}) };
      }),
    };
  }
  const snap = (p, skip) => {
    const others = list().flatMap((s, i) => (skip.has(i) ? [] : isPath(s) ? s.path.map((n) => n.p) : s.corners));
    return p.map((v, axis) => {
      let best = v,
        gap = 0.012;
      for (const c of [0, 0.5, 1, ...others.map((o) => o[axis])])
        if (Math.abs(c - v) < gap) {
          gap = Math.abs(c - v);
          best = c;
        }
      return best;
    });
  };
  function finishPen() {
    const points = pen;
    pen = null;
    get('draw').setAttribute('aria-pressed', 'false');
    if (points?.length >= 2) {
      const line_ = get('new-shape').value === 'line' || points.length < 3;
      const s = newSurface(line_ ? 'line' : 'path', list().length);
      add([{ ...s, path: points }]);
    } else draw();
  }
  get('draw').onclick = () => {
    if (pen) return finishPen();
    activate();
    pen = [];
    chosen.clear();
    sync();
    get('draw').setAttribute('aria-pressed', 'true');
    onStatus('Click for sharp points, drag for curves. Double-click or press Enter to finish, Escape to stop.');
    overlay.focus();
  };
  overlay.tabIndex = -1;
  overlay.onpointerdown = (e) => {
    const p = at(e),
      button = e.target.closest('[data-node]');
    e.preventDefault();
    overlay.focus({ preventScroll: true });
    overlay.setPointerCapture(e.pointerId);
    if (pen) {
      if (pen.length >= MAX_PATH) return finishPen();
      pen.push({ p: e.altKey ? p : snap(p, new Set()) });
      drag = { kind: 'pen' };
      return draw();
    }
    const start = list();
    if (button) {
      const n = [...nodes(), ...boxNodes()][Number(button.dataset.node)];
      button.focus({ preventScroll: true });
      drag = { ...n, start, from: p };
      if (n.kind === 'scale' || n.kind === 'turn') drag.box = groupBox(free().map((i) => start[i]));
      return;
    }
    let hit = -1;
    start.forEach((s, i) => {
      if (contains(s, p)) hit = i;
    });
    const more = e.shiftKey || e.ctrlKey || e.metaKey;
    if (hit < 0) {
      if (!more) chosen.clear();
      drag = { kind: 'marquee', from: p, to: p, base: new Set(chosen) };
    } else {
      if (more) chosen.has(hit) ? chosen.delete(hit) : chosen.add(hit);
      else if (!chosen.has(hit)) chosen = new Set([hit]);
      drag = chosen.has(hit) ? { kind: 'move', start, from: p } : null;
    }
    sync();
  };
  overlay.onpointermove = (e) => {
    if (!drag) return;
    const p = at(e);
    if (drag.kind === 'pen') {
      const n = pen.at(-1);
      if (Math.hypot(p[0] - n.p[0], p[1] - n.p[1]) > 0.01) {
        n.out = p;
        n.in = [2 * n.p[0] - p[0], 2 * n.p[1] - p[1]];
      }
      return draw();
    }
    if (drag.kind === 'marquee') {
      drag.to = p;
      const box = boundsOf([drag.from, p]);
      chosen = new Set(drag.base);
      list().forEach((s, i) => {
        const b = surfaceBounds(s);
        if (b.x < box.x + box.w && b.x + b.w > box.x && b.y < box.y + box.h && b.y + b.h > box.y) chosen.add(i);
      });
      return draw();
    }
    const { start, from } = drag;
    const moved = new Set(picked().filter((i) => !start[i].locked));
    let d = [p[0] - from[0], p[1] - from[1]];
    if (e.shiftKey) d = Math.abs(d[0]) > Math.abs(d[1]) ? [d[0], 0] : [0, d[1]];
    let fn;
    if (drag.kind === 'move') {
      if (!moved.size || Math.hypot(...d) < 0.002) return;
      const b = groupBox([...moved].map((i) => start[i]));
      if (!e.altKey) {
        const s = snapBox({ ...b, x: b.x + d[0], y: b.y + d[1] }, start.filter((_, i) => !moved.has(i)).map(surfaceBounds));
        d = [d[0] + s[0], d[1] + s[1]];
      }
      fn = (s) => moveSurface(s, ...d);
    } else if (drag.kind === 'scale') {
      const { box } = drag;
      // From the far corner, or from the middle with Alt. Shift keeps the proportions.
      const c = e.altKey ? [box.x + box.w / 2, box.y + box.h / 2] : [box.x, box.y];
      let sx = Math.max(0.02, (p[0] - c[0]) / (box.x + box.w - c[0])),
        sy = Math.max(0.02, (p[1] - c[1]) / (box.y + box.h - c[1]));
      if (e.shiftKey) sx = sy = Math.max(sx, sy);
      fn = (s) => transformSurface(s, { cx: c[0], cy: c[1], sx, sy, aspect: aspect() });
    } else if (drag.kind === 'turn') {
      const { box } = drag,
        cx = box.x + box.w / 2,
        cy = box.y + box.h / 2;
      let turn = (Math.atan2(p[1] - cy, (p[0] - cx) * aspect()) * 180) / Math.PI + 90;
      if (e.shiftKey) turn = Math.round(turn / 15) * 15;
      fn = (s) => transformSurface(s, { cx, cy, turn, aspect: aspect() });
    } else {
      const to = e.altKey ? p : snap(p, moved);
      fn = (s) => setNode(s, drag, to);
    }
    let next;
    try {
      const kept = new Set(start);
      next = followArrays(start, start.map((s, i) => (moved.has(i) ? fn(s) : s))).map((s) => (kept.has(s) ? s : cleanSurface(s)));
    } catch {
      return; // Past what a surface can be: stay at the last good place.
    }
    output().surfaces = next;
    draw();
    redraw();
    drag.moved = true;
  };
  overlay.onpointerup = overlay.onpointercancel = () => {
    const done = drag;
    drag = null;
    if (done?.moved) changed();
    if (done && done.kind !== 'pen') sync();
  };
  overlay.ondblclick = (e) => {
    if (pen) {
      // The second click of the double-click added the same point twice.
      if (pen.length > 2) pen.pop();
      return finishPen();
    }
    const i = picked();
    if (i.length !== 1 || !isPath(list()[i[0]])) return;
    const s = list()[i[0]],
      p = at(e),
      node = nodes()[Number(e.target.closest('[data-node]')?.dataset.node)];
    if (node?.kind === 'p') {
      // On a point: switch it between sharp and curved.
      const n = s.path[node.k],
        prev = s.path[(node.k + s.path.length - 1) % s.path.length].p,
        next = s.path[(node.k + 1) % s.path.length].p;
      const t = [(next[0] - prev[0]) / 5, (next[1] - prev[1]) / 5];
      edit((v) => ({ ...v, path: v.path.map((q, k) => (k !== node.k ? q : n.in || n.out ? { p: q.p } : { p: q.p, in: [q.p[0] - t[0], q.p[1] - t[1]], out: [q.p[0] + t[0], q.p[1] + t[1]] })) }));
      return;
    }
    if (s.path.length >= MAX_PATH) return;
    // On a side: add a point there.
    let best = 0,
      gap = Infinity;
    const n = s.path.length;
    for (let k = 0; k < (s.shape === 'path' ? n : n - 1); k++) {
      const a = s.path[k].p,
        b = s.path[(k + 1) % n].p;
      const over = Math.hypot(p[0] - a[0], p[1] - a[1]) + Math.hypot(p[0] - b[0], p[1] - b[1]) - Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (over < gap) {
        gap = over;
        best = k;
      }
    }
    edit((v) => ({ ...v, path: v.path.toSpliced(best + 1, 0, { p }) }));
  };
  overlay.onkeydown = (e) => {
    if (pen && (e.key === 'Enter' || e.key === 'Escape')) {
      if (e.key === 'Escape') pen = [];
      e.preventDefault();
      e.stopPropagation();
      return finishPen();
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const n = nodes()[Number(e.target.dataset?.node)];
      e.preventDefault();
      const s = list()[picked()[0]];
      if (n && isPath(s)) {
        if (n.kind !== 'p') return void edit((v) => ({ ...v, path: v.path.map((q, k) => (k === n.k ? { p: q.p } : q)) }));
        if (s.path.length > (s.shape === 'line' ? 2 : 3)) edit((v) => ({ ...v, path: v.path.filter((_, k) => k !== n.k) }));
        return;
      }
      return get('delete').click();
    }
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir || !chosen.size) return;
    e.preventDefault();
    e.stopPropagation();
    // One pixel of a full HD output; Shift moves ten, Alt a tenth.
    const step = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) / 1920,
      d = [dir[0] * step, dir[1] * step * aspect()];
    const index = e.target.dataset?.node,
      n = index === undefined ? null : nodes()[Number(index)];
    if (n) edit((s) => setNode(s, n, [n.p[0] + d[0], n.p[1] + d[1]]));
    else edit((s) => moveSurface(s, ...d), (s) => !s.locked);
  };
  // Dropping media makes a surface with the media's own proportions there, or
  // gives the media to the surface under the pointer.
  stage.addEventListener('dragover', (e) => {
    if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  stage.addEventListener('drop', async (e) => {
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/') || /\.(hdr|exr)$/i.test(f.name) || isVideo(f));
    if (!files.length) return;
    e.preventDefault();
    const p = at(e),
      o = output(),
      under = list().findLast((s) => contains(s, p));
    const items = await assets(files);
    if (!items.length || output() !== o) return;
    if (under && list().includes(under)) {
      commit(list().map((s) => (s === under ? { ...s, source: { type: 'media', items, seconds: items.length > 1 ? 10 : 0 } } : s)));
      return sync();
    }
    add(
      items.map((m, k) => {
        const h = 0.4,
          w = Math.min(0.9, (h * m.width) / m.height / aspect());
        const x = Math.min(1 - w, Math.max(0, p[0] - w / 2 + k * 0.04)),
          y = Math.min(1 - h, Math.max(0, p[1] - h / 2 + k * 0.04));
        return { ...newSurface('quad', list().length + k), name: m.name.replace(/\.\w+$/, ''), corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], source: { type: 'media', items: [m], seconds: 0 } };
      }),
    );
  });
  const onTool = () => {
    if (!active()) pen = null;
    draw();
  };
  root.addEventListener('mapping-tool', onTool);
  const observer = new ResizeObserver(() => draw());
  observer.observe(stage);
  sync();
  return {
    sync,
    draw,
    showAll: () => get('all').checked,
    // The viewer a model's picture is right for, moved by their head (camera-ai.js).
    viewer: (model) => followHead(model, tracking.seenAt('person:head')),
    tracked: (o, surfaces) => tracking.apply(o, surfaces),
    shapes() {
      if (!active()) return null;
      const m = matrix();
      const outline = (s) => {
        const o = outlineOf(s);
        return (s.shape === 'line' ? o : [...o, o[0]]).map((p) => toStage(p, m));
      };
      const one = nodes();
      return { lines: list().filter((s, i) => !s.hidden && (!chosen.size || chosen.has(i))).map(outline), points: one.map((n) => toStage(n.p, m)), active: -1 };
    },
    dispose() {
      observer.disconnect();
      tracking.dispose();
      cameraMap.dispose();
      overlay.remove();
      section.remove();
    },
  };
}
