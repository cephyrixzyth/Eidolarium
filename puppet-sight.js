// Watches one person, or several faces, for puppets: a shared camera and up to
// three models (face, hands, body), each in its own worker, so that several
// layers cost no more than one. Everything runs on this computer.
import { createModelRunner } from './camera-ai.js';
import { cameraStatus, enableCamera, keepCamera } from './media-camera.js';
import { bodyNumbers, faceNumbers, handNumbers, keepPlaces, mirrorShapes, plainShapes } from './puppet-model.js';

const GONE = 700; // milliseconds until something that is no longer seen lets go
const users = new Set();
let video = null,
  release = null,
  runners = {},
  countFor = 0,
  raw = { faces: [], hands: [], body: null },
  seenAt = { faces: -1e9, hands: -1e9, body: -1e9 },
  sentAt = {};

const wants = () => {
  const out = { faces: 0, hands: false, body: false };
  for (const u of users) {
    out.faces = Math.max(out.faces, u.want.faces || 0);
    out.hands ||= Boolean(u.want.hands);
    out.body ||= Boolean(u.want.body);
  }
  return out;
};
function start() {
  if (video) return;
  video = document.createElement('video');
  video.muted = video.playsInline = true;
  release = keepCamera((stream) => {
    if (!video) return;
    video.srcObject = stream;
    if (stream) video.play().catch(() => {});
  });
}
function stop() {
  release?.();
  release = null;
  if (video) video.srcObject = null;
  video = null;
  for (const r of Object.values(runners)) r.dispose();
  runners = {};
  raw = { faces: [], hands: [], body: null };
}
function take(kind, value, some) {
  if (some) seenAt[kind] = performance.now();
  if (some || performance.now() - seenAt[kind] > GONE) raw[kind] = value;
}
function runner(kind, faces) {
  if (kind === 'expression' && countFor !== faces) {
    runners.expression?.dispose();
    delete runners.expression;
    countFor = faces;
  }
  return (runners[kind] ||= createModelRunner(
    kind,
    (m) => {
      if (kind === 'expression') take('faces', m.faces || [], m.faces?.length);
      else if (kind === 'hands') take('hands', m.hands || [], m.hands?.length);
      else take('body', m.landmarks ? m : null, m.landmarks);
    },
    { size: kind === 'expression' ? 480 : 384, load: kind === 'expression' ? { count: faces } : {} },
  ));
}
let lastPlace = -1;
function look(now) {
  if (!video?.videoWidth) return;
  const w = wants();
  for (const [kind, on, rate] of [['expression', w.faces, 30], ['hands', w.hands, 24], ['pose', w.body, 24]]) {
    if (!on) {
      runners[kind]?.dispose();
      delete runners[kind];
      continue;
    }
    if (now - (sentAt[kind] ?? -1e9) >= 1000 / rate - 2 && (video.currentTime !== lastPlace || now - sentAt[kind] > 200)) {
      if (runner(kind, w.faces).send(video, now)) sentAt[kind] = now;
    }
  }
}

/** Joins the watch: `want` is { faces: how many, hands, body }. The camera starts only once someone enables it. */
export function watchPerson(want) {
  const user = { want };
  users.add(user);
  start();
  let places = [];
  return {
    want(next) {
      user.want = next;
    },
    /** What is seen now, as puppet numbers; `faces` keeps each person in one place of the list. */
    look(mirror = true, now = performance.now()) {
      look(now);
      const faces = keepPlaces(
        places,
        raw.faces.slice(0, user.want.faces || 0).map((f) => ({ ...faceNumbers(f, mirror), points: f.points, shapes: plainShapes(mirror ? mirrorShapes(f.shapes) : f.shapes) })),
        user.want.faces || 0,
      );
      places = faces;
      const hands = { left: null, right: null };
      if (user.want.hands)
        for (const h of raw.hands) {
          const n = handNumbers(h, mirror);
          // Two hands of one side are two hands of one person, one of them misread.
          const side = hands[n.side] ? (n.side === 'left' ? 'right' : 'left') : n.side;
          hands[side] = { ...n, side };
        }
      return { faces, hands, body: user.want.body && raw.body ? bodyNumbers(raw.body, mirror) : null, aspect: video?.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9 };
    },
    get status() {
      if (!video?.srcObject) return 'camera';
      const all = Object.values(runners).map((r) => r.status);
      return all.find((s) => s !== 'ready' && s !== 'loading') || (all.includes('loading') || !all.length ? 'loading' : 'ready');
    },
    dispose() {
      users.delete(user);
      // The player of the next look may join in the same moment.
      queueMicrotask(() => {
        if (!users.size) stop();
      });
    },
  };
}

/** A line of an editor that turns the studio's camera on and says what the models are doing. */
export function cameraRow(form, box, needed = () => true) {
  const line = document.createElement('p'),
    button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Enable camera';
  line.className = 'hint';
  button.className = 'puppet-camera';
  box.append(button, line);
  let failed = '';
  const paint = () => {
    const on = needed(form.get()),
      { stream, requesting } = cameraStatus();
    button.hidden = !on || Boolean(stream);
    button.disabled = requesting;
    line.hidden = !on;
    line.textContent = stream ? 'The camera is on. Pictures stay on this computer.' : requesting ? 'Waiting for camera access…' : failed || 'The camera is off. Enable it for this browser session.';
  };
  button.onclick = () => {
    failed = '';
    enableCamera().catch((e) => {
      failed = e.message;
      paint();
    });
  };
  const release = keepCamera(() => queueMicrotask(paint));
  form.bindings.push(paint);
  form.cleanups.push(release);
  return paint;
}
