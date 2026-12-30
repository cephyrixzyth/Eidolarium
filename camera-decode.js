// Decodes the pictures of network cameras as the launcher passes them on (camera_in.py):
// JPEG, H.264 or H.265. A page that cannot decode a kind says so in its request, and the
// launcher lets ffmpeg do it.
import { readFrame } from './ndi-input.js';

const WIDEST = 1920;
const TRY = { H264: 'avc1.640028', H265: 'hev1.1.6.L120.90' };
// How long to wait for a picture after handing over its data: the first, and those after it.
const FIRST_MS = 250,
  NEXT_MS = 25;
const MOST_FAILURES = 3,
  MOST_WAITING = 3;

let known;
/** The kinds this browser decodes. Browsers offer H.264 and H.265 on this computer or over HTTPS only. */
export function decodableKinds() {
  known ||= (async () => {
    const kinds = typeof createImageBitmap === 'function' ? ['JPEG'] : [];
    if (typeof VideoDecoder === 'function')
      for (const [kind, codec] of Object.entries(TRY)) if (await decodes(codec)) kinds.push(kind);
    return kinds;
  })();
  return known;
}
const settings = (codec) => ({ codec, optimizeForLatency: true });
const decodes = (codec) => VideoDecoder.isConfigSupported(settings(codec)).then((r) => !!r.supported, () => false);

/** The parts of one answer: [{ seq, key, data }] */
export function cameraUnits(buffer) {
  const view = new DataView(buffer),
    out = [];
  for (let at = 0; at + 9 <= buffer.byteLength; ) {
    const size = view.getUint32(at + 5);
    if (at + 9 + size > buffer.byteLength) throw new Error('The camera picture was cut short.');
    out.push({ seq: view.getUint32(at), key: view.getUint8(at + 4) === 1, data: new Uint8Array(buffer, at + 9, size) });
    at += 9 + size;
  }
  return out;
}

export function fitWidth(width, height) {
  return width <= WIDEST ? { width, height } : { width: WIDEST, height: Math.round((height * WIDEST) / width / 2) * 2 };
}

/** `take(picture)` gets each decoded picture as it comes. Without it, decode() gives the newest. */
export async function createCameraReader(kinds, take = null) {
  let can = [...(kinds || (await decodableKinds()))],
    decoder = null,
    codec = '',
    newest = null,
    wake = null,
    came = false,
    restart = false,
    failures = 0;
  const drop = () => {
    if (decoder && decoder.state !== 'closed') decoder.close();
    decoder = null;
    newest?.close();
    newest = null;
  };
  const failed = (kind) => {
    drop();
    restart = true;
    if (++failures >= MOST_FAILURES) can = can.filter((k) => k !== kind);
    wake?.();
  };
  async function open(kind, wanted) {
    drop();
    codec = wanted;
    if (!(await decodes(wanted))) {
      can = can.filter((k) => k !== kind);
      return false;
    }
    const mine = new VideoDecoder({
      output(frame) {
        if (decoder !== mine) return frame.close();
        came = true;
        failures = 0;
        if (take) take(frame);
        else {
          newest?.close();
          newest = frame;
        }
        wake?.();
      },
      error: () => decoder === mine && failed(kind),
    });
    decoder = mine;
    came = false;
    mine.configure(settings(wanted));
    return true;
  }
  async function decode(res) {
    const kind = res.status === 200 ? res.headers.get('X-Frame-Format') : null;
    if (kind !== 'JPEG' && !TRY[kind]) return readFrame(res);
    const seq = Number(res.headers.get('X-Frame-Seq'));
    if (kind === 'JPEG') {
      const picture = await createImageBitmap(await res.blob());
      return { seq, picture, ...fitWidth(picture.width, picture.height) };
    }
    const units = cameraUnits(await res.arrayBuffer()),
      wanted = res.headers.get('X-Frame-Codec');
    restart = false;
    if (!decoder || codec !== wanted) {
      // Decoding begins at a key picture: ask for everything since the last one.
      if (!units[0]?.key) {
        restart = true;
        return null;
      }
      if (!(await open(kind, wanted))) return null;
    }
    newest?.close(); // Late, and a newer one comes.
    newest = null;
    try {
      for (const u of units) decoder.decode(new EncodedVideoChunk({ type: u.key ? 'key' : 'delta', timestamp: u.seq * 1000, data: u.data }));
    } catch {
      failed(kind);
      return null;
    }
    // Pictures that are taken as they come need no waiting, unless the decoder falls behind.
    if (!newest && decoder && !(take && came && decoder.decodeQueueSize <= MOST_WAITING))
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, came ? NEXT_MS : FIRST_MS);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    wake = null;
    const picture = newest;
    newest = null;
    if (!decoder) return null;
    return picture ? { seq, picture, ...fitWidth(picture.displayWidth, picture.displayHeight) } : { seq, waiting: true };
  }
  return { decode, after: (seq) => (restart ? 0 : Math.max(0, seq | 0)), query: () => (can.length ? '&coded=' + can.join(',') : ''), close: drop };
}
