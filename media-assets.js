import { hdrCanvas, hdrKind } from './hdr-image.js';
import { stillCanvas, stillKind } from './still-files.js';
import { PICTURE_SIZES, pictureBytes } from './picture-sizes.js';
import { moveMedia } from './legacy-names.js';
import { signedInName } from './account-client.js';
import { SPLAT_MAGIC, readSplats } from './splat-file.js';
const STORE = 'clips';
// Version 2 adds a store for large show snapshots (recovery copies that do not
// fit in localStorage), so the two can share one database connection.
const SNAPSHOTS = 'snapshots';
const DB_VERSION = 2;
// How a QuickTime file starts. MP4 files have another brand after ftyp.
const QUICKTIME = /^(ftypqt |moov|mdat|wide|free|skip|pnot)/;
const cache = new Map();
const events = new EventTarget();
const referenceSources = new Set();
let connection;
let oldClip = null; // Reads clips still waiting in the old database, if any.
// Hashes of clips this tab has seen unreferenced, with the time first seen.
export const ORPHAN_LEDGER_KEY = 'eidolarium-clip-orphans';
// A clip must stay unreferenced this long before it is deleted. The delay
// covers unsaved edits in other open tabs, undo history, and exported show
// files that may be opened again soon.
export const CLIP_GRACE_MS = 14 * 24 * 60 * 60 * 1000;

