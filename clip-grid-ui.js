// The clip layers panel on the live stage: three rows of eight video slots. Tap a
// filled slot to play it over the scene (tap again to stop), tap an empty slot or
// drop a video on any slot to fill it.
import { CLIP_BLENDS, CLIP_LAUNCH, CLIP_LAYERS, CLIP_SLOTS } from './clip-layers.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// host: where the panel goes. getGrid() returns the show's grid; change(grid)
// saves an edited copy. store(file) keeps a video and resolves to its asset;
// poster(asset) resolves to a small image URL or ''.
export function mountClipGrid({ host, player, getGrid, change, store, poster, notify, loop = null }) {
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
  tools.append(launchLabel, stopAll);
  title.append(heading, tools);
  const hint = el('p', 'clip-hint', 'Tap a clip to play it over the scene, and tap it again to stop. Tap an empty slot or drop a video on a slot to fill it.');
  const file = el('input');
  Object.assign(file, { type: 'file', accept: 'video/*,.mp4,.webm,.ogv,.avi', hidden: true });
  const rows = el('div', 'clip-rows');
  panel.append(title, hint, rows, file);
  host.append(panel);

  const posters = new Map();
  const busy = new Set();
  let fillTarget = null;
  const edit = (mutate) => {
    const grid = structuredClone(getGrid());
    mutate(grid);
    change(grid);
    player.sync(grid);
    render();
  };

  async function fill(layer, slot, f) {
    try {
      notify('Storing ' + f.name + '…');
      const asset = await store(f);
      edit((g) => (g.layers[layer].slots[slot] = asset));
      notify(asset.name + ' is in layer ' + (layer + 1) + ', slot ' + (slot + 1) + '.');
    } catch (e) {
      notify('Could not add that video. ' + e.message);
    }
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
      b.title = asset.name;
      b.setAttribute('aria-label', 'Layer ' + (layer + 1) + ': ' + asset.name);
      const img = el('img');
      img.alt = '';
      const known = posters.get(asset.hash);
      if (known) img.src = known;
      else if (known === undefined) {
        posters.set(asset.hash, '');
        poster(asset)
          .then((url) => {
            posters.set(asset.hash, url || '');
            if (url) render();
          })
          .catch(() => {});
      }
      b.append(img, el('span', null, asset.name.replace(/\.[^.]+$/, '')));
      if (now?.slot === slot) {
        b.classList.add(now.waiting ? 'waiting' : 'playing');
        b.setAttribute('aria-pressed', 'true');
      } else b.setAttribute('aria-pressed', 'false');
      b.onclick = () => player.trigger(getGrid(), layer, slot);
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

  function render() {
    const grid = getGrid();
    const now = player.state();
    launch.value = grid.launch;
    stopAll.disabled = !player.active();
    rows.replaceChildren(
      ...Array.from({ length: CLIP_LAYERS }, (_, layer) => {
        const row = el('div', 'clip-row');
        const settings = grid.layers[layer];
        const head = el('div', 'clip-layer');
        head.append(el('strong', null, 'Layer ' + (layer + 1)));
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
        blend.append(...CLIP_BLENDS.map(([id, label]) => new Option(label, id)));
        blend.value = settings.blend;
        blend.onchange = () => edit((g) => (g.layers[layer].blend = blend.value));
        const stop = el('button', 'secondary clip-stop', 'Stop');
        stop.id = 'clip-stop-' + (layer + 1);
        stop.setAttribute('aria-label', 'Stop layer ' + (layer + 1));
        stop.disabled = !now[layer];
        stop.onclick = () => player.stop(layer);
        head.append(opacity, blend, stop);
        const slots = el('div', 'clip-slots');
        for (let slot = 0; slot < CLIP_SLOTS; slot++) slots.append(slotButton(grid, layer, slot, now[layer]));
        row.append(head, slots);
        return row;
      }),
    );
  }
  launch.onchange = () => edit((g) => (g.launch = launch.value));
  stopAll.onclick = () => player.stopAll();
  render();
  return { render, element: panel };
}
