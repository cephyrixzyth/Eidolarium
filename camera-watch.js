// What the default camera sees, as live data (live-data.js): movement and touch
// in a zone, moving shapes, hands and their signs, things, QR codes, and printed text. All of
// it runs on this computer (camera-ai-worker.js for hands and things) and only
// while the show has a camera source.
import { createModelRunner } from './camera-ai.js';
import { keepCamera } from './media-camera.js';
import { readQr } from './qr-read.js';
import { createTextReader, hasText } from './text-read.js';

export const SEES = [
  ['movement', 'Movement in the zone', 0, 0.2],
  ['cover', 'How much of the zone is covered', 0, 0.5],
  ['shapes', 'Number of moving shapes', 0, 5],
  ['shapeX', 'First shape, left to right', 0, 1],
  ['shapeY', 'First shape, bottom to top', 0, 1],
  ['sign', 'Hand sign', 0, 1],
  ['hands', 'Number of hands', 0, 2],
  ['handX', 'Hand, left to right', 0, 1],
  ['handY', 'Hand, bottom to top', 0, 1],
  ['pinch', 'Thumb and finger apart', 0, 1],
  ['things', 'Number of things', 0, 5],
  ['qr', 'QR code', 0, 1],
  ['text', 'Printed text', 0, 1],
];
export const SIGNS = [
  ['', 'Any (its name)'],
  ['Open_Palm', 'Open hand'],
  ['Closed_Fist', 'Fist'],
  ['Pointing_Up', 'Finger up'],
  ['Thumb_Up', 'Thumb up'],
  ['Thumb_Down', 'Thumb down'],
  ['Victory', 'V sign'],
  ['ILoveYou', 'Love sign'],
];
export const THINGS = ['person', 'bottle', 'wine glass', 'cup', 'cell phone', 'book', 'chair', 'sports ball', 'frisbee', 'umbrella', 'handbag', 'backpack', 'dog', 'cat', 'bird', 'bicycle', 'car', 'potted plant', 'teddy bear', 'scissors', 'banana', 'apple', 'orange', 'cake', 'laptop', 'remote', 'keyboard', 'mouse', 'clock', 'vase'];
const W = 80,
  H = 45;
export const usesZone = (see) => ['movement', 'cover', 'text'].includes(see);
export const usesHands = (see) => ['sign', 'hands', 'handX', 'handY', 'pinch'].includes(see);

/** Which cells differ from the background, which learns slowly what stays. */
export function createScene(learn = 0.02) {
  let back = null,
    last = null;
  return (gray, dt = 1 / 15) => {
    const n = gray.length,
      front = new Uint8Array(n),
      moved = new Uint8Array(n);
    if (!back || back.length !== n) {
      back = Float32Array.from(gray);
      last = Float32Array.from(gray);
      return { front, moved };
    }
    // The camera's own change of exposure moves everything at once and is no movement.
    let shift = 0;
    const steps = [];
    for (let i = 0; i < n; i += 7) steps.push(gray[i] - last[i]);
    steps.sort((a, b) => a - b);
    shift = steps[steps.length >> 1];
    const rate = 1 - Math.pow(1 - learn, dt * 15);
    for (let i = 0; i < n; i++) {
      if (Math.abs(gray[i] - last[i] - shift) > 14) moved[i] = 1;
      back[i] += shift;
      if (Math.abs(gray[i] - back[i]) > 22) front[i] = 1;
      back[i] += (gray[i] - back[i]) * (front[i] ? rate * 0.15 : rate);
      last[i] = gray[i];
    }
    return { front, moved };
  };
}

/** Joined areas of at least `least` cells: their middle (0..1, up is up) and size. */
export function findShapes(front, w, h, least = 24) {
  const seen = new Uint8Array(front.length),
    shapes = [];
  for (let i = 0; i < front.length; i++) {
    if (!front[i] || seen[i]) continue;
    const list = [i];
    seen[i] = 1;
    let sx = 0,
      sy = 0;
    for (let k = 0; k < list.length; k++) {
      const x = list[k] % w,
        y = (list[k] / w) | 0;
      sx += x;
      sy += y;
      // Two cells of reach, so a thin gap does not split a person.
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx,
            ny = y + dy,
            j = ny * w + nx;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && front[j] && !seen[j]) {
            seen[j] = 1;
            list.push(j);
          }
        }
    }
    if (list.length >= least) shapes.push({ x: (sx / list.length + 0.5) / w, y: 1 - (sy / list.length + 0.5) / h, size: list.length / front.length });
  }
  return shapes.sort((a, b) => b.size - a.size).slice(0, 12);
}

