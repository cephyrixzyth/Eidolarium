// Network cameras and streams through the launcher (stream_in.py). Picker values are
// "stream:<name>"; the name stands for an address kept on this computer only, because
// addresses of cameras often hold a password. Pictures arrive like NDI video.
import { createCameraReader } from './camera-decode.js';
import { drawsYuv, openFrameStream } from './ndi-input.js';

export const STREAMS_KEY = 'eidolarium.network-cameras.v1';
const PREFIX = 'stream:',
  MOST = 32;
export const isStreamChoice = (choice) => typeof choice === 'string' && choice.startsWith(PREFIX) && choice.length > PREFIX.length;
export const streamChoice = (name) => PREFIX + name;
export const streamLabel = (choice) => (isStreamChoice(choice) ? 'Network: ' + choice.slice(PREFIX.length) : '');

export function cleanStreams(raw) {
  const names = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MOST).flatMap((s, i) => {
    if (!s || typeof s !== 'object') return [];
    const base = String(s.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Camera ' + (i + 1);
    let name = base;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = base + ' ' + n;
    names.add(name.toLowerCase());
    return [{ name, address: String(s.address || '').trim().slice(0, 1000) }];
  });
}
export function savedStreams(storage = globalThis.localStorage) {
  try {
    return cleanStreams(JSON.parse(storage.getItem(STREAMS_KEY) || '[]'));
  } catch {
    return [];
  }
}

const HEADERS = { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' };
/** The launcher's name for an address. */
async function open(address, fetcher) {
  let answer;
  try {
    const r = await fetcher('/api/stream-in/open', { method: 'POST', headers: HEADERS, body: JSON.stringify({ address }) });
    if (!r.ok) throw new Error();
    answer = await r.json();
  } catch {
    throw new Error('Network cameras need the launcher. Start Eidolarium with it.');
  }
  if (!answer.id) throw new Error(answer.error || 'The stream could not be opened.');
  return answer.id;
}
export async function openNetworkStream(choice, { streams = savedStreams(), fetcher = globalThis.fetch.bind(globalThis), doc = document } = {}) {
  const name = choice.slice(PREFIX.length),
    found = streams.find((s) => s.name === name);
  if (!found) throw new Error('There is no network camera called ' + name + ' on this computer. Add it in Settings, Network cameras and streams.');
  let id = await open(found.address, fetcher);
  const yuv = drawsYuv(doc) ? '&yuv=1' : '',
    reader = await createCameraReader();
  // A launcher that was restarted does not know the name any more.
  const again = async (url, options) => {
    const r = await fetcher(url, options);
    if (r.status === 404) id = await open(found.address, fetcher);
    return r;
  };
  return openFrameStream((after) => '/api/stream-in/frame?source=' + id + '&after=' + reader.after(after) + yuv + reader.query(), name, { fetcher: again, doc, decode: reader.decode, onEnd: reader.close, firstFrame: 15000 });
}

// ── The list in the settings ──
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
export function mountStreams(host, { notify }) {
  let streams = savedStreams(),
    stop = null;
  const list = el('div', { className: 'cx-list' }),
    add = el('button', { type: 'button', id: 'stream-add', className: 'secondary', textContent: 'Add a camera or stream' });
  host.append(el('div', { className: 'cx-toolbar' }, add), list);
  function change(next) {
    streams = cleanStreams(next);
    try {
      localStorage.setItem(STREAMS_KEY, JSON.stringify(streams));
    } catch {
      notify('Local storage is full, so the cameras were not saved.');
    }
    render();
  }
  add.disabled = false;
  add.onclick = () => {
    if (streams.length >= MOST) return notify('There is room for ' + MOST + ' cameras and streams.');
    change([...streams, {}]);
  };
  function render() {
    stop?.();
    list.replaceChildren(
      ...(streams.length ? [] : [el('p', { className: 'cx-note', textContent: 'The address is in the manual of the camera, such as rtsp://name:password@192.168.1.20/stream1. It stays on this computer and is not saved in shows.' })]),
      ...streams.map((s, i) => {
        const out = el('output', { className: 'cx-out' }),
          view = el('video', { className: 'stream-view', muted: true, autoplay: true, playsInline: true, hidden: true });
        const field = (key, label, props = {}) => {
          const n = el('input', { type: 'text', value: s[key], placeholder: label, ariaLabel: s.name + ': ' + label.toLowerCase(), spellcheck: false, autocomplete: 'off', ...props });
          n.onchange = () => change(streams.map((x, k) => (k === i ? { ...x, [key]: n.value } : x)));
          return n;
        };
        const test = el('button', { type: 'button', className: 'secondary', textContent: 'Test' });
        test.onclick = async () => {
          if (stop) return stop();
          let done = false,
            stream = null;
          stop = () => {
            done = true;
            stop = null;
            stream?.getTracks().forEach((t) => t.stop());
            view.srcObject = null;
            view.hidden = true;
            test.textContent = 'Test';
            out.textContent = '';
          };
          test.textContent = 'Stop';
          out.dataset.tone = '';
          out.textContent = 'Opening…';
          try {
            stream = await openNetworkStream(streamChoice(s.name), { streams });
            if (done) return stream.getTracks().forEach((t) => t.stop());
            view.srcObject = stream;
            view.hidden = false;
            out.dataset.tone = 'ok';
            out.textContent = 'A picture arrives.';
          } catch (e) {
            if (done) return;
            stop();
            out.dataset.tone = 'warn';
            out.textContent = e.message;
          }
        };
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', onclick: () => change(streams.filter((_, k) => k !== i)) });
        return el('div', { className: 'cx-projector' },
          el('div', { className: 'cx-projector-actions' }, field('name', 'Name'), field('address', 'Address', { className: 'stream-address' }), test, remove), out, view);
      }),
    );
  }
  render();
}
