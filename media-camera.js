import { isNdiChoice, NDI_PREFIX, openNdiStream } from './ndi-input.js';
import { isPhoneChoice, openPhoneStream, onPhones, PHONE, phoneLabel } from './phone-camera.js';
import { isShareChoice, openShareStream, shareLabel } from './share-input.js';
import { isStreamChoice, openNetworkStream } from './stream-input.js';
import { isDepthChoice, openDepthStream } from './depth-sensor.js';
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
  clearTimeout(stallTimer);
  activeChoice = null;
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
// Backup live video: used when the running input ends (a camera unplugged, a
// capture stopped) or a network source stops sending frames for a while.
// 'none' means no backup; '' is the default camera.
const BACKUP_KEY = 'eidolarium.live-video-backup.v1';
export function liveVideoBackup() {
  try {
    return localStorage.getItem(BACKUP_KEY) ?? 'none';
  } catch {
    return 'none';
  }
}
export function setLiveVideoBackup(value) {
  try {
    localStorage.setItem(BACKUP_KEY, String(value ?? 'none').slice(0, 200));
  } catch {
    /* optional */
  }
}
let activeChoice = null,
  failoverMs = 3000,
  stallTimer = 0;
const failoverListeners = new Set();
export function setVideoFailoverSeconds(seconds) {
  failoverMs = Math.max(0, Number(seconds) || 0) * 1000;
}
// Listeners get { from, to, ok, error } after the live video drops.
export function onVideoFailover(listener) {
  failoverListeners.add(listener);
  return () => failoverListeners.delete(listener);
}
// Which input should take over when `current` drops, or null for none.
export function backupFor(current, backup) {
  if (backup === 'none' || backup == null || backup === current || backup === 'screen') return null;
  return backup;
}
async function dropped(reason) {
  clearTimeout(stallTimer);
  const from = activeChoice;
  const to = backupFor(from, liveVideoBackup());
  if (to === null) {
    if (reason === 'ended') stopCamera();
    for (const fn of failoverListeners) fn({ from, to: null, ok: false });
    return;
  }
  stopCamera();
  try {
    await enableCamera(to);
    for (const fn of failoverListeners) fn({ from, to, ok: true });
  } catch (e) {
    for (const fn of failoverListeners) fn({ from, to, ok: false, error: e.message });
  }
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
const CHOICE_KEY = 'eidolarium.live-video.v1';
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
  if (isDepthChoice(choice)) return openDepthStream(choice);
  if (isStreamChoice(choice)) return openNetworkStream(choice);
  if (isPhoneChoice(choice)) return openPhoneStream(choice);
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
  if (!isNdiChoice(choice) && !isShareChoice(choice) && !isDepthChoice(choice) && !isStreamChoice(choice) && !isPhoneChoice(choice) && !navigator.mediaDevices?.getUserMedia)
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
    activeChoice = choice;
    for (const track of stream.getVideoTracks()) {
      track.onended = () => dropped('ended');
      track.addEventListener?.('eidolarium-stalled', () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => dropped('stalled'), failoverMs);
      });
      track.addEventListener?.('eidolarium-resumed', () => clearTimeout(stallTimer));
    }
    const sound = choice === 'screen' ? stream.getAudioTracks() : [];
    if (sound.length && audioListeners.size) {
      // The audio input owns a copy, so switching audio sources never stops the video.
      sharedAudio = new MediaStream(sound.map((track) => track.clone()));
      emitSharedAudio(sharedAudio);
    }
  } catch (e) {
    if (ticket !== generation) return;
    if (isNdiChoice(choice)) throw new Error(e.message || 'NDI input could not start.');
    if (isPhoneChoice(choice) || isDepthChoice(choice) || isStreamChoice(choice)) throw e;
    if (isShareChoice(choice)) throw new Error(e.message || shareLabel(choice).split(':')[0] + ' input could not start.');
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

// A phone that starts sending takes over at once where phones are the chosen
// live video and a camera layer waits for it.
onPhones(({ name, on }) => {
  const choice = liveVideoChoice();
  if (on && owners && !stream && !requesting && (choice === PHONE || phoneLabel(choice) === 'Phone: ' + name)) enableCamera(choice).catch(() => {});
});
