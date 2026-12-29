// Cues for single outputs: a cue can put another scene, black, or what was
// there before on one projector or screen, with a transition of its own, while
// the other outputs follow the program.
import { createMixer } from './deck.js';
import { TRANSITIONS } from './cue-timing.js';
import { FULL_CROP, MAX_OUTPUTS, outputChanges, routedOutputs } from './cue-outputs.js';

export const SHOWS = [
  ['black', 'Black'],
  ['hold', 'What it shows now'],
];

const surface = (w, h) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  return { canvas, ctx: canvas.getContext('2d', { alpha: false }) };
};

/**
 * getMaster(): the program canvas. getCrop(n): the part of it that output n
 * shows. create(scene, size): a deck. dim(): 0 to 1, the master level that the
 * program already has.
 */
export function createOutputCues({ getMaster, getCrop, create, sceneById, dim = () => 1, onError = () => {}, mixerFor = createMixer }) {
  const channels = new Map();
  // Outputs with a playlist of their own, and the scene it is at (output-lists.js).
  // To them that scene is what "back to the program" means.
  const lists = new Map();
  const sizeOf = (n) => {
    const master = getMaster(),
      [, , w, h] = getCrop(n) || FULL_CROP;
    return [Math.max(2, Math.round(master.width * w)), Math.max(2, Math.round(master.height * h))];
  };
  function programDeck(n) {
    const { canvas, ctx } = surface(...sizeOf(n));
    return {
      canvas,
      render() {
        const master = getMaster(),
          [x, y, w, h] = getCrop(n) || FULL_CROP;
        ctx.drawImage(master, x * master.width, y * master.height, w * master.width, h * master.height, 0, 0, canvas.width, canvas.height);
      },
      dispose: () => (canvas.width = 1),
    };
  }
  function ownDeck(deck, size) {
    const { canvas, ctx } = surface(...size);
    return {
      canvas,
      render(t, a) {
        if (deck) {
          deck.render(t, a);
          ctx.drawImage(deck.canvas, 0, 0, canvas.width, canvas.height);
        }
        const level = dim();
        if (level < 1 || !deck) {
          ctx.fillStyle = 'rgba(0,0,0,' + (deck ? 1 - level : 1) + ')';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      },
      dispose() {
        deck?.dispose();
        canvas.width = 1;
      },
    };
  }
  function channel(n) {
    let c = channels.get(n);
    if (!c) {
      const { canvas } = surface(...sizeOf(n));
      c = { canvas, showing: 'program', mixer: mixerFor(canvas, { onSceneError: (deck, e) => onError(n, e) }) };
      c.mixer.take(programDeck(n), 0);
      channels.set(n, c);
    }
    return c;
  }
  function drop(n) {
    channels.get(n)?.mixer.dispose();
    channels.delete(n);
  }
  return {
    /** Which outputs the cue list uses: they get a picture of their own from the start. */
    use(cues) {
      const wanted = new Set([...routedOutputs(cues), ...lists.keys()]);
      for (const n of channels.keys()) if (!wanted.has(n)) drop(n);
      for (const n of wanted) channel(n);
    },
    take(cue, fade, style = {}) {
      for (const change of outputChanges(cue, new Map([...channels].map(([n, c]) => [n, c.showing])))) {
        const c = channel(change.n),
          size = sizeOf(change.n);
        let next;
        try {
          const listed = change.key === 'program' && lists.get(change.n);
          if (listed) next = ownDeck(create(listed, size), size);
          else if (change.key === 'program') next = programDeck(change.n);
          else {
            const scene = change.scene && sceneById(change.scene);
            if (change.scene && !scene) throw new Error('the scene is no longer in this show');
            next = ownDeck(scene ? create(scene, size) : null, size);
          }
        } catch (e) {
          onError(change.n, e);
          continue;
        }
        c.showing = change.key;
        c.mixer.take(next, fade === null ? 0 : (change.fade ?? fade), { transition: change.transition || style.transition, curve: style.curve });
      }
    },
    render(t, dt, audio) {
      for (const c of channels.values()) c.mixer.render(t, dt, audio, false);
    },
    /** The whole picture for output n, or null when it simply shows its part of the program. */
    frame: (n) => channels.get(n)?.canvas || null,
    showing: (n) => channels.get(n)?.showing || 'program',
    /** Which outputs have a playlist. One that has it no longer goes back to the program. */
    follow(ns) {
      for (const n of ns)
        if (!lists.has(n)) {
          lists.set(n, null);
          channel(n);
        }
      for (const [n, scene] of [...lists])
        if (!ns.includes(n)) {
          lists.delete(n);
          const c = channels.get(n);
          if (scene && c?.showing === 'program') c.mixer.take(programDeck(n), 0);
        }
    },
    /** The picture of an output that does not follow the program, or null. */
    picture: (n) => channels.get(n)?.canvas || null,
    /** No cue holds the output, so its playlist is on it. */
    following: (n) => lists.has(n) && (channels.get(n)?.showing || 'program') === 'program',
    /** The playlist has put a scene on it. */
    listed: (n) => !!lists.get(n),
    step(n, scene, fade, transition) {
      if (!lists.has(n)) return;
      const c = channel(n);
      if (c.showing === 'program') {
        const size = sizeOf(n);
        c.mixer.take(ownDeck(create(scene, size), size), fade, { transition });
      }
      lists.set(n, scene);
    },
    reset() {
      for (const n of [...channels.keys()]) drop(n);
      lists.clear();
    },
  };
}

/** The rows in a cue's options. scenes(): [[id, name]]. */
export function cueOutputRows(cue, { scenes, transitions = TRANSITIONS, onChange, label = '' }) {
  const box = document.createElement('div');
  box.className = 'cue-sends cue-outputs';
  const pick = (options, value, name, set) => {
    const s = document.createElement('select');
    s.append(...options.map(([v, l]) => new Option(l, v)));
    s.value = value;
    s.setAttribute('aria-label', label + name);
    s.onchange = () => {
      set(s.value);
      render();
      onChange();
    };
    return s;
  };
  function render() {
    const list = cue.outputs || [];
    const rows = list.map((o, i) => {
      const row = document.createElement('span');
      row.className = 'cue-output';
      const free = Array.from({ length: MAX_OUTPUTS }, (_, n) => n).filter((n) => n === o.n || !list.some((r) => r.n === n));
      const shows = pick([], '', 'output shows', (v) => {
        delete o.scene;
        if (v.startsWith('scene:')) Object.assign(o, { show: 'scene', scene: v.slice(6) });
        else o.show = v;
      });
      const now = o.scene ? 'scene:' + o.scene : o.show;
      const all = scenes();
      const group = document.createElement('optgroup');
      group.label = 'Scenes';
      group.append(...all.map(([id, name]) => new Option(name, 'scene:' + id)));
      if (o.scene && !all.some(([id]) => id === o.scene)) group.append(new Option('Missing scene', now));
      shows.append(...SHOWS.map(([v, l]) => new Option(l, v)), group);
      shows.value = now;
      const fade = document.createElement('input');
      Object.assign(fade, { type: 'number', min: 0, max: 60, step: 0.1, placeholder: 'Cue', value: o.fade ?? '', title: 'Seconds. Empty uses the fade time of the cue.' });
      fade.setAttribute('aria-label', label + 'output fade time in seconds');
      fade.onchange = () => {
        const v = Number(fade.value);
        if (fade.value !== '' && v >= 0 && v <= 60) o.fade = Math.round(v * 100) / 100;
        else delete o.fade;
        fade.value = o.fade ?? '';
        onChange();
      };
      const known = transitions.some(([id]) => id === o.transition) || !o.transition ? [] : [[o.transition, o.transition.replace('gl:', '')]];
      const how = pick([['', 'Transition of the cue'], ...transitions, ...known], o.transition || '', 'output transition', (v) => {
        if (v) o.transition = v;
        else delete o.transition;
      });
      const remove = document.createElement('button');
      Object.assign(remove, { type: 'button', className: 'text-button', textContent: 'Remove' });
      remove.setAttribute('aria-label', label + 'remove output ' + (o.n + 1));
      remove.onclick = () => {
        cue.outputs = list.filter((r) => r !== o);
        if (!cue.outputs.length) delete cue.outputs;
        render();
        onChange();
      };
      row.append(pick(free.map((n) => [String(n), 'Output ' + (n + 1)]), String(o.n), 'output', (v) => (o.n = Number(v))), shows, fade, how, remove);
      return row;
    });
    if (list.length < MAX_OUTPUTS) {
      const add = document.createElement('button');
      Object.assign(add, { type: 'button', className: 'text-button cue-output-add', textContent: 'Add an output' });
      add.onclick = () => {
        const n = Array.from({ length: MAX_OUTPUTS }, (_, k) => k).find((k) => !list.some((r) => r.n === k));
        cue.outputs = [...list, { n, show: 'black' }];
        render();
        onChange();
      };
      rows.push(add);
    }
    box.replaceChildren(...rows);
  }
  render();
  return box;
}
