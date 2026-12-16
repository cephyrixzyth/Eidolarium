import { isNdiChoice, NDI_PREFIX, openNdiStream } from './ndi-input.js';
import { isShareChoice, openShareStream } from './share-input.js';
const subscribers = new Set();
const audioListeners = new Set();
let sharedAudio = null;
let stream = null,
  owners = 0,
  generation = 0,
  requesting = false;
function emit() {
  for (const listener of subscribers) listener(stream);
}
export function cameraStatus() {
  return { stream, requesting };
}
// A screen or tab capture can carry the shared tab's sound. Listeners receive
// a stream holding a copy of that audio, then (null, thatStream) once the capture stops.
export function onSharedAudio(listener) {
  audioListeners.add(listener);
  return () => audioListeners.delete(listener);
}
function emitSharedAudio(next, previous = null) {
  for (const listener of audioListeners) listener(next, previous);
}
function releaseSharedAudio() {
  const old = sharedAudio;
  sharedAudio = null;
  if (!old) return;
  emitSharedAudio(null, old);
  for (const track of old.getTracks()) track.stop();
}
export function stopCamera() {
  generation++;
  requesting = false;
  releaseSharedAudio();
  const old = stream;
  stream = null;
  for (const track of old?.getTracks() || []) {
    track.onended = null;
    track.stop();
  }
  emit();
}
export function keepCamera(listener) {
  owners++;
  subscribers.add(listener);
  listener(stream);
  let alive = true;
  return () => {
    if (!alive) return;
    alive = false;
    subscribers.delete(listener);
    owners--;
    // A compositor creates the replacement player before disposing its old slot.
    queueMicrotask(() => {
      if (!owners) stopCamera();
    });
  };
}
// Live video choice: '' (default camera), a camera deviceId, or 'screen' for a
// screen, window or tab capture. Remembered on this computer.
const CHOICE_KEY = 'prism-stage.live-video.v1';
export function liveVideoChoice() {
  try {
    return localStorage.getItem(CHOICE_KEY) || '';
  } catch {
    return '';
  }
}
export function setLiveVideoChoice(value) {
  try {
    localStorage.setItem(CHOICE_KEY, String(value || '').slice(0, 200));
  } catch {
    /* optional */
  }
}
export async function listCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === 'videoinput' && d.deviceId)
    .map((d, i) => ({ id: d.deviceId, label: d.label || 'Camera ' + (i + 1) }));
}
function requestVideo(choice) {
  if (isNdiChoice(choice)) return openNdiStream(choice.slice(NDI_PREFIX.length));
  if (isShareChoice(choice)) return openShareStream(choice);
  if (choice === 'screen') {
    if (!navigator.mediaDevices?.getDisplayMedia)
      throw new Error('Screen capture is not available in this browser.');
    // Ask for the tab's sound too. Chrome and Edge offer a "Share tab audio"
    // checkbox in the picker; browsers without display audio return video only.
    const options = { video: { frameRate: 60 }, audio: true, systemAudio: 'include', selfBrowserSurface: 'exclude' };
    return navigator.mediaDevices.getDisplayMedia(options).catch((e) => {
      if (e?.name !== 'TypeError') throw e;
      return navigator.mediaDevices.getDisplayMedia({ ...options, audio: false, systemAudio: undefined });
    });
  }
  const video = choice ? { deviceId: { exact: choice } } : true;
  return navigator.mediaDevices.getUserMedia({ video, audio: false }).catch((e) => {
    // A remembered camera that is unplugged falls back to the default one.
    if (choice && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError'))
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    throw e;
  });
}
// This is called only by the explicit Enable camera button.
export async function enableCamera(choice = liveVideoChoice()) {
  if (stream || requesting) return;
  if (!isNdiChoice(choice) && !isShareChoice(choice) && !navigator.mediaDevices?.getUserMedia)
    throw new Error('Camera input needs a secure localhost or HTTPS page and browser camera support.');
  const ticket = ++generation;
  requesting = true;
  emit();
  try {
    const obtained = await requestVideo(choice);
    if (ticket !== generation || !owners) {
      obtained.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = obtained;
    for (const track of stream.getVideoTracks()) track.onended = stopCamera;
    const sound = choice === 'screen' ? stream.getAudioTracks() : [];
    if (sound.length && audioListeners.size) {
      // The audio input owns a copy, so switching audio sources never stops the video.
      sharedAudio = new MediaStream(sound.map((track) => track.clone()));
      emitSharedAudio(sharedAudio);
    }
  } catch (e) {
    if (ticket !== generation) return;
    if (isNdiChoice(choice)) throw new Error(e.message || 'NDI input could not start.');
    if (isShareChoice(choice)) throw new Error(e.message || 'Spout or Syphon input could not start.');
    const note =
      e.name === 'NotAllowedError' && choice === 'screen'
        ? 'Screen capture was cancelled or blocked.'
        : e.name === 'NotAllowedError'
        ? 'Camera access was denied. Allow video for this local studio, then click Enable camera.'
        : e.name === 'NotFoundError'
          ? 'No camera was found. Connect a camera and try again.'
          : 'The camera could not start. Check the device and its availability.';
    throw new Error(note);
  } finally {
    if (ticket === generation) {
      requesting = false;
      emit();
    }
  }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', stopCamera);
