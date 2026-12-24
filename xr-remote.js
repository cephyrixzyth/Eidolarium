// VR and AR on the remote page: a headset runs and maps a studio that is on
// another computer. The page holds the PIN or sign-in; this file only turns its
// state and commands into what the XR workspace asks for (xr-stage.js).
import { mountXrStage } from './xr-stage.js';

const LOOK = [['control.intensity', 'Intensity'], ['control.scale', 'Scale'], ['control.motion', 'Motion'], ['control.hue', 'Hue shift']];
const PICTURE_MS = 200;

// Sends one at a time and only the newest waiting value for each key, so a slow
// network never lets an older position land after a newer one.
export function createLatest(send) {
  const waiting = new Map();
  let busy = false;
  async function run() {
    if (busy) return;
    busy = true;
    while (waiting.size) {
      const [key, value] = waiting.entries().next().value;
      waiting.delete(key);
      try {
        await send(value);
      } catch {
        /* The page reports a lost connection itself. */
      }
    }
    busy = false;
  }
  return (key, value) => {
    waiting.set(key, value);
    void run();
  };
}

export function remoteWorkspace({ getState, send }) {
  const latest = createLatest(send);
  // Values just set by hand, shown until the studio has answered with them.
  const own = new Map();
  const shown = (key, value) => {
    const mine = own.get(key);
    return mine && performance.now() - mine.at < 700 ? mine.value : value;
  };
  const set = (key, value, command) => {
    own.set(key, { value, at: performance.now() });
    latest(key, command);
  };
  const map = (key, command) => latest(key, { type: 'mapping', ...command });
  let point = null;
  return {
    setMacro: (index, value) => set('macro' + index, value, { type: 'macro', index, value }),
    getMacro: (index) => shown('macro' + index, getState().macros?.[index]?.value ?? 0),
    takeCue: (direction) => void send({ type: 'action', id: direction > 0 ? 'nextCue' : 'prevCue' }),
    cues: {
      list: () => getState().cues ?? [],
      live: () => getState().cueIndex ?? -1,
      take: (index) => void send({ type: 'cue', index }),
      params: () => LOOK.map(([key, label]) => {
        const value = shown(key, getState().controls?.[key] ?? 0);
        return { label, value, text: key === 'control.hue' ? Math.round(360 * value) + '°' : Math.round(100 * value) + '%' };
      }),
      setParam: (index, value) => LOOK[index] && set(LOOK[index][0], value, { type: 'set', target: LOOK[index][0], value, normalized: true }),
    },
    mapping: {
      view: () => getState().mapping ?? null,
      move(shape, index, [x, y]) {
        point = { op: 'move', shape, index, x, y };
        map('point', point);
        return true;
      },
      commit() {
        if (point) map('point', { ...point, done: true });
        point = null;
      },
      // Checked by the studio; what it made shows up in its next state.
      add(points) {
        void send({ type: 'mapping', op: 'add', points });
        return true;
      },
      output: (by) => map('output', { op: 'output', by }),
      grid: () => map('grid', { op: 'grid' }),
      undo: () => map('undo', { op: 'undo' }),
      raster: (on) => map('raster', { op: 'raster', on }),
    },
  };
}

export async function mountRemoteXr(host, { getState, send, pictureUrl, notify }) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [640, 360];
  let loading = false, last = -Infinity;
  // Fetched from the XR frame loop: a headset may stop the page's own timers.
  function keepDrawing() {
    const now = performance.now();
    if (loading || now - last < PICTURE_MS) return;
    loading = true;
    last = now;
    const picture = new Image();
    picture.onload = () => {
      loading = false;
      if (canvas.width !== picture.naturalWidth || canvas.height !== picture.naturalHeight)
        [canvas.width, canvas.height] = [picture.naturalWidth, picture.naturalHeight];
      canvas.getContext('2d').drawImage(picture, 0, 0);
    };
    picture.onerror = () => (loading = false);
    picture.src = pictureUrl();
  }
  await mountXrStage(host, { ...remoteWorkspace({ getState, send }), getCanvas: () => canvas, notify, keepDrawing });
}
