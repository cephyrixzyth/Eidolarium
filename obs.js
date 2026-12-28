// OBS Studio over its own WebSocket server (Tools › WebSocket Server Settings,
// protocol 5): what a cue can ask of it, and the connection. The studio
// connects straight from the browser. The panel is in obs-ui.js.

export const OBS_PORT = 4455;
// Scenes and outputs only; meters and the like would flood the connection.
const EVENTS = 4 | 64;

const NAMED = {
  'record start': ['StartRecord'],
  'record stop': ['StopRecord'],
  'record pause': ['PauseRecord'],
  'record resume': ['ResumeRecord'],
  'record split': ['SplitRecordFile'],
  'stream start': ['StartStream'],
  'stream stop': ['StopStream'],
  'replay start': ['StartReplayBuffer'],
  'replay stop': ['StopReplayBuffer'],
  'replay save': ['SaveReplayBuffer'],
  'camera start': ['StartVirtualCam'],
  'camera stop': ['StopVirtualCam'],
  'transition': ['TriggerStudioModeTransition'],
};
export const OBS_HELP =
  'OBS takes scene and its name, preview and its name, record or stream start or stop, record pause, resume or split, replay start, stop or save, camera start or stop, transition, show or hide and a source, mute or unmute and an input, volume, a level from 0 to 100 and an input, or request and its name.';

// "scene Main" and the like as { request, data }, or null when it is not known.
// `data.find` names a source that first has to be looked up in the running scene.
export function obsOrder(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ');
  if (Object.hasOwn(NAMED, t.toLowerCase())) return { request: NAMED[t.toLowerCase()][0], data: {} };
  const m = /^(scene|preview|show|hide|mute|unmute)\s(.+)$/i.exec(t);
  if (m) {
    const word = m[1].toLowerCase(),
      name = m[2];
    if (word === 'scene') return { request: 'SetCurrentProgramScene', data: { sceneName: name } };
    if (word === 'preview') return { request: 'SetCurrentPreviewScene', data: { sceneName: name } };
    if (word === 'show' || word === 'hide') return { request: 'SetSceneItemEnabled', data: { find: name, sceneItemEnabled: word === 'show' } };
    return { request: 'SetInputMute', data: { inputName: name, inputMuted: word === 'mute' } };
  }
  const volume = /^volume\s(\d{1,3})\s(.+)$/i.exec(t);
  if (volume && Number(volume[1]) <= 100) return { request: 'SetInputVolume', data: { inputName: volume[2], inputVolumeMul: (Number(volume[1]) / 100) ** 3 } };
  const raw = /^request\s([A-Za-z]{3,60})(?:\s(\{.*\}))?$/.exec(t);
  if (raw)
    try {
      return { request: raw[1], data: raw[2] ? JSON.parse(raw[2]) : {} };
    } catch {
      return null;
    }
  return null;
}

// The cue a new OBS scene stands for: the one with its name, or "cue 3". -1 for none.
export function cueForScene(name, cueNames) {
  const plain = (s) => String(s).trim().toLowerCase();
  const at = cueNames.findIndex((n) => plain(n) === plain(name));
  if (at >= 0) return at;
  const number = /^cue\s+(\d{1,4})$/i.exec(String(name).trim());
  return number && cueNames[Number(number[1]) - 1] !== undefined ? Number(number[1]) - 1 : -1;
}

export async function obsAuth(password, { salt, challenge }, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error('The browser signs in to OBS only when the studio is open on this computer or over HTTPS.');
  const hash = async (s) => btoa(String.fromCharCode(...new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(s)))));
  return hash((await hash(password + salt)) + challenge);
}

