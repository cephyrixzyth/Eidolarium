// Flash check: measures scenes and clips for photosensitive flash risk before
// they reach an audience, and marks risky ones in the scene library and the
// clip layers. Results are kept on this computer, by scene id or clip hash.
import { createFlashMeter, frameCells } from './performance-model.js';

export const FLASH_SCAN_KEY = 'prism-stage.flash-scan.v1';
const MAX_ENTRIES = 2000;

export function createFlashScans(storage = globalThis.localStorage) {
  const read = () => {
    try {
      const data = JSON.parse(storage?.getItem(FLASH_SCAN_KEY) || '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  };
  let cache = read();
  const listeners = new Set();
  return {
    get: (id) => cache[id] || null,
    set(id, result) {
      cache = read();
      cache[id] = {
        worst: Math.round(result.worst * 10) / 10,
        kinds: [...(result.kinds || [])],
        risky: !!result.risky,
        at: Date.now(),
      };
      const ids = Object.keys(cache);
      if (ids.length > MAX_ENTRIES) {
        ids.sort((a, b) => cache[a].at - cache[b].at);
        for (const old of ids.slice(0, ids.length - MAX_ENTRIES)) delete cache[old];
      }
      try {
        storage?.setItem(FLASH_SCAN_KEY, JSON.stringify(cache));
      } catch {
        /* The result still shows for this session. */
      }
      for (const fn of listeners) fn(id);
      return cache[id];
    },
    clear(id) {
      cache = read();
      delete cache[id];
      try {
        storage?.setItem(FLASH_SCAN_KEY, JSON.stringify(cache));
      } catch {
        /* ignore */
      }
      for (const fn of listeners) fn(id);
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

const KIND_WORDS = { general: 'bright flashes', area: 'a flashing area', red: 'red flashes' };

// One sentence for a notice or a tooltip.
export function verdict(result, maxFlashes = 3) {
  if (!result) return 'Not checked for flashes yet.';
  const n = result.worst;
  const rate = n === 0 ? 'no flashes' : 'up to ' + n + (n === 1 ? ' flash' : ' flashes') + ' a second';
  if (!result.risky) return 'Flash check passed: ' + rate + ' (limit ' + maxFlashes + ').';
  const kinds = result.kinds.map((k) => KIND_WORDS[k] || k).join(' and ');
  return 'Flash risk: ' + rate + ' from ' + kinds + '. The flash limiter softens it live; consider another scene or clip for a public show.';
}

// Marks checked scenes on the library cards.
export function decorateGallery(gallery, scans) {
  if (!gallery) return;
  for (const card of gallery.querySelectorAll('.scene-card')) {
    const r = scans.get('scene:' + card.dataset.scene);
    card.classList.toggle('flash-risk', !!r?.risky);
    let mark = card.querySelector('.flash-mark');
    if (!r?.risky) {
      mark?.remove();
      continue;
    }
    if (!mark) {
      mark = document.createElement('i');
      mark.className = 'flash-mark';
      mark.textContent = '⚠';
      (card.querySelector('.art') || card).append(mark);
    }
    mark.title = verdict(r);
    mark.setAttribute('aria-label', mark.title);
  }
}

// Steps through a video at `fps` and measures it like the live limiter does.
// Seeks frame by frame, so it is faster than real time for short clips.
export async function scanVideo(src, { fps = 15, maxSeconds = 120, threshold = 0.1, maxFlashes = 3, progress } = {}) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = src;
  const once = (name) =>
    new Promise((resolve, reject) => {
      const ok = () => {
        video.removeEventListener('error', bad);
        resolve();
      };
      const bad = () => {
        video.removeEventListener(name, ok);
        reject(new Error('The video could not be read.'));
      };
      video.addEventListener(name, ok, { once: true });
      video.addEventListener('error', bad, { once: true });
    });
  try {
    await once('loadeddata');
    const length = Math.min(Number.isFinite(video.duration) ? video.duration : maxSeconds, maxSeconds);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 18;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const meter = createFlashMeter({ threshold });
    const steps = Math.max(1, Math.floor(length * fps));
    for (let i = 0; i <= steps; i++) {
      const t = Math.min(length, i / fps);
      if (Math.abs(video.currentTime - t) > 1e-3) {
        video.currentTime = t;
        await once('seeked');
      }
      ctx.drawImage(video, 0, 0, 32, 18);
      meter.add(frameCells(ctx.getImageData(0, 0, 32, 18).data), t * 1000);
      if (progress && i % fps === 0) progress(i / steps);
    }
    return { ...meter.result(maxFlashes), seconds: length };
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}