/** Gives shapes numbers that stay with them while they move. Oldest first. */
export function createFollower({ reach = 0.2, patience = 0.6 } = {}) {
  let known = [],
    next = 1;
  return (shapes, now) => {
    const pairs = [];
    known.forEach((k, a) => shapes.forEach((s, b) => pairs.push([Math.hypot(k.x - s.x, k.y - s.y), a, b])));
    pairs.sort((p, q) => p[0] - q[0]);
    const usedA = new Set(),
      usedB = new Set();
    for (const [d, a, b] of pairs) {
      if (d > reach || usedA.has(a) || usedB.has(b)) continue;
      usedA.add(a);
      usedB.add(b);
      Object.assign(known[a], shapes[b], { at: now });
    }
    known = known.filter((k) => now - k.at < patience);
    shapes.forEach((s, b) => usedB.has(b) || known.push({ ...s, id: next++, at: now, since: now }));
    // Noise comes and goes; a shape counts once it has stayed a moment.
    return known.filter((k) => now - k.since >= 0.2);
  };
}

/** The share of a zone's cells that are set. zone: [x, y, width, height] as shares, from the top left. */
export function shareIn(cells, w, h, [x, y, zw, zh]) {
  const x0 = Math.floor(x * w), x1 = Math.max(x0 + 1, Math.ceil((x + zw) * w)), y0 = Math.floor(y * h), y1 = Math.max(y0 + 1, Math.ceil((y + zh) * h));
  let on = 0,
    all = 0;
  for (let j = y0; j < Math.min(h, y1); j++)
    for (let i = x0; i < Math.min(w, x1); i++) {
      all++;
      on += cells[j * w + i];
    }
  return all ? on / all : 0;
}

/** The measures of the hands MediaPipe found. */
export function handMeasures(hands) {
  const h = hands[0];
  if (!h) return { hands: 0, sign: '' };
  const p = h.points;
  const palm = Math.hypot(p[0].x - p[9].x, p[0].y - p[9].y) || 1;
  return { hands: hands.length, sign: hands.map((x) => x.sign).find(Boolean) || '', handX: (p[0].x + p[9].x) / 2, handY: 1 - (p[0].y + p[9].y) / 2, pinch: Math.min(1, Math.hypot(p[4].x - p[8].x, p[4].y - p[8].y) / palm / 1.4) };
}