// getOptions() gives { host, port, password }; an empty host is off. onScene(name)
// hears scene changes that did not come from here.
export function createObs({ getOptions, onScene = () => {}, onChange = () => {}, Socket = globalThis.WebSocket, now = () => performance.now() }) {
  const state = { status: 'off', message: '', scenes: [], scene: '', recording: false, paused: false, streaming: false };
  let socket = null,
    retry = 0,
    tries = 0,
    id = 0;
  const waiting = new Map();
  const own = new Map(); // scene name → when this studio asked for it
  const set = (patch) => {
    Object.assign(state, patch);
    onChange(state);
  };
  function drop(message, again) {
    const old = socket;
    socket = null;
    clearTimeout(retry);
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      old.close();
    }
    for (const { reject, timer } of waiting.values()) {
      clearTimeout(timer);
      reject(new Error('The connection to OBS closed.'));
    }
    waiting.clear();
    set({ status: again === undefined ? 'off' : 'waiting', message, scenes: [], scene: '', recording: false, paused: false, streaming: false });
    if (again) retry = setTimeout(open, again);
  }
  function request(requestType, requestData = {}) {
    if (state.status !== 'on') return Promise.reject(new Error(getOptions().host ? 'OBS is not connected.' : 'Enter the address of OBS in Settings, OBS Studio.'));
    const requestId = String(++id);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(requestId);
        reject(new Error('OBS did not answer.'));
      }, 5000);
      waiting.set(requestId, { resolve, reject, timer });
      socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
    });
  }
  async function readAll() {
    try {
      const [list, record, stream] = await Promise.all([request('GetSceneList'), request('GetRecordStatus'), request('GetStreamStatus')]);
      set({
        // OBS lists the scenes from the bottom up.
        scenes: (list.scenes || []).map((s) => String(s.sceneName)).reverse(),
        scene: list.currentProgramSceneName || '',
        recording: !!record.outputActive,
        paused: !!record.outputPaused,
        streaming: !!stream.outputActive,
      });
    } catch {
      /* The connection closed, which is reported already. */
    }
  }
  function event({ eventType, eventData: d = {} }) {
    if (eventType === 'CurrentProgramSceneChanged') {
      set({ scene: d.sceneName });
      const asked = own.get(d.sceneName);
      own.delete(d.sceneName);
      if (asked === undefined || now() - asked > 3000) onScene(d.sceneName);
    } else if (eventType === 'RecordStateChanged') set({ recording: !!d.outputActive, paused: d.outputState === 'OBS_WEBSOCKET_OUTPUT_PAUSED' });
    else if (eventType === 'StreamStateChanged') set({ streaming: !!d.outputActive });
    else if (/^Scene(ListChanged|Created|Removed|NameChanged)$/.test(eventType)) readAll();
  }
  async function hear(text, from) {
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (m.op === 0) {
      const { password } = getOptions();
      const d = { rpcVersion: 1, eventSubscriptions: EVENTS };
      if (m.d.authentication) {
        if (!password) return drop('OBS asks for its password.');
        try {
          d.authentication = await obsAuth(password, m.d.authentication);
        } catch (e) {
          return drop(e.message);
        }
        if (socket !== from) return;
      }
      from.send(JSON.stringify({ op: 1, d }));
    } else if (m.op === 2) {
      tries = 0;
      set({ status: 'on', message: '' });
      readAll();
    } else if (m.op === 5) event(m.d);
    else if (m.op === 7) {
      const w = waiting.get(m.d.requestId);
      if (!w) return;
      waiting.delete(m.d.requestId);
      clearTimeout(w.timer);
      if (m.d.requestStatus?.result) w.resolve(m.d.responseData || {});
      else w.reject(new Error('OBS: ' + (m.d.requestStatus?.comment || 'it refused, code ' + m.d.requestStatus?.code) + '.'));
    }
  }
  function open() {
    clearTimeout(retry);
    const { host, port } = getOptions();
    if (!host) return drop('');
    if (socket) drop('');
    set({ status: 'waiting', message: 'Connecting to OBS…' });
    let s;
    try {
      s = new Socket('ws://' + host + ':' + port, 'obswebsocket.json');
    } catch {
      return drop('This page is open over HTTPS, so the browser only reaches OBS on this same computer (127.0.0.1).');
    }
    socket = s;
    s.onmessage = (e) => socket === s && hear(e.data, s);
    s.onclose = (e) => {
      if (socket !== s) return;
      if (e.code === 4009) return drop('OBS did not accept the password.');
      tries++;
      drop('OBS cannot be reached. It is tried again by itself.', Math.min(30000, 2000 * tries));
    };
  }
  return {
    state,
    // Connects, or connects afresh after the address changed.
    connect() {
      tries = 0;
      open();
    },
    close: () => drop(''),
    request,
    // Runs one order, such as "scene Main". Rejects with what went wrong.
    async order(text) {
      const o = obsOrder(text);
      if (!o) throw new Error(OBS_HELP);
      const { find, ...data } = o.data;
      if (find !== undefined) {
        data.sceneName = state.scene;
        data.sceneItemId = (await request('GetSceneItemId', { sceneName: state.scene, sourceName: find })).sceneItemId;
      }
      if (o.request !== 'SetCurrentProgramScene' || data.sceneName === state.scene) return request(o.request, data);
      own.set(data.sceneName, now());
      try {
        return await request(o.request, data);
      } catch (e) {
        own.delete(data.sceneName);
        throw e;
      }
    },
  };
}
