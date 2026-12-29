// Games for floor and wall, as an engine of the Workshop: people step on or
// touch what is projected, and a camera or a depth sensor sees them.
import { buildForm, clamp, targets, validStops, validateOptions } from './lab-form.js';
import { GAMES, SCORED, createGame, shade } from './floor-games.js';
import { createSight, sightMap, visitors } from './floor-sight.js';
import { keepCamera } from './media-camera.js';

export const SOURCES = {
  camera: 'The camera of the studio',
  below: 'The layer below (a depth sensor or any video)',
  none: 'Only the hand control',
};
const MODES = { change: 'What is new against the empty floor', light: 'What is bright (depth sensor, white shapes)', moving: 'Only what moves' };
const CORNERS = ['x1', 'y1', 'x2', 'y2', 'x3', 'y3', 'x4', 'y4'];
const PLACES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const limits = {
  seed: [1, 65535, 1],
  amount: [0, 1, 0.01],
  pace: [0.2, 3, 0.01],
  response: [0, 2, 0.01],
  least: [2, 80, 1],
  handX: [0, 1, 0.001],
  handY: [0, 1, 0.001],
  hand: [0, 1, 0.01],
  ...Object.fromEntries(CORNERS.map((k) => [k, [0, 1, 0.005]])),
};
const NAMES = { amount: 'How many', pace: 'Speed', response: 'Audio force', least: 'Smallest person or foot', handX: 'Hand, left to right', handY: 'Hand, top to bottom', hand: 'Hand presses' };
const COLOURS = ['#04131c', '#0d4a5e', '#e8642c', '#f7b538', '#fff3d6'];

export function floorDefaults() {
  return {
    game: 'water',
    sees: 'camera',
    mode: 'change',
    seed: 41,
    amount: 0.5,
    pace: 1,
    response: 0.7,
    least: 8,
    handX: 0.5,
    handY: 0.5,
    hand: 0,
    x1: 0, y1: 0, x2: 1, y2: 0, x3: 1, y3: 1, x4: 0, y4: 1,
    mirror: false,
    visitors: true,
    score: true,
    marks: false,
    palette: COLOURS.map((color, i) => ({ color, at: i / (COLOURS.length - 1) })),
  };
}
export function validateFloor(value) {
  const s = validateOptions(value, floorDefaults(), limits, { game: Object.keys(GAMES), sees: Object.keys(SOURCES), mode: Object.keys(MODES) }, ['mirror', 'visitors', 'score', 'marks']);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}
const cornersOf = (s) => [0, 1, 2, 3].map((i) => [s['x' + (i + 1)], s['y' + (i + 1)]]);

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateFloor, edit);
  const box = form.group('Game');
  form.select(box, 'game', 'Game', GAMES);
  for (const key of ['amount', 'pace', 'response']) form.range(box, key, NAMES[key], limits[key]);
  form.check(box, 'score', 'Show the score');
  form.check(box, 'visitors', 'Plays by itself while nobody is there');
  const sight = form.group('Who is there');
  form.select(sight, 'sees', 'Seen by', SOURCES);
  form.select(sight, 'mode', 'Looks for', MODES);
  form.range(sight, 'least', NAMES.least, limits.least);
  form.check(sight, 'mirror', 'Mirror left and right');
  form.check(sight, 'marks', 'Show what it sees');
  const area = form.group('Corners of the floor in the camera picture');
  PLACES.forEach((place, i) => {
    form.range(area, 'x' + (i + 1), place + ', across', limits.x1);
    form.range(area, 'y' + (i + 1), place + ', down', limits.y1);
  });
  const hand = form.group('Hand control');
  for (const key of ['hand', 'handX', 'handY']) form.range(hand, key, NAMES[key], limits[key]);
  form.palette(form.group('Colours, from floor to brightest'));
  form.sync();
  return () => form.dispose();
}