function openDatabase() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open('eidolarium-local-media', DB_VERSION);
    } catch {
      reject(new Error('Local video storage is unavailable in this browser.'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'hash' });
      if (!db.objectStoreNames.contains(SNAPSHOTS)) db.createObjectStore(SNAPSHOTS);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      // The browser can close the database on its own (storage cleared, disk
      // trouble). Drop the dead connection so the next request reopens it.
      db.onclose = () => {
        connection = null;
      };
      // Clips and snapshots saved before the app was renamed.
      moveMedia(db)
        .then((reader) => {
          oldClip = reader;
        })
        .catch(() => {})
        .finally(() => resolve(db));
    };
    request.onerror = () =>
      reject(new Error('Cannot open local video storage. Check browser storage permissions.'));
    request.onblocked = () =>
      reject(new Error('Another Eidolarium tab is holding local media storage open.'));
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}
async function storage(mode, operation, store = STORE, retry = true) {
  const db = await openDatabase();
  let tx;
  try {
    tx = db.transaction(store, mode);
  } catch (e) {
    // A connection closed under us: reopen once.
    if (retry && e?.name === 'InvalidStateError') {
      connection = null;
      return storage(mode, operation, store, false);
    }
    throw new Error('The browser could not open local media storage.');
  }
  return new Promise((resolve, reject) => {
    const request = operation(tx.objectStore(store));
    let result;
    request.onsuccess = () => {
      result = request.result;
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () =>
      reject(
        new Error(
          (tx.error || request.error)?.name === 'QuotaExceededError'
            ? 'The video could not be saved. Browser storage is full.'
            : 'The browser could not read or save this local video.',
        ),
      );
  });
}
// Hash the ordered SHA-256 digests of fixed-size chunks. Chunk boundaries are
// independent of filename and MIME type. Large clips never need one huge buffer.
export async function clipDigest(blob) {
  if (!crypto.subtle) throw new Error('Local video storage needs localhost or HTTPS.');
  const size = 4 * 1024 * 1024,
    chunks = Math.ceil(blob.size / size);
  if (!chunks) throw new Error('This video file is empty.');
  const prefix = new TextEncoder().encode('prism-stage-video-tree-v1:' + blob.size + ':');
  const message = new Uint8Array(prefix.length + chunks * 32);
  message.set(prefix);
  for (let i = 0; i < chunks; i++)
    message.set(
      new Uint8Array(
        await crypto.subtle.digest('SHA-256', await blob.slice(i * size, (i + 1) * size).arrayBuffer()),
      ),
      prefix.length + i * 32,
    );
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', message)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
}
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The browser could not decode this image.'));
    image.src = url;
  });
}
async function decodeImage(file) {
  const url = URL.createObjectURL(file);
  try {
    return await loadImage(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
let pictureEdge = PICTURE_SIZES[0][0];
/** The longest side that new pictures keep, from Settings. */
export const setPictureEdge = (edge) => (pictureEdge = PICTURE_SIZES.some(([size]) => size === edge) ? edge : PICTURE_SIZES[0][0]);
export const getPictureEdge = () => pictureEdge;
export async function embedImage(file) {
  if (!file || !file.size) throw new Error('Choose a local image file.');
  if (file.size > 90 * 1024 * 1024) throw new Error('Choose a source image smaller than 90 MiB.');
  // Decode only raster formats. SVG may reference external resources.
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer()),
    sig = String.fromCharCode(...bytes);
  const hdr = hdrKind(bytes),
    still = stillKind(bytes, file.name);
  const raster =
    hdr ||
    still ||
    (bytes[0] === 137 && sig.slice(1, 4) === 'PNG') ||
    (bytes[0] === 255 && bytes[1] === 216) ||
    sig.startsWith('GIF8') ||
    (sig.startsWith('RIFF') && sig.slice(8, 12) === 'WEBP') ||
    sig.startsWith('BM') ||
    sig.slice(4, 8) === 'ftyp';
  if (!raster) throw new Error('Choose a raster image such as PNG, JPEG, WebP, GIF, AVIF, TIFF, PSD, TGA, HDR or EXR.');
  const image = hdr ? await hdrCanvas(file) : still ? await stillCanvas(file, still) : await decodeImage(file),
    wide = image.naturalWidth || image.width,
    high = image.naturalHeight || image.height;
  const most = pictureBytes(pictureEdge);
  let scale = Math.min(1, pictureEdge / Math.max(wide, high));
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d', { alpha: true });
  let blob;
  for (let i = 0; i < 9; i++) {
    canvas.width = Math.max(1, Math.round(wide * scale));
    canvas.height = Math.max(1, Math.round(high * scale));
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    if (!blob) throw new Error('Image compression was unavailable.');
    if (blob.size <= most) break;
    scale *= 0.78;
  }
  if (blob.size > most) throw new Error('Could not fit the image in the local show format.');
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Cannot read the compressed image.'));
    r.readAsDataURL(blob);
  });
  return {
    name: (file.name || 'Image').slice(0, 128),
    data,
    width: canvas.width,
    height: canvas.height,
  };
}
const images = new Map();
export async function prepareImage(image) {
  if (!image) return null;
  if (!images.has(image.data)) {
    const pending = loadImage(image.data)
      .then((decoded) => {
        if (decoded.naturalWidth !== image.width || decoded.naturalHeight !== image.height)
          throw new Error('Embedded image dimensions do not match the saved asset.');
        return decoded;
      })
      .catch((e) => {
        images.delete(image.data);
        throw e;
      });
    images.set(image.data, pending);
    if (images.size > 4) images.delete(images.keys().next().value);
  }
  return images.get(image.data);
}
function waitMedia(video, event, run, errorMessage, signal) {
  return new Promise((resolve, reject) => {
    let timer;
    const finish = (error) => {
      clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener('error', bad);
      video.removeEventListener('emptied', empty);
      signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolve();
    };
    const abort = () => finish(signal.reason),
      ok = () => finish(),
      bad = () => finish(new Error(errorMessage)),
      empty = () => {
        if (!video.src) bad();
      };
    video.addEventListener(event, ok);
    video.addEventListener('error', bad);
    video.addEventListener('emptied', empty);
    timer = setTimeout(bad, 12000);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) return abort();
    try {
      run();
    } catch {
      bad();
    }
  });
}
export async function seekVideo(video, time, signal) {
  if (signal?.aborted) throw signal.reason;
  if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - time) < 0.001) return;
  const before = frameTime(video);
  let shown = false;
  const asked = video.requestVideoFrameCallback?.(() => (shown = true));
  try {
    await waitMedia(
      video,
      'seeked',
      () => {
        video.currentTime = time;
      },
      'The selected video frame could not be decoded.',
      signal,
    );
    // Now and then a browser says so a few milliseconds before the new picture can be
    // drawn, and gives the one before it. The same picture again is no reason to wait long.
    const since = performance.now();
    while (frameTime(video) === before && performance.now() - since < (shown ? SHOWN_MS : SAME_PICTURE_MS)) await nextTurn();
  } finally {
    if (asked !== undefined) video.cancelVideoFrameCallback(asked);
  }
}
const SAME_PICTURE_MS = 40;
const SHOWN_MS = 10; // The browser reports a new picture; it can still be the one of the seek before.
// Which picture of the video would be drawn now, or null where the browser cannot tell.
function frameTime(video) {
  try {
    const frame = new VideoFrame(video);
    const { timestamp } = frame;
    frame.close();
    return timestamp;
  } catch {
    return null;
  }
}
// Unlike a timer, this is not slowed down in a hidden page.
const nextTurn = () =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });
export function openClip(blob) {
  const video = document.createElement('video'),
    url = URL.createObjectURL(blob);
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  const ready = waitMedia(
    video,
    'loadeddata',
    () => {
      video.src = url;
      video.load();
    },
    'The browser could not decode this video. Use a locally supported video codec.',
  );
  return {
    video,
    ready,
    dispose() {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    },
  };
}
async function describe(blob) {
  const clip = openClip(blob);
  try {
    await clip.ready;
    const v = clip.video;
    if (!Number.isFinite(v.duration)) {
      // Some locally recorded WebM files omit duration until the final frame is located.
      await seekVideo(v, 1e7);
      await seekVideo(v, 0);
    }
    if (!Number.isFinite(v.duration) || v.duration <= 0 || !v.videoWidth || !v.videoHeight)
      throw new Error('Video duration or image dimensions could not be read.');
    const poster = document.createElement('canvas'),
      q = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    poster.width = Math.max(1, Math.round(v.videoWidth * q));
    poster.height = Math.max(1, Math.round(v.videoHeight * q));
    poster.getContext('2d').drawImage(v, 0, 0, poster.width, poster.height);
    return { width: v.videoWidth, height: v.videoHeight, duration: v.duration, poster };
  } finally {
    clip.dispose();
  }
}
// ── Clips on the server ─────────────────────────────────────────────────
// With sign-in on, each clip is also kept in the person's account on the
// server (accounts.py), so a show opened in another browser finds its videos.
// The browser copy stays the working copy; the server copy is filled in the
// background and fetched when a clip is missing here.
const uploads = new Map();
const synced = new Set();
const serverOn = () => Boolean(signedInName());
async function serverError(response) {
  let message = '';
  try {
    message = (await response.json()).error;
  } catch {}
  return new Error(message || 'The server answered ' + response.status + '.');
}
/** Whether a clip named in this text is still on its way to the server. */
export const uploading = (text) => [...uploads.keys()].some((hash) => text.includes(hash));
export function uploadClip(hash, blob) {
  if (!serverOn() || synced.has(hash)) return Promise.resolve(false);
  if (uploads.has(hash)) return uploads.get(hash);
  const task = (async () => {
    const has = await fetch('/account/clips/has?hash=' + hash, { credentials: 'same-origin', cache: 'no-store' });
    if (!has.ok) throw await serverError(has);
    if (!(await has.json()).exists) {
      const sent = await fetch('/account/clips/upload?hash=' + hash, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Eidolarium-Account': '1' },
        body: blob,
      });
      if (!sent.ok) throw await serverError(sent);
    }
    synced.add(hash);
    events.dispatchEvent(new CustomEvent('uploaded', { detail: hash }));
    return true;
  })().finally(() => uploads.delete(hash));
  uploads.set(hash, task);
  return task;
}
// A clip the server refused (full, too large) is not tried again until the page reloads.
const refused = new Set();
function uploadInBackground(hash, blob) {
  if (refused.has(hash)) return;
  uploadClip(hash, blob).catch((error) => {
    refused.add(hash);
    events.dispatchEvent(new CustomEvent('server-error', { detail: { hash, message: error.message } }));
  });
}
// Another place that may have a file this browser lacks: the launcher, for shows
// edited from another computer (machine-edit.js). Resolves to a Blob or null.
let otherSource = null;
export const setClipSource = (find) => (otherSource = find);
// Fetch a clip this browser does not have from the person's account.
async function downloadClip(asset) {
  let blob = null;
  if (serverOn()) {
    const response = await fetch('/account/clips/get?hash=' + asset.hash, { credentials: 'same-origin' }).catch(() => null);
    if (response?.ok) {
      blob = await response.blob();
      synced.add(asset.hash);
    }
  }
  blob ||= await otherSource?.(asset.hash);
  if (!blob) return null;
  await storeMedia(new File([blob], asset.name || 'Video'), asset.hash, { fromServer: true });
  return cache.get(asset.hash) || (await getClipRecord(asset.hash));
}
// For preflight: a clip missing from this browser, fetched back from the
// account when sign-in is on. Resolves null when it is not there either.
export const restoreClipFromAccount = (asset) => downloadClip(asset).catch(() => null);
/** Calls handler({ detail: { hash, message } }) when a clip could not be copied to the server. */
export function onClipServerError(handler) {
  events.addEventListener('server-error', handler);
  return () => events.removeEventListener('server-error', handler);
}
function keep(hash, value) {
  cache.set(hash, value);
  if (cache.size > 3) cache.delete(cache.keys().next().value);
}
/** Calls handler({ detail: { name, done, all } }) while a clip is being converted. */
export function onClipConverting(handler) {
  events.addEventListener('converting', handler);
  return () => events.removeEventListener('converting', handler);
}
export async function storeClip(file, expectedHash, options = {}) {
  if (!file || !file.size) throw new Error('Choose a local video clip.');
  // HAP and other QuickTime video from VJ clip packs. A clip asked for by its
  // fingerprint is the converted one already.
  if (!expectedHash && QUICKTIME.test(String.fromCharCode(...new Uint8Array(await file.slice(4, 12).arrayBuffer())))) {
    const { hapToClip } = await import('./hap-video.js');
    const name = file.name || 'Video';
    const clip = await hapToClip(file, (done, all) => events.dispatchEvent(new CustomEvent('converting', { detail: { name, done, all } })));
    if (clip) return storeClip(clip, undefined, options);
  }
  const hash = await clipDigest(file);
  if (expectedHash && hash !== expectedHash)
    throw new Error(
      'This file differs from the saved clip. Relink the original file or choose Replace clip.',
    );
  const header = String.fromCharCode(...new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  const format =
    header.slice(4, 8) === 'ftyp'
      ? 'video/mp4'
      : header.startsWith('\x1aE\xdf\xa3')
        ? 'video/webm'
        : header.startsWith('OggS')
          ? 'video/ogg'
          : header.startsWith('RIFF') && header.slice(8, 12) === 'AVI '
            ? 'video/x-msvideo'
            : null;
  if (!format) throw new Error('Choose a self-contained MP4, WebM, Ogg or AVI video file.');
  const blob = new Blob([file], { type: format });
  const info = await describe(blob);
  const asset = {
    name: (file.name || 'Video').slice(0, 128),
    hash,
    width: info.width,
    height: info.height,
    duration: info.duration,
    bytes: file.size,
  };
  const existed = (await storage('readonly', (store) => store.count(hash))) > 0;
  await storage('readwrite', (store) => {
    if (options.isCurrent && !options.isCurrent()) throw new Error('The show import was superseded.');
    return store.put({ hash, blob, asset });
  });
  options.onCreated?.(!existed);
  keep(hash, { blob, poster: info.poster });
  events.dispatchEvent(new CustomEvent('stored', { detail: hash }));
  if (!options.fromServer) uploadInBackground(hash, blob);
  return asset;
}
// ── Sound files ──
// Kept in the same store as the clips, so packages, relinking, the account copy
// and the clean-up of unused files cover them too.
export function soundType(bytes) {
  const text = String.fromCharCode(...bytes.slice(0, 12));
  if (text.startsWith('RIFF') && text.slice(8) === 'WAVE') return 'audio/wav';
  if (text.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2)) return 'audio/mpeg';
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (text.startsWith('fLaC')) return 'audio/flac';
  if (text.startsWith('OggS')) return 'audio/ogg';
  if (text.startsWith('\x1aE\xdf\xa3')) return 'audio/webm';
  if (text.slice(4, 8) === 'ftyp') return 'audio/mp4';
  return '';
}
async function soundSeconds(blob) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio();
  const message = 'The browser could not read this sound file. Use WAV, MP3, M4A, FLAC or Ogg.';
  try {
    await waitMedia(audio, 'loadedmetadata', () => (audio.src = url), message);
    // Recordings can leave out their length until the end has been read.
    if (!Number.isFinite(audio.duration)) await waitMedia(audio, 'durationchange', () => (audio.currentTime = 1e7), message);
    if (!(audio.duration > 0) || !Number.isFinite(audio.duration)) throw new Error(message);
    return audio.duration;
  } finally {
    audio.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
export async function storeSound(file, expectedHash, options = {}) {
  if (!file?.size) throw new Error('Choose a sound file.');
  const type = soundType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!type) throw new Error('Choose a WAV, MP3, M4A, FLAC or Ogg sound file.');
  const hash = await clipDigest(file);
  if (expectedHash && hash !== expectedHash) throw new Error('This file differs from the saved clip. Relink the original file or choose Replace clip.');
  const blob = new Blob([file], { type });
  const asset = { name: (file.name || 'Sound').slice(0, 128), hash, duration: await soundSeconds(blob), bytes: file.size };
  await storage('readwrite', (store) => {
    if (options.isCurrent && !options.isCurrent()) throw new Error('The show import was superseded.');
    return store.put({ hash, blob, asset });
  });
  events.dispatchEvent(new CustomEvent('stored', { detail: hash }));
  if (!options.fromServer) uploadInBackground(hash, blob);
  return asset;
}
// ── 3D files ──
// Animated models (figure-lab.js) and Gaussian splats (splat-lab.js) live in the
// same store for the same reasons.
export function modelType(bytes) {
  const text = String.fromCharCode(...bytes.slice(0, 18));
  if (text.startsWith('glTF')) return 'model/gltf-binary';
  if (text.startsWith('Kaydara FBX Binary') || /^; FBX \d/.test(text)) return 'model/x-fbx';
  if (text.startsWith(SPLAT_MAGIC)) return 'model/x-eidolarium-splats';
  if (/^\s*\{/.test(text)) return 'model/gltf+json';
  // Pictures that light a model.
  const sky = hdrKind(bytes);
  if (sky) return sky === 'exr' ? 'image/x-exr' : 'image/vnd.radiance';
  return '';
}
export async function storeModel(file, expectedHash, options = {}) {
  const type = modelType(new Uint8Array(await file.slice(0, 24).arrayBuffer()));
  if (!type) throw new Error('Choose a GLB, glTF or FBX model.');
  const hash = await clipDigest(file);
  if (expectedHash && hash !== expectedHash) throw new Error('This file differs from the saved clip. Relink the original file or choose Replace clip.');
  const blob = new Blob([file], { type });
  const asset = { name: (file.name || 'Model').slice(0, 128), hash, bytes: file.size };
  await storage('readwrite', (store) => {
    if (options.isCurrent && !options.isCurrent()) throw new Error('The show import was superseded.');
    return store.put({ hash, blob, asset });
  });
  events.dispatchEvent(new CustomEvent('stored', { detail: hash }));
  if (!options.fromServer) uploadInBackground(hash, blob);
  return asset;
}
/** The stored file of a sound or model, fetched from the account when it is not here, or null. */
export async function storedBlob(asset) {
  const record = await getClipRecord(asset.hash);
  if (record) uploadInBackground(asset.hash, record.blob);
  return (record || (await downloadClip(asset)))?.blob || null;
}
// A file of any kind, as packages and relinking hand them over.
export async function storeMedia(file, expectedHash, options) {
  // Splat files are kept repacked, so the original is repacked before it is compared.
  if (/\.(ply|splat|ksplat|spz|e57)$/i.test(file.name || '') && !modelType(new Uint8Array(await file.slice(0, 24).arrayBuffer())))
    file = (await readSplats(file)).file;
  if (modelType(new Uint8Array(await file.slice(0, 24).arrayBuffer()))) return storeModel(file, expectedHash, options);
  const type = soundType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (/^audio\/(wav|mpeg|aac|flac)$/.test(type)) return storeSound(file, expectedHash, options);
  try {
    return await storeClip(file, expectedHash, options);
  } catch (error) {
    // Ogg, WebM and MP4 hold sound without a picture as well.
    if (!type || /differs from|superseded/.test(error.message)) throw error;
    return storeSound(file, expectedHash, options).catch(() => Promise.reject(error));
  }
}
export const soundBlob = storedBlob;
export async function prepareClip(asset) {
  if (!asset) return null;
  if (cache.has(asset.hash)) return cache.get(asset.hash);
  const record = await getClipRecord(asset.hash);
  if (!record) return downloadClip(asset);
  // Clips stored here before sign-in was turned on reach the server too.
  uploadInBackground(asset.hash, record.blob);
  const info = await describe(record.blob);
  const source = { blob: record.blob, poster: info.poster };
  keep(asset.hash, source);
  return source;
}
export async function getClipRecord(hash) {
  const stored = () => storage('readonly', (store) => store.get(hash));
  return (await stored()) || (arriving && (await arriving(hash)) && (await stored())) || (await oldClip?.(hash)) || null;
}
// While a show package is being stored: asks for one of its clips ahead of the others
// (see unpackShow), so a clip can be started before the whole package is in.
let arriving = null;
/** Sets where clips on their way come from. Returns a function that takes it back. */
export function clipsArriving(first) {
  arriving = first;
  return () => {
    if (arriving === first) arriving = null;
  };
}
// Large text snapshots (show recovery copies) that do not fit in localStorage.
export const snapshotStore = {
  put: (key, text) => storage('readwrite', (store) => store.put(text, key), SNAPSHOTS),
  get: (key) => storage('readonly', (store) => store.get(key), SNAPSHOTS),
  delete: (key) => storage('readwrite', (store) => store.delete(key), SNAPSHOTS),
  values: () => storage('readonly', (store) => store.getAll(), SNAPSHOTS),
};
export function onClipStored(handler) {
  events.addEventListener('stored', handler);
  return () => events.removeEventListener('stored', handler);
}

// Clip garbage collection. Clips are stored once per content hash and outlive
// the show that imported them, so unreferenced clips are swept here.
//
// A clip counts as referenced when its hash appears anywhere in this origin's
// localStorage (show autosave, workshop draft, recovery copies and any other
// snapshot, whatever its key or nesting), or in live state that a page
// registers with addClipReferences (unsaved edits, undo history). Matching any
// 64-digit hex run errs toward keeping clips: a false match only delays a delete.
const HASH_RUN = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/g;
export function collectHashes(values, into = new Set()) {
  for (const value of values) {
    if (value == null) continue;
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    for (const match of text.matchAll(HASH_RUN)) into.add(match[0]);
  }
  return into;
}
// Decide which stored clips to delete. Returns the clips to remove and the
// ledger to save. A clip is removed only when it was already recorded as
// unreferenced at least graceMs ago and is still unreferenced now.
export function planClipSweep({ stored, referenced, ledger = {}, now, graceMs = CLIP_GRACE_MS }) {
  const remove = [],
    next = {};
  for (const hash of stored) {
    if (referenced.has(hash)) continue;
    const since = Number(ledger[hash]);
    if (Number.isFinite(since) && since <= now && now - since >= graceMs) remove.push(hash);
    else next[hash] = Number.isFinite(since) && since <= now ? since : now;
  }
  return { remove, ledger: next };
}
// Register live references, such as the open show or workshop undo history.
// The provider returns values (strings or objects) that are scanned for hashes.
export function addClipReferences(provider) {
  referenceSources.add(provider);
  return () => referenceSources.delete(provider);
}
// Returns the referenced hashes, or throws when localStorage cannot be read, so
// that callers never delete a clip because the references were unreadable.
function referencedHashes() {
  const values = [];
  const local = globalThis.localStorage;
  if (!local) throw new Error('Local storage is unavailable.');
  for (let i = 0; i < local.length; i++) {
    const key = local.key(i);
    if (key !== ORPHAN_LEDGER_KEY) values.push(local.getItem(key));
  }
  for (const provider of referenceSources) values.push(provider());
  return collectHashes(values);
}
function readLedger() {
  try {
    const ledger = JSON.parse(localStorage.getItem(ORPHAN_LEDGER_KEY) || '{}');
    return ledger && typeof ledger === 'object' && !Array.isArray(ledger) ? ledger : {};
  } catch {
    return {};
  }
}
async function removeClips(hashes) {
  if (!hashes.length) return;
  await storage('readwrite', (store) => {
    let request;
    for (const hash of hashes) request = store.delete(hash);
    return request;
  });
  for (const hash of hashes) cache.delete(hash);
}
// Sweep clips nothing has referenced for graceMs. Safe to call from several
// tabs: each delete re-checks references inside this call.
// Snapshots kept in IndexedDB reference clips too; unreadable means keep everything.
async function snapshotHashes(into) {
  return collectHashes(await snapshotStore.values(), into);
}
export async function collectClipGarbage({ now = Date.now(), graceMs = CLIP_GRACE_MS } = {}) {
  const stored = await storage('readonly', (store) => store.getAllKeys());
  const referenced = await snapshotHashes(referencedHashes());
  const plan = planClipSweep({ stored, referenced, ledger: readLedger(), now, graceMs });
  await removeClips(plan.remove);
  try {
    if (Object.keys(plan.ledger).length)
      localStorage.setItem(ORPHAN_LEDGER_KEY, JSON.stringify(plan.ledger));
    else localStorage.removeItem(ORPHAN_LEDGER_KEY);
  } catch {}
  return { removed: plan.remove, pending: Object.keys(plan.ledger) };
}
// Delete a clip that an abandoned upload just created, unless something
// already references it. Returns true when the clip was deleted.
export async function discardClip(hash) {
  let referenced;
  try {
    referenced = await snapshotHashes(referencedHashes());
  } catch {
    return false;
  }
  if (referenced.has(hash)) return false;
  await removeClips([hash]);
  return true;
}
// Run a sweep once the page has settled, without blocking startup.
export function scheduleClipGarbageCollection(delay = 30000) {
  const timer = setTimeout(() => {
    const run = () => collectClipGarbage().catch(() => {});
    if (globalThis.requestIdleCallback) requestIdleCallback(run, { timeout: 60000 });
    else run();
  }, delay);
  return () => clearTimeout(timer);
}
