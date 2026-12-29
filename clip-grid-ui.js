// The clip layers panel on the live stage: rows of video slots, three rows of
// eight to begin with. Tap a filled slot to play it over the scene (tap again to
// stop), tap an empty slot or drop a video on any slot to fill it.
import { verdict as flashVerdict } from './flash-scan.js';
import { announce } from './announce.js';
import { SAMPLE_LENGTHS, firstEmptySlot } from './live-sampler.js';
import { mountLoopMaker } from './loop-maker-ui.js';
import { mountStopMotion } from './stop-motion-ui.js';
import { mountSpatialMix } from './spatial-mix.js';
import { fxList } from './clip-fx-ui.js';
import { kitPanel } from './video-kit.js';
import { labelTarget, applyLabelColor, openLabelMenu } from './labels.js';
import {
  CLIP_BLENDS,
  CLIP_MASKS,
  CLIP_PLACES,
  CLIP_LAUNCH,
  CLIP_TRIGGERS,
  CLIP_FITS,
  CLIP_ENDS,
  CLIP_FROM,
  MAX_CLIP_BEATS,
  FX_LAYER,
  GROUP_BLENDS,
  groupOf,
  groupsNear,
  setLayerGroup,
  cleanClipOptions,
  compactClipOptions,
  addClipLayer,
  addClipColumn,
  removeClipLayer,
  removeClipColumn,
} from './clip-layers.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// host: where the panel goes. getGrid() returns the show's grid; change(grid)
// saves an edited copy. store(file) keeps a video and resolves to its asset;
// poster(asset) resolves to a small image URL or ''.
export function mountClipGrid({ host, player, getGrid, change, store, poster, onStored = null, notify, loop = null, newOptions = null, flashScans = null, scanClip = null, clipboard = null, sample = null, findOnline = null, loopSeconds = null, onChoose = null, bpm = () => 120, blobOf = null }) {
  let chosen = 1;
  const panel = el('section', 'panel clip-panel');
  panel.id = 'clip-panel';
  const title = el('div', 'panel-title');
  const heading = el('h2', null, 'Clip layers');
  const tools = el('div', 'clip-tools');
  const launch = el('select');
  launch.id = 'clip-launch';
  launch.setAttribute('aria-label', 'Start clips');
  launch.append(...CLIP_LAUNCH.map(([id, label]) => new Option(label, id)));
  const launchLabel = el('label', null, 'Start ');
  launchLabel.append(launch);
  const stopAll = el('button', 'secondary', 'Stop all');
  stopAll.id = 'clip-stop-all';
  const sizeMenu = el('select');
  sizeMenu.id = 'clip-grid-size';
  sizeMenu.setAttribute('aria-label', 'Grid size');
  sizeMenu.title = 'Add or remove layers and columns';
  // Live sampler: record the program for some bars into the next empty slot.
  const sampleLen = el('select');
  sampleLen.id = 'clip-sample-length';
  sampleLen.setAttribute('aria-label', 'Sample length');
  sampleLen.append(...SAMPLE_LENGTHS.map(([v, l]) => new Option(l, v)));
  sampleLen.value = '2';
  const sampleBtn = el('button', 'secondary', 'Sample');
  sampleBtn.id = 'clip-sample';
  sampleBtn.title = 'Record the program into the next empty slot as a loop';
  sampleBtn.hidden = sampleLen.hidden = !sample;
  sampleBtn.onclick = async () => {
    const target = firstEmptySlot(getGrid());
    if (!target) return notify('Every slot is full. Add a column or clear a slot first.');
    sampleBtn.disabled = true;
    try {
      const file = await sample(Number(sampleLen.value), (p) => (sampleBtn.textContent = 'Sampling ' + Math.round(p * 100) + '%'));
      await fill(...target, file);
    } catch (e) {
      notify('Could not sample the program. ' + e.message);
    } finally {
      sampleBtn.disabled = false;
      sampleBtn.textContent = 'Sample';
    }
  };
  const findBtn = el('button', 'secondary', 'Find online…');
  findBtn.type = 'button';
  findBtn.title = 'Search free media libraries; a chosen clip or picture goes into the next empty slot';
  findBtn.hidden = !findOnline;
  findBtn.onclick = () => (firstEmptySlot(getGrid()) ? findOnline() : notify('Every slot is full. Add a column or clear a slot first.'));
  tools.append(launchLabel, sizeMenu, sampleLen, sampleBtn, findBtn, stopAll);
  title.append(heading, tools);
  const hint = el('p', 'clip-hint', 'Tap a clip to play it over the scene, and tap it again to stop. Tap an empty slot or drop a video on a slot to fill it. Right-click a clip or layer name to rename it or give it a colour. ⋯ on a layer has its effects and its group.');
  const file = el('input');
  Object.assign(file, { type: 'file', accept: 'video/*,.mp4,.mov,.webm,.ogv,.avi', hidden: true });
  const rows = el('div', 'clip-rows');
  const inspector = el('div', 'clip-inspector');
  inspector.id = 'clip-inspector';
  inspector.hidden = true;
  panel.append(title, hint, rows, inspector, file);
  if (loopSeconds)
    mountLoopMaker(panel, {
      seconds: loopSeconds,
      notify,
      hasRoom: () => Boolean(firstEmptySlot(getGrid())),
      place: (f) => fill(...firstEmptySlot(getGrid()), f),
    });
  mountStopMotion(panel, {
    notify,
    use: (f) => {
      const slot = firstEmptySlot(getGrid());
      if (!slot) return notify('Every slot is full. Add a column or clear a slot first.');
      return fill(...slot, f);
    },
  });
  const spatialHost = el('div', 'clip-spatial-host');
  panel.insertBefore(spatialHost, inspector);
  const spatial = mountSpatialMix(spatialHost, {
    getGrid,
    label: (i) => getGrid().layers[i]?.name || 'Layer ' + (i + 1),
    setOpacity(i, value) {
      const grid = getGrid();
      if (!grid.layers[i]) return;
      grid.layers[i].opacity = value;
      const slider = rows.querySelector('#clip-opacity-' + (i + 1));
      if (slider) slider.value = value;
      change(grid, { live: true });
    },
  });
  host.append(panel);

  const posters = new Map();
  function showPoster(asset) {
    posters.set(asset.hash, '');
    poster(asset)
      .then((url) => {
        if (!url) return;
        posters.set(asset.hash, url);
        render();
      })
      .catch(() => {});
  }
  // A clip that was missing when the grid was drawn, such as one from a package still being stored.
  onStored?.(({ detail }) => {
    if (posters.get(detail) === '') showPoster({ hash: detail });
  });
  const busy = new Set();
  let selected = null; // what the inspector shows: [layer, slot], ['layer', index] or ['group', id]
  let fillTarget = null;
  const edit = (mutate) => {
    const grid = structuredClone(getGrid());
    mutate(grid);
    change(grid);
    player.sync(grid);
    player.retune?.(grid);
    render();
  };

  async function fill(layer, slot, f) {
    try {
      notify('Storing ' + f.name + '…');
      let asset = await store(f);
      const opts = compactClipOptions(cleanClipOptions(newOptions?.() || {}));
      if (opts) asset = { ...asset, opts };
      edit((g) => (g.layers[layer].slots[slot] = asset));
      notify(asset.name + ' is in layer ' + (layer + 1) + ', slot ' + (slot + 1) + '.');
      return true;
    } catch (e) {
      notify('Could not add that video. ' + e.message);
      return false;
    }
  }
  // Into the first empty slot of a layer (or of any layer); returns
  // [layer, slot], or null when the grid is full or storing failed.
  async function place(f, layer = null) {
    const grid = getGrid();
    const order = layer === null ? grid.layers.map((_, i) => i) : [layer];
    for (const l of order) {
      const slot = grid.layers[l]?.slots.findIndex((a) => !a) ?? -1;
      if (slot >= 0) return (await fill(l, slot, f)) ? [l, slot] : null;
    }
    notify((layer === null ? 'The clip grid' : 'Layer ' + (layer + 1)) + ' has no empty slot for ' + f.name + '.');
    return null;
  }
  file.onchange = () => {
    const f = file.files[0];
    if (f && fillTarget) fill(...fillTarget, f);
    file.value = '';
  };

  function slotButton(grid, layer, slot, now) {
    const asset = grid.layers[layer].slots[slot];
    const cell = el('div', 'clip-slot');
    const b = el('button', 'clip-trigger');
    // Stable ids let Learn on the Performance panel map a pad to this slot.
    b.id = 'clip-' + (layer + 1) + '-' + (slot + 1);
    b.dataset.layer = layer;
    b.dataset.slot = slot;
    if (asset) {
      if (asset.color) cell.dataset.color = asset.color;
      labelTarget(cell, () => ({
        title: 'Layer ' + (layer + 1) + ', slot ' + (slot + 1),
        name: asset.name,
        maxName: 128,
        placeholder: 'Video',
        color: asset.color,
        onApply: (next) =>
          edit((g) => {
            const a = g.layers[layer].slots[slot];
            if (!a) return;
            if (next.name) a.name = next.name;
            applyLabelColor(a, next.color);
          }),
      }));
      b.title = asset.name;
      b.setAttribute('aria-label', 'Layer ' + (layer + 1) + ': ' + asset.name);
      const img = el('img');
      img.alt = '';
      const known = posters.get(asset.hash);
      if (known) img.src = known;
      else if (known === undefined) {
        showPoster(asset);
      }
      b.append(img, el('span', null, asset.name.replace(/\.[^.]+$/, '')));
      const flash = flashScans?.get('clip:' + asset.hash);
      if (flash?.risky) {
        const warn = el('i', 'flash-mark', '⚠');
        warn.title = flashVerdict(flash);
        b.classList.add('flash-risk');
        b.append(warn);
      }
      if (now?.slot === slot) {
        b.classList.add(now.waiting ? 'waiting' : 'playing');
        b.setAttribute('aria-pressed', 'true');
        b.setAttribute('aria-label', 'Layer ' + (layer + 1) + ': ' + asset.name + (now.waiting ? ', queued for the next beat' : ', playing'));
      } else b.setAttribute('aria-pressed', 'false');
      const piano = cleanClipOptions(asset.opts).trigger === 'piano';
      if (piano) {
        // Held with the pointer: play on press, stop on release.
        b.onpointerdown = (e) => {
          if (e.button !== 0) return;
          // Starting the clip draws the grid anew, so the release is not heard on this button.
          // In a window of its own the panel gets the release there.
          const id = e.pointerId,
            view = b.ownerDocument.defaultView,
            up = (u) => {
              if (u.pointerId !== id) return;
              for (const type of ['pointerup', 'pointercancel']) view.removeEventListener(type, up, true);
              player.release(layer, slot);
            };
          for (const type of ['pointerup', 'pointercancel']) view.addEventListener(type, up, true);
          player.trigger(getGrid(), layer, slot);
        };
      }
      // A learned MIDI pad or key arrives as a click; a Piano pad then toggles.
      b.onclick = (e) => {
        if (piano && e.isTrusted) return;
        player.trigger(getGrid(), layer, slot);
      };
      const more = el('button', 'clip-edit', '⋯');
      more.id = 'clip-edit-' + (layer + 1) + '-' + (slot + 1);
      more.title = 'Clip settings for ' + asset.name;
      more.setAttribute('aria-label', more.title);
      more.setAttribute('aria-expanded', String(selected?.[0] === layer && selected?.[1] === slot));
      more.onclick = () => {
        selected = selected?.[0] === layer && selected?.[1] === slot ? null : [layer, slot];
        render();
      };
      cell.append(more);
      const remove = el('button', 'clip-remove', '×');
      remove.title = 'Remove ' + asset.name + ' from this slot';
      remove.setAttribute('aria-label', remove.title);
      remove.onclick = () => edit((g) => (g.layers[layer].slots[slot] = null));
      cell.append(b, remove);
      if (loop) {
        const prep = el('button', 'clip-loop', '⟳');
        prep.id = 'clip-loop-' + (layer + 1) + '-' + (slot + 1);
        prep.title = 'Make ' + asset.name + ' a seamless loop';
        prep.setAttribute('aria-label', prep.title);
        prep.disabled = busy.has(asset.hash);
        prep.onclick = async () => {
          busy.add(asset.hash);
          render();
          try {
            const looped = await loop(asset);
            // Every slot that held the original now plays the loop.
            edit((g) => {
              for (const l of g.layers) l.slots = l.slots.map((a) => (a?.hash === asset.hash ? looped : a));
            });
            notify(looped.name + ' replaces ' + asset.name + '. Remove it and add the original again to undo.');
          } catch (e) {
            notify('Loop prep: ' + e.message);
          } finally {
            busy.delete(asset.hash);
            render();
          }
        };
        cell.append(prep);
      }
    } else {
      b.classList.add('empty');
      b.append(el('span', null, '+'));
      b.setAttribute('aria-label', 'Add a video to layer ' + (layer + 1) + ', slot ' + (slot + 1));
      b.onclick = (e) => {
        // A learned MIDI pad or key on an empty slot does nothing: only a real
        // click opens the file picker.
        if (!e.isTrusted) return notify('Layer ' + (layer + 1) + ', slot ' + (slot + 1) + ' is empty.');
        fillTarget = [layer, slot];
        file.click();
      };
      cell.append(b);
    }
    cell.ondragover = (e) => {
      if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) {
        e.preventDefault();
        cell.classList.add('drop');
      }
    };
    cell.ondragleave = () => cell.classList.remove('drop');
    cell.ondrop = (e) => {
      e.preventDefault();
      cell.classList.remove('drop');
      const f = e.dataTransfer.files[0];
      if (f) fill(layer, slot, f);
    };
    return cell;
  }

  let lastPlaying = [];
  function render() {
    const grid = getGrid();
    const now = player.state();
    // Speak clip starts and stops for screen readers.
    grid.layers.forEach((_, layer) => {
      const playing = now[layer] && !now[layer].waiting ? now[layer].slot : null;
      if (playing === (lastPlaying[layer] ?? null)) return;
      const asset = playing === null ? null : grid.layers[layer].slots[playing];
      if (asset) announce('Layer ' + (layer + 1) + ': ' + asset.name + ' playing.');
      else if (lastPlaying[layer] != null) announce('Layer ' + (layer + 1) + ' stopped.');
      lastPlaying[layer] = playing;
    });
    launch.value = grid.launch;
    stopAll.disabled = !player.active();
    // Column launch: one button per column starts that slot on every layer.
    // A group has a row of its own that does this for its layers only.
    const columnCount = grid.layers[0]?.slots.length || 0;
    const columnRow = el('div', 'clip-column-row');
    const columnHead = el('div', 'clip-layer');
    columnHead.append(el('small', null, 'Launch column'));
    const columnButtons = el('div', 'clip-slots');
    columnButtons.style.setProperty('--clip-columns', columnCount);
    for (let slot = 0; slot < columnCount; slot++) {
      const b = el('button', 'secondary clip-column', '▶ ' + (slot + 1));
      b.type = 'button';
      b.id = 'clip-column-' + (slot + 1);
      b.dataset.slot = slot;
      b.setAttribute('aria-label', 'Launch column ' + (slot + 1));
      b.disabled = !grid.layers.some((l) => l.slots[slot]);
      b.onclick = () => {
        const n = player.triggerColumn(getGrid(), slot);
        if (!n) notify('Nothing to start in column ' + (slot + 1) + '.');
      };
      columnButtons.append(b);
    }
    columnRow.append(columnHead, columnButtons);
    rows.replaceChildren(
      columnRow,
      ...grid.layers.flatMap((settings, layer) => {
        const group = groupOf(grid, layer);
        const row = el('div', 'clip-row');
        row.dataset.layer = layer + 1;
        row.classList.toggle('chosen-layer', chosen === layer + 1);
        if (group) row.classList.add('in-group');
        row.classList.toggle('group-off', Boolean(group?.off));
        const head = el('div', 'clip-layer');
        const label = el('strong', null, 'Layer ' + (layer + 1));
        // An imported layer keeps its name from the other program.
        if (settings.name) {
          label.textContent = layer + 1 + ' ' + settings.name;
          label.title = 'Layer ' + (layer + 1) + ': ' + settings.name;
        }
        if (settings.color) row.dataset.color = settings.color;
        label.tabIndex = 0;
        label.classList.add('clip-layer-name');
        label.title = (label.title || 'Layer ' + (layer + 1)) + ' (double-click or right-click to rename and colour)';
        const layerMenu = () => ({
          title: 'Layer ' + (layer + 1),
          name: settings.name || '',
          maxName: 48,
          placeholder: 'Layer ' + (layer + 1),
          color: settings.color,
          onApply: (next) =>
            edit((g) => {
              const l = g.layers[layer];
              if (next.name) l.name = next.name;
              else delete l.name;
              applyLabelColor(l, next.color);
            }),
        });
        labelTarget(head, layerMenu);
        label.ondblclick = () => {
          const r = label.getBoundingClientRect();
          openLabelMenu(r.left, r.bottom, layerMenu(), label.ownerDocument);
        };
        label.onkeydown = (e) => {
          if (e.key !== 'Enter' && e.key !== 'F2') return;
          e.preventDefault();
          label.ondblclick();
        };
        head.append(label);
        const opacity = el('input');
        Object.assign(opacity, { type: 'range', min: 0, max: 1, step: 0.01, value: settings.opacity, id: 'clip-opacity-' + (layer + 1) });
        opacity.setAttribute('aria-label', 'Layer ' + (layer + 1) + ' opacity');
        opacity.oninput = () => {
          const grid = getGrid();
          grid.layers[layer].opacity = Number(opacity.value);
          change(grid, { live: true });
        };
        const blend = el('select');
        blend.id = 'clip-blend-' + (layer + 1);
        blend.setAttribute('aria-label', 'Layer ' + (layer + 1) + ' blend');
        blend.append(...[...CLIP_BLENDS, ...CLIP_MASKS, [FX_LAYER, 'Effects on everything below']].map(([id, label]) => new Option(label, id)));
        blend.value = settings.blend;
        blend.onchange = () => {
          // A layer of effects is nothing without them, so its settings open.
          if (blend.value === FX_LAYER) selected = ['layer', layer];
          edit((g) => (g.layers[layer].blend = blend.value));
        };
        const stop = el('button', 'secondary clip-stop', 'Stop');
        stop.id = 'clip-stop-' + (layer + 1);
        stop.setAttribute('aria-label', 'Stop layer ' + (layer + 1));
        stop.disabled = !now[layer];
        stop.onclick = () => player.stop(layer);
        const buttons = el('div', 'clip-layer-buttons');
        buttons.append(stop, moreButton('clip-layer-edit-' + (layer + 1), 'Effects and group of layer ' + (layer + 1), ['layer', layer]));
        head.append(opacity, blend, buttons);
        const slots = el('div', 'clip-slots');
        slots.style.setProperty('--clip-columns', settings.slots.length);
        for (let slot = 0; slot < settings.slots.length; slot++) slots.append(slotButton(grid, layer, slot, now[layer]));
        row.append(head, slots);
        return group && group !== groupOf(grid, layer - 1) ? [groupRow(grid, group, now), row] : [row];
      }),
    );
    renderSizeMenu(grid);
    renderInspector(grid, now);
    spatial.render();
  }
  // Opens and closes the settings of a layer or a group.
  function moreButton(id, title, target) {
    const more = el('button', 'secondary clip-more', '⋯');
    more.type = 'button';
    more.id = id;
    more.title = title;
    more.setAttribute('aria-label', title);
    const shown = selected?.[0] === target[0] && selected[1] === target[1];
    more.setAttribute('aria-expanded', String(shown));
    more.onclick = () => {
      selected = shown ? null : target;
      render();
    };
    return more;
  }
  // The row above a group's layers: its fader, Hide, Stop and column launch.
  function groupRow(grid, group, now) {
    const n = grid.groups.indexOf(group) + 1;
    const members = grid.layers.flatMap((l, i) => (l.group === group.id ? [i] : []));
    const row = el('div', 'clip-row clip-group-row');
    row.classList.toggle('group-off', Boolean(group.off));
    if (group.color) row.dataset.color = group.color;
    const head = el('div', 'clip-layer');
    const name = el('strong', 'clip-layer-name', group.name);
    name.tabIndex = 0;
    name.title = group.name + ' (double-click or right-click to rename and colour)';
    const menu = () => ({
      title: group.name,
      name: group.name,
      maxName: 48,
      placeholder: 'Group ' + group.id.slice(1),
      color: group.color,
      onApply: (next) =>
        editGroup(group.id, (g) => {
          g.name = next.name || 'Group ' + g.id.slice(1);
          applyLabelColor(g, next.color);
        }),
    });
    labelTarget(head, menu);
    name.ondblclick = () => {
      const r = name.getBoundingClientRect();
      openLabelMenu(r.left, r.bottom, menu(), name.ownerDocument);
    };
    name.onkeydown = (e) => {
      if (e.key !== 'Enter' && e.key !== 'F2') return;
      e.preventDefault();
      name.ondblclick();
    };
    const opacity = el('input');
    Object.assign(opacity, { type: 'range', min: 0, max: 1, step: 0.01, value: group.opacity, id: 'clip-group-opacity-' + n });
    opacity.setAttribute('aria-label', group.name + ' opacity');
    opacity.oninput = () => {
      const next = getGrid();
      const g = next.groups?.find((x) => x.id === group.id);
      if (!g) return;
      g.opacity = Number(opacity.value);
      change(next, { live: true });
    };
    const hide = el('button', 'secondary', group.off ? 'Show' : 'Hide');
    hide.type = 'button';
    hide.id = 'clip-group-hide-' + n;
    hide.setAttribute('aria-label', (group.off ? 'Show ' : 'Hide ') + group.name);
    hide.onclick = () =>
      editGroup(group.id, (g) => {
        if (g.off) delete g.off;
        else g.off = true;
      });
    const stop = el('button', 'secondary', 'Stop');
    stop.type = 'button';
    stop.id = 'clip-group-stop-' + n;
    stop.setAttribute('aria-label', 'Stop ' + group.name);
    stop.disabled = !members.some((i) => now[i]);
    stop.onclick = () => members.forEach((i) => player.stop(i));
    const buttons = el('div', 'clip-layer-buttons');
    buttons.append(hide, stop, moreButton('clip-group-edit-' + n, 'Effects and blend of ' + group.name, ['group', group.id]));
    head.append(name, opacity, buttons);
    const columns = el('div', 'clip-slots');
    const count = grid.layers[0].slots.length;
    columns.style.setProperty('--clip-columns', count);
    for (let slot = 0; slot < count; slot++) {
      const b = el('button', 'secondary clip-column', '▶ ' + (slot + 1));
      b.type = 'button';
      b.id = 'clip-group-' + n + '-column-' + (slot + 1);
      b.setAttribute('aria-label', 'Launch column ' + (slot + 1) + ' of ' + group.name);
      b.disabled = !members.some((i) => grid.layers[i].slots[slot]);
      b.onclick = () => {
        if (!player.triggerColumn(getGrid(), slot, { group: group.id })) notify('Nothing to start in column ' + (slot + 1) + ' of ' + group.name + '.');
      };
      columns.append(b);
    }
    row.append(head, columns);
    return row;
  }
  const editGroup = (id, mutate) =>
    edit((grid) => {
      const group = grid.groups?.find((g) => g.id === id);
      if (group) mutate(group);
    });
  // One menu for the grid's size: the options that cannot apply are disabled.
  function renderSizeMenu(grid) {
    const emptyLayer = grid.layers.findLastIndex((l) => !l.slots.some(Boolean));
    const options = [
      ['', grid.layers.length + ' layers × ' + (grid.layers[0]?.slots.length || 0) + ' columns', true],
      ['add-layer', 'Add a layer', !addClipLayer(grid)],
      ['add-column', 'Add a column', !addClipColumn(grid)],
      ['remove-layer', 'Remove an empty layer', emptyLayer < 0 || !removeClipLayer(grid, emptyLayer)],
      ['remove-column', 'Remove the last column', !removeClipColumn(grid)],
    ];
    sizeMenu.replaceChildren(
      ...options.map(([value, text, disabled]) => {
        const o = new Option(text, value);
        o.disabled = disabled && value !== '';
        return o;
      }),
    );
    sizeMenu.value = '';
  }
  sizeMenu.onchange = () => {
    const grid = getGrid();
    const action = sizeMenu.value;
    sizeMenu.value = '';
    const emptyLayer = grid.layers.findLastIndex((l) => !l.slots.some(Boolean));
    const next =
      action === 'add-layer'
        ? addClipLayer(grid)
        : action === 'add-column'
          ? addClipColumn(grid)
          : action === 'remove-layer'
            ? removeClipLayer(grid, emptyLayer)
            : action === 'remove-column'
              ? removeClipColumn(grid)
              : null;
    if (!next) return render();
    // A layer that moves down stops: its clip now belongs to another row.
    if (action === 'remove-layer') player.stopAll();
    replaceGrid(next);
  };
  const replaceGrid = (next) =>
    edit((g) => {
      for (const key of Object.keys(g)) delete g[key];
      Object.assign(g, next);
    });
  // ── Clip inspector ─────────────────────────────────────────────────
  const field = (label, input) => {
    const l = el('label', 'clip-field');
    l.append(el('span', null, label), input);
    return l;
  };
  const selectOf = (id, list, value) => {
    const s = el('select');
    s.id = id;
    s.append(...list.map(([v, label]) => new Option(label, v)));
    s.value = value;
    return s;
  };
  const numberOf = (id, value, min, max, step) => {
    const n = el('input');
    Object.assign(n, { type: 'number', id, min, max, step, value });
    return n;
  };
  const clock = (t) => (Number.isFinite(t) ? Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0') : '–');
  let timeText = null,
    kitOpen = false,
    paintPads = () => {};
  function inspectorHead(text) {
    const head = el('div', 'clip-inspector-head');
    timeText = el('span', 'clip-time');
    timeText.id = 'clip-time';
    const close = el('button', 'icon-button', '×');
    close.title = close.ariaLabel = 'Close clip settings';
    close.onclick = () => {
      selected = null;
      render();
    };
    head.append(el('strong', null, text), timeText, close);
    return head;
  }
  const layerEffects = (grid, layer) =>
    fxList({
      id: 'layer-fx',
      title: 'Effects on layer ' + (layer + 1),
      list: grid.layers[layer].fx,
      notify,
      onChange: (fx) =>
        edit((g) => {
          if (fx.length) g.layers[layer].fx = fx;
          else delete g.layers[layer].fx;
        }),
    });
  function showInspector(...parts) {
    inspector.replaceChildren(...parts);
    inspector.hidden = false;
  }
  function layerSettings(grid, layer) {
    const near = groupsNear(grid, layer).map((g) => [g.id, g.name]);
    const pick = selectOf('clip-layer-group', [['', 'None'], ...near, ['new', 'A new group']], groupOf(grid, layer)?.id || '');
    pick.onchange = () => replaceGrid(setLayerGroup(getGrid(), layer, pick.value));
    const fields = el('div', 'clip-inspector-grid');
    fields.append(field('Group', pick));
    const effects = layerEffects(grid, layer);
    effects.open = true;
    const about = el('p', 'clip-field-note', 'A layer can join the group of the layer above or below it. The group gets its own fader, effects and column buttons.');
    showInspector(inspectorHead('Layer ' + (layer + 1) + (grid.layers[layer].name ? ': ' + grid.layers[layer].name : '')), fields, about, effects);
  }
  function groupSettings(group) {
    const blend = selectOf('clip-group-blend', GROUP_BLENDS, group.blend);
    blend.onchange = () => editGroup(group.id, (g) => (g.blend = blend.value));
    const fields = el('div', 'clip-inspector-grid');
    fields.append(field('Blend', blend));
    const effects = fxList({
      id: 'group-fx',
      title: 'Effects on ' + group.name,
      list: group.fx,
      notify,
      onChange: (fx) =>
        editGroup(group.id, (g) => {
          if (fx.length) g.fx = fx;
          else delete g.fx;
        }),
    });
    effects.open = true;
    const apart = el('button', 'text-button', 'Ungroup');
    apart.id = 'clip-ungroup';
    apart.onclick = () => {
      selected = null;
      const next = structuredClone(getGrid());
      for (const l of next.layers) if (l.group === group.id) delete l.group;
      next.groups = next.groups.filter((g) => g.id !== group.id);
      if (!next.groups.length) delete next.groups;
      replaceGrid(next);
    };
    const marks = el('div', 'clip-inspector-marks');
    marks.append(apart);
    showInspector(inspectorHead(group.name), fields, effects, marks);
  }
  function renderInspector(grid, now) {
    // The settings are drawn anew when a clip starts; the pad being played keeps the keys.
    const held = inspector.contains(inspector.ownerDocument.activeElement) ? inspector.ownerDocument.activeElement.id : '';
    drawInspector(grid, now);
    if (held.startsWith('clip-pad-')) inspector.querySelector('#' + held)?.focus({ preventScroll: true });
  }
  function drawInspector(grid, now) {
    if (selected?.[0] === 'layer' && grid.layers[selected[1]]) return layerSettings(grid, selected[1]);
    const group = selected?.[0] === 'group' && grid.groups?.find((g) => g.id === selected[1]);
    if (group) return groupSettings(group);
    const asset = selected && grid.layers[selected[0]]?.slots[selected[1]];
    if (!asset) {
      selected = null;
      inspector.hidden = true;
      inspector.replaceChildren();
      timeText = null;
      return;
    }
    const [layer, slot] = selected;
    const o = cleanClipOptions(asset.opts);
    const set = (patch) =>
      edit((g) => {
        const a = g.layers[layer].slots[slot];
        const opts = compactClipOptions({ ...cleanClipOptions(a.opts), ...patch });
        if (opts) a.opts = opts;
        else delete a.opts;
      });
    const head = inspectorHead('Layer ' + (layer + 1) + ', slot ' + (slot + 1) + ': ' + asset.name);
    const trig = selectOf('clip-opt-trigger', CLIP_TRIGGERS, o.trigger);
    trig.onchange = () => set({ trigger: trig.value });
    const start = selectOf('clip-opt-launch', [['grid', 'As the grid'], ...CLIP_LAUNCH], o.launch);
    start.onchange = () => set({ launch: start.value });
    const speed = numberOf('clip-opt-speed', o.speed, 0.1, 4, 0.05);
    speed.onchange = () => set({ speed: Number(speed.value) });
    speed.disabled = o.beats > 0;
    const beats = numberOf('clip-opt-beats', o.beats, 0, MAX_CLIP_BEATS, 1);
    beats.title = 'Stretches the clip to this many beats and follows the tempo; 0 plays it at its own speed';
    beats.onchange = () => set({ beats: Number(beats.value) });
    const from = selectOf('clip-opt-from', CLIP_FROM, o.from);
    from.onchange = () => set({ from: from.value });
    const fit = selectOf('clip-opt-fit', CLIP_FITS, o.fit);
    fit.onchange = () => set({ fit: fit.value });
    const end = selectOf('clip-opt-end', CLIP_ENDS, o.end);
    end.onchange = () => set({ end: end.value });
    const opacity = el('input');
    Object.assign(opacity, { type: 'range', id: 'clip-opt-opacity', min: 0, max: 1, step: 0.01, value: o.opacity });
    opacity.dataset.default = 1;
    opacity.onchange = () => set({ opacity: Number(opacity.value) });
    const blend = selectOf('clip-opt-blend', [['layer', "Layer's blend"], ...CLIP_BLENDS], o.blend);
    blend.onchange = () => set({ blend: blend.value });
    const max = asset.duration || 86400;
    const tin = numberOf('clip-opt-in', o.in, 0, max, 0.1);
    tin.onchange = () => set({ in: Number(tin.value) });
    const tout = numberOf('clip-opt-out', o.out, 0, max, 0.1);
    tout.title = '0 plays to the end of the clip';
    tout.onchange = () => set({ out: Number(tout.value) });
    const markIn = el('button', 'secondary', 'Set in here');
    markIn.title = 'Use the playing position as the in point';
    const markOut = el('button', 'secondary', 'Set out here');
    markOut.title = 'Use the playing position as the out point';
    const playingHere = now[layer]?.slot === slot ? now[layer] : null;
    markIn.disabled = markOut.disabled = !playingHere;
    markIn.onclick = () => set({ in: Math.round((player.state()[layer]?.time || 0) * 10) / 10 });
    markOut.onclick = () => set({ out: Math.round((player.state()[layer]?.time || 0) * 10) / 10 });
    const checked = flashScans?.get('clip:' + asset.hash);
    const flashBtn = el('button', 'secondary', checked ? 'Check again for flashes' : 'Check for flashes');
    flashBtn.id = 'clip-flash-check';
    flashBtn.hidden = !scanClip;
    const flashOut = el('span', 'clip-flash-result', checked ? flashVerdict(checked) : '');
    flashOut.id = 'clip-flash-result';
    flashOut.setAttribute('role', 'status');
    flashBtn.onclick = async () => {
      flashBtn.disabled = true;
      flashOut.textContent = 'Checking ' + asset.name + '…';
      try {
        const r = await scanClip(asset);
        flashScans?.set('clip:' + asset.hash, r);
        notify(asset.name + ': ' + flashVerdict(r));
        render();
      } catch (e) {
        flashOut.textContent = 'Could not check this clip. ' + e.message;
        flashBtn.disabled = false;
      }
    };
    const size = numberOf('clip-opt-size', Math.round(o.size * 100), 10, 100, 5);
    size.title = '100% fills the frame; smaller makes a picture-in-picture box';
    size.onchange = () => set({ size: Number(size.value) / 100 });
    const place = selectOf('clip-opt-place', CLIP_PLACES, o.place);
    place.disabled = o.size >= 1;
    place.onchange = () => set({ place: place.value });
    const column = el('input');
    Object.assign(column, { type: 'checkbox', id: 'clip-opt-column', checked: o.column });
    column.onchange = () => set({ column: column.checked });
    const reset = el('button', 'text-button', 'Reset clip settings');
    reset.onclick = () => set({ ...cleanClipOptions({}), fx: [], kit: null });
    const grid2 = el('div', 'clip-inspector-grid');
    grid2.append(
      field('Trigger', trig),
      field('Start', start),
      field('Begins at', from),
      field('Speed ×', speed),
      field('Length in beats', beats),
      field('Fit', fit),
      field('At the end', end),
      field('Opacity', opacity),
      field('Blend', blend),
      field('In (s)', tin),
      field('Out (s)', tout),
      field('Size %', size),
      field('Place', place),
      field('Starts with its column', column),
    );
    const marks = el('div', 'clip-inspector-marks');
    marks.append(markIn, markOut, reset, flashBtn, flashOut);
    // Copy these clip settings, paste onto this clip or every clip on the layer.
    if (clipboard) {
      const copy = el('button', 'text-button', 'Copy settings');
      copy.id = 'clip-copy';
      const paste = el('button', 'text-button', 'Paste settings');
      paste.id = 'clip-paste';
      const pasteLayer = el('button', 'text-button', 'Paste to whole layer');
      pasteLayer.id = 'clip-paste-layer';
      paste.disabled = pasteLayer.disabled = !clipboard.has('clip-settings');
      copy.onclick = () => {
        clipboard.copy('clip-settings', cleanClipOptions(asset.opts));
        notify('Copied the settings of ' + asset.name + '.');
        render();
      };
      const pasteTo = (slots) =>
        edit((g) => {
          const opts = compactClipOptions(cleanClipOptions(clipboard.get('clip-settings') || {}));
          for (const k of slots) {
            const a = g.layers[layer].slots[k];
            if (!a) continue;
            if (opts) a.opts = { ...opts };
            else delete a.opts;
          }
        });
      paste.onclick = () => {
        pasteTo([slot]);
        notify('Pasted the clip settings onto ' + asset.name + '.');
      };
      pasteLayer.onclick = () => {
        pasteTo(grid.layers[layer].slots.map((_, k) => k));
        notify('Pasted the clip settings onto every clip in layer ' + (layer + 1) + '.');
      };
      marks.append(copy, paste, pasteLayer);
    }
    const clipFx = fxList({ id: 'clip-fx', title: 'Effects on this clip', list: o.fx, notify, onChange: (fx) => set({ fx }) });
    const pieces = kitPanel({
      kit: o.kit || null,
      start: o.in,
      end: o.out || asset.duration || now[layer]?.duration || 10,
      bpm,
      open: kitOpen,
      onToggle: (open) => (kitOpen = open),
      blob: () => blobOf(asset),
      hit: (i, loud) => player.hit(getGrid(), layer, slot, i, loud),
      release: (i) => player.letGoOf(layer, slot, i),
      now() {
        const p = player.state()[layer];
        return p?.slot === slot && !p.waiting ? p.time : null;
      },
      change: (kit) => set({ kit }),
      notify,
    });
    paintPads = pieces.paint;
    showInspector(head, grid2, pieces.box, clipFx, layerEffects(grid, layer), marks);
    tick();
  }
  function tick() {
    if (!timeText || typeof selected?.[0] !== 'number') return;
    const p = player.state()[selected[0]];
    paintPads(p && p.slot === selected[1] ? p.piece : null);
    timeText.textContent =
      p && p.slot === selected[1] ? (p.waiting ? 'Waiting to start' : clock(p.time) + ' / ' + clock(p.duration)) : 'Not playing';
  }
  setInterval(tick, 100);

  launch.onchange = () => edit((g) => (g.launch = launch.value));
  stopAll.onclick = () => player.stopAll();
  render();
  // The layer touched last is the chosen one: mappings can follow it (controller-pages.js).
  function choose(n) {
    if (n === chosen) return;
    chosen = n;
    for (const row of rows.querySelectorAll('.clip-row[data-layer]')) row.classList.toggle('chosen-layer', Number(row.dataset.layer) === n);
    onChoose?.(n);
  }
  for (const type of ['pointerdown', 'focusin'])
    rows.addEventListener(
      type,
      (e) => {
        const row = e.target.closest?.('.clip-row[data-layer]');
        if (row) choose(Number(row.dataset.layer));
      },
      true,
    );
  const count = () => getGrid().layers.length;
  return {
    render,
    place,
    element: panel,
    chosenLayer: () => (chosen <= count() ? chosen : 1),
    chooseLayer: (step) => choose(((Math.min(chosen, count()) - 1 + step + count()) % count()) + 1),
  };
}