const SIGHT_H = 90; // rows read of the camera's picture

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d'),
    box = canvas.width / canvas.height,
    sight = createSight(box),
    small = document.createElement('canvas'),
    seen = small.getContext('2d', { willReadFrequently: true }),
    board = document.createElement('canvas'),
    paint = board.getContext('2d');
  let s = initial,
    colour = shade(s.palette),
    game = createGame(s, box),
    last = null,
    clock = 0,
    looked = -1,
    alone = 99,
    people = [],
    front = null,
    hand = null,
    map = null,
    mapFor = '',
    release = null,
    video = null,
    image = null;
  function camera(on) {
    if (on === Boolean(release)) return;
    release?.();
    release = null;
    if (video) video.srcObject = null;
    video = null;
    if (!on) return;
    video = document.createElement('video');
    video.muted = video.playsInline = true;
    release = keepCamera((stream) => {
      if (!video) return;
      video.srcObject = stream;
      if (stream) video.play().catch(() => {});
    });
  }
  const wantsCamera = () => camera(!options.offline && s.sees === 'camera');
  wantsCamera();
  function look(source, width, height) {
    const w = Math.max(16, Math.min(240, Math.round((SIGHT_H * width) / height))),
      key = [w, s.mirror, ...cornersOf(s).flat()].join();
    if (small.width !== w || small.height !== SIGHT_H) [small.width, small.height] = [w, SIGHT_H];
    if (key !== mapFor) {
      map = sightMap(cornersOf(s), s.mirror, sight.w, sight.h, w, SIGHT_H);
      if (mapFor) sight.reset();
      mapFor = key;
    }
    seen.drawImage(source, 0, 0, w, SIGHT_H);
    const d = seen.getImageData(0, 0, w, SIGHT_H).data,
      gray = new Uint8Array(sight.w * sight.h);
    for (let i = 0; i < gray.length; i++) {
      const k = map[i] * 4;
      if (k >= 0) gray[i] = d[k + 3] ? (d[k] * 77 + d[k + 1] * 150 + d[k + 2] * 29) >> 8 : 0;
    }
    const found = sight.look(gray, clock, s.mode, s.least);
    people = found.people;
    front = { cells: found.front, w: sight.w, h: sight.h };
  }
  // The picture of a game that is made of cells, stretched over the whole canvas.
  const picture = (w, h) => {
    if (board.width !== w || board.height !== h) {
      [board.width, board.height] = [w, h];
      image = null;
    }
    image ||= paint.createImageData(w, h);
    return {
      data: image.data,
      put() {
        paint.putImageData(image, 0, 0);
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(board, 0, 0, box, 1);
      },
    };
  };
  const floor = (a, b) => {
    const fill = g.createLinearGradient(0, 0, 0, 1);
    fill.addColorStop(0, 'rgb(' + colour(a).join() + ')');
    fill.addColorStop(1, 'rgb(' + colour(b).join() + ')');
    g.fillStyle = fill;
    g.fillRect(0, 0, box, 1);
  };
  const START = ['game', 'seed', 'amount'];
  function restart() {
    game = createGame(s, box);
    last = null;
    clock = 0;
    looked = -1;
    alone = 99;
    people = [];
    front = hand = null;
    sight.reset();
  }
  return {
    setSettings(next) {
      const again = START.some((k) => next[k] !== s[k]);
      s = next;
      colour = shade(s.palette);
      if (again) restart();
      wantsCamera();
    },
    clearHistory() {
      restart();
      return true;
    },
    render(t, controls, audio, animated = {}, environment = {}) {
      const v = { ...s, ...animated };
      if (last !== null && t < last) restart();
      const dt = last === null ? 0 : Math.min(options.offline ? 2 : 0.1, t - last);
      last = t;
      clock += dt;
      if (clock - looked >= 1 / 20) {
        looked = clock;
        if (s.sees === 'below' && environment.inputCanvas) look(environment.inputCanvas, environment.inputCanvas.width, environment.inputCanvas.height);
        else if (video?.videoWidth) look(video, video.videoWidth, video.videoHeight);
        else {
          people = [];
          front = null;
        }
      }
      const here = [...people];
      if (v.hand > 0) {
        const pace = (i, k) => (hand && dt ? clamp((([v.handX, v.handY][i] - hand[i]) * k) / dt, -4, 4) : 0);
        here.push({ id: 0, x: v.handX, y: v.handY, size: 0.06 + 0.12 * v.hand, dx: pace(0, box), dy: pace(1, 1) });
        hand = [v.handX, v.handY];
      } else hand = null;
      alone = here.length ? 0 : alone + dt;
      const pretend = s.visitors && alone > 6;
      if (pretend) here.push(...visitors(clock, box));
      const more = { audio: audio || {}, response: v.response, front: pretend ? null : front, colour, floor, picture };
      game.set(v);
      // Long gaps are cut up, so that nothing jumps through anything.
      const pace = 0.45 + 1.375 * controls.motion,
        steps = Math.max(1, Math.ceil(dt / 0.034));
      for (let i = 0; i < steps && dt > 0; i++) game.step((dt / steps) * pace, here, more);
      const zoom = 0.65 + 0.7 * controls.scale,
        brightness = 0.61 + 0.6 * controls.intensity;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.save();
      g.translate(canvas.width / 2, canvas.height / 2);
      // Sizes stay as they are on the floor, so people and pictures meet: only a deliberate change of scale moves them.
      g.scale(canvas.height * (Math.abs(zoom - 1) < 0.02 ? 1 : zoom), canvas.height * (Math.abs(zoom - 1) < 0.02 ? 1 : zoom));
      g.translate(-box / 2, -0.5);
      game.draw(g, more);
      if (s.score && SCORED.includes(s.game)) {
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(' + colour(1).join() + ',.85)';
        // Tiny fonts are rounded by browsers, so the text is drawn large and scaled down.
        g.save();
        g.scale(0.001, 0.001);
        g.font = '700 110px system-ui, sans-serif';
        if (s.game === 'ball') {
          g.fillText(game.points[0], (box / 2 - 0.12) * 1000, 90);
          g.fillText(game.points[1], (box / 2 + 0.12) * 1000, 90);
        } else g.fillText(game.points[0] + game.points[1], (box / 2) * 1000, 90);
        g.restore();
      }
      if (s.marks) {
        if (front) {
          g.fillStyle = 'rgba(255,255,255,.35)';
          for (let i = 0; i < front.cells.length; i++) if (front.cells[i]) g.fillRect(((i % front.w) / front.w) * box, Math.floor(i / front.w) / front.h, box / front.w, 1 / front.h);
        }
        g.strokeStyle = '#ff2d55';
        g.lineWidth = 0.005;
        for (const p of here) {
          g.beginPath();
          g.arc(p.x * box, p.y, 0.03 + p.size * 0.5, 0, Math.PI * 2);
          g.moveTo(p.x * box, p.y);
          g.lineTo(p.x * box + p.dx * 0.2, p.y + p.dy * 0.2);
          g.stroke();
        }
      }
      g.restore();
      if (controls.hue || Math.abs(brightness - 1) > 0.004) {
        // The canvas over itself, through the filter.
        g.save();
        g.globalCompositeOperation = 'copy';
        g.filter = 'hue-rotate(' + controls.hue * 360 + 'deg) brightness(' + brightness + ')';
        g.drawImage(canvas, 0, 0);
        g.restore();
      }
    },
    dispose() {
      camera(false);
      small.width = small.height = board.width = board.height = 1;
    },
  };
}

export const floorLab = {
  id: 'floor',
  title: 'Games for floor and wall',
  defaults: floorDefaults,
  validate: validateFloor,
  motionTargets: targets(Object.fromEntries(['pace', 'response', 'handX', 'handY', 'hand'].map((k) => [k, NAMES[k]])), limits, floorDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