/** Watches the camera for the sources that need it; read(source) gives its value, undefined until there is one. */
export function createCameraWatch({ camera = keepCamera, textReader = createTextReader } = {}) {
  let release = null,
    video = null,
    hands = null,
    things = null,
    reader = null,
    small = null,
    large = null,
    native = null;
  let scene, follow, sawAt, qrAt, qrBusy, last, needs;
  let reading = null;
  const reset = () => {
    scene = createScene();
    follow = createFollower();
    sawAt = qrAt = 0;
    qrBusy = false;
    needs = '';
    last = { front: null, moved: null, shapes: [], hand: null, things: null, qr: '', qrSeen: 0, texts: new Map() };
  };
  reset();
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  const grayOf = (k, w, h) => {
    k.drawImage(video, 0, 0, w, h);
    const d = k.getImageData(0, 0, w, h).data,
      out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    return out;
  };
  function stop() {
    if (!release) return;
    release();
    release = null;
    video.srcObject = null;
    video = null;
    hands?.dispose();
    things?.dispose();
    reader?.dispose();
    hands = things = reader = reading = null;
    reset();
  }
  function start() {
    video = document.createElement('video');
    video.muted = video.playsInline = true;
    release = camera((stream) => {
      if (!video) return;
      video.srcObject = stream;
      if (stream) video.play().catch(() => {});
    });
  }
  const zoneOf = (s) => (s.mirror ? [1 - s.zone[0] - s.zone[2], ...s.zone.slice(1)] : s.zone);
  // One zone at a time, the one read longest ago first, with a pause between.
  function lookForText(sources, now) {
    const zones = new Map(sources.map((s) => [String(zoneOf(s)), zoneOf(s)]));
    for (const key of last.texts.keys()) if (!zones.has(key)) last.texts.delete(key);
    for (const key of zones.keys()) if (!last.texts.has(key)) last.texts.set(key, { text: undefined, at: -1e9, missed: 0 });
    const [key, found] = [...last.texts].sort((a, b) => a[1].at - b[1].at)[0];
    if (reading || now - found.at < 500) return;
    found.at = now;
    reader ||= textReader();
    const mine = (reading = reader.read(video, zones.get(key)).then((text) => {
      if (reading === mine) reading = null;
      if (text === null) return;
      // One blurred frame does not take the text away.
      found.missed = text ? 0 : found.missed + 1;
      if (text || found.missed > 1 || found.text === undefined) found.text = text;
    }));
  }
  async function lookForQr(now) {
    qrBusy = true;
    try {
      let text = null;
      if (native === null)
        native = globalThis.BarcodeDetector && (await BarcodeDetector.getSupportedFormats().catch(() => [])).includes('qr_code') ? new BarcodeDetector({ formats: ['qr_code'] }) : false;
      if (native) text = (await native.detect(video))[0]?.rawValue ?? null;
      else {
        const h = Math.round((480 * video.videoHeight) / video.videoWidth);
        if (large?.canvas.height !== h) large = canvas(480, h);
        text = readQr(grayOf(large, 480, h), 480, h);
      }
      if (text) Object.assign(last, { qr: text.slice(0, 400), qrSeen: now });
      // Gone for a second and a half, so the same code can be shown again.
      else if (last.qr && now - last.qrSeen > 1500) last.qr = '';
    } catch {
      // The camera went away between two frames.
    } finally {
      qrBusy = false;
    }
  }
  return {
    /** Every frame, with the sources of the kind camera. */
    tick(sources, now) {
      if (!sources.length) return stop();
      if (!release) start();
      if (!video?.videoWidth) return;
      needs = sources.map((s) => s.see);
      if (needs.some((s) => ['movement', 'cover', 'shapes', 'shapeX', 'shapeY'].includes(s)) && now - sawAt >= 60) {
        small ||= canvas(W, H);
        const seen = scene(grayOf(small, W, H), Math.min(1, (now - sawAt) / 1000));
        sawAt = now;
        Object.assign(last, seen, { shapes: follow(findShapes(seen.front, W, H), now / 1000) });
      }
      if (needs.some(usesHands)) {
        hands ||= createModelRunner('hands', (m) => (last.hand = handMeasures(m.hands)), { size: 320 });
        if (now - (last.handAt || 0) >= 66 && hands.send(video, now)) last.handAt = now;
      }
      if (needs.includes('things')) {
        things ||= createModelRunner('things', (m) => (last.things = m.things), { size: 320 });
        if (now - (last.thingsAt || 0) >= 200 && things.send(video, now)) last.thingsAt = now;
      }
      if (needs.includes('qr') && !qrBusy && now - qrAt >= 250) {
        qrAt = now;
        lookForQr(now);
      }
      if (needs.includes('text')) lookForText(sources.filter((s) => s.see === 'text'), now);
      else if (reader) {
        reader.dispose();
        reader = reading = null;
      }
    },
    read(s) {
      const across = (x) => (s.mirror ? 1 - x : x);
      if (s.see === 'movement' || s.see === 'cover') {
        const cells = s.see === 'cover' ? last.front : last.moved;
        return cells ? Math.round(shareIn(cells, W, H, zoneOf(s)) * 1000) / 1000 : undefined;
      }
      if (s.see === 'shapes') return last.front ? last.shapes.length : undefined;
      if (s.see === 'shapeX' || s.see === 'shapeY') return last.shapes[0] ? (s.see === 'shapeX' ? across(last.shapes[0].x) : last.shapes[0].y) : undefined;
      if (s.see === 'things') return last.things ? last.things.filter((t) => t === s.want).length : undefined;
      if (s.see === 'text') {
        const found = last.texts.get(String(zoneOf(s)))?.text;
        return found === undefined || !s.want ? found : hasText(found, s.want);
      }
      if (s.see === 'qr') return s.want ? last.qr === s.want : last.qr;
      if (!last.hand) return undefined;
      if (s.see === 'sign') return s.want ? last.hand.sign === s.want : (SIGNS.find(([v]) => v && v === last.hand.sign)?.[1] ?? '');
      const v = last.hand[s.see];
      return v === undefined ? undefined : s.see === 'handX' ? across(v) : v;
    },
    /** What stands in the way, or ''. */
    problem(s) {
      if (!video?.srcObject) return 'The camera is off. Press Turn on the camera.';
      return (usesHands(s.see) && hands?.error) || (s.see === 'things' && things?.error) || (s.see === 'text' && reader?.error) || '';
    },
    dispose: stop,
  };
}

// ── Speech ──
/** Captions of what is said, by the browser's own recogniser. */
export function createListener() {
  const Recogniser = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  let rec = null,
    lang = '',
    text,
    error = '',
    wait = 0;
  function stop() {
    const old = rec;
    rec = null;
    text = undefined;
    error = '';
    old?.abort();
  }
  function start(next) {
    lang = next;
    rec = new Recogniser();
    const mine = rec;
    Object.assign(rec, { continuous: true, interimResults: true, lang: lang || navigator.language });
    rec.onresult = (e) => {
      error = '';
      wait = 0;
      text = [...e.results].slice(-2).map((r) => r[0].transcript.trim()).join(' ').slice(-400);
    };
    rec.onerror = (e) => {
      error = { 'not-allowed': 'The microphone is not allowed for this page.', network: 'The browser could not reach its speech service.', 'language-not-supported': 'This language is not supported.', 'audio-capture': 'No microphone was found.' }[e.error] || '';
      if (error) wait = Math.min(30000, (wait || 1000) * 2);
    };
    // It stops by itself after a silence.
    rec.onend = () => mine === rec && setTimeout(() => mine === rec && start(lang), wait || 200);
    try {
      rec.start();
    } catch (e) {
      error = e.message;
    }
  }
  return {
    /** null when no source needs it. */
    tick(want) {
      if (want === null || !Recogniser) return void (rec && stop());
      if (rec && want === lang) return;
      if (rec) stop();
      start(want);
    },
    read: () => text,
    problem: () => (Recogniser ? error : 'This browser has no speech recognition. Chrome and Edge have it.'),
  };
}
