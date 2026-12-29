import assert from 'node:assert/strict';
import test from 'node:test';
import { MOST_SCREENS, placeScreens, screenMarks, seenScreens, shareOut } from '../screen-photo.js';
import { squareToQuad, through } from '../floor-sight.js';
import { cleanSurface, pictureMatrix } from '../surfaces.js';
import { validateProjection } from '../projection.js';

// A canvas that remembers its rectangles, so that a photo of it can be worked out.
globalThis.document = {
  createElement: () => {
    const rects = [],
      g = { fillStyle: '', fillRect: (x, y, w, h) => rects.push([x, y, x + w, y + h, parseInt(g.fillStyle.slice(1, 3) || '00', 16)]), fillText() {} };
    return { width: 0, height: 0, rects, getContext: () => g };
  },
};
const shade = (c, x, y) => {
  for (let i = c.rects.length - 1; i >= 0; i--) {
    const r = c.rects[i];
    if (x >= r[0] && x < r[2] && y >= r[1] && y < r[3]) return r[4];
  }
  return 0;
};
const near = (a, b, d, what) => assert.ok(Math.abs(a - b) <= d, what + ': ' + a + ' is not ' + b);

// Screens on a wall (metres), seen by a camera at an angle: `quad` is where the wall's corners land.
function photo(screens, wall, quad, w = 1600, h = 1000) {
  const m = squareToQuad(quad),
    // The inverse of the map, up to a factor.
    [a, b, c, d, e, f, g, i] = m,
    k = m[8] ?? 1,
    n = [e * k - f * i, c * i - b * k, b * f - c * e, f * g - d * k, a * k - c * g, c * d - a * f, d * i - e * g, b * g - a * i, a * e - b * d],
    rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [u, v] = [(x + 0.5) / w, (y + 0.5) / h],
        z = n[6] * u + n[7] * v + n[8],
        px = ((n[0] * u + n[1] * v + n[2]) / z) * wall[0],
        py = ((n[3] * u + n[4] * v + n[5]) / z) * wall[1];
      let tone = 60 + ((x * 7 + y * 13) % 9);
      for (const s of screens) {
        const t = (-s.turn * Math.PI) / 180,
          [dx, dy] = [px - s.x, py - s.y],
          sx = dx * Math.cos(t) - dy * Math.sin(t) + s.w / 2,
          sy = dx * Math.sin(t) + dy * Math.cos(t) + s.h / 2;
        if (sx >= 0 && sy >= 0 && sx < s.w && sy < s.h) tone = shade(screenMarks(s.n, Math.round(s.w * 1000), Math.round(s.h * 1000)), sx * 1000, sy * 1000);
      }
      rgba[(y * w + x) * 4] = rgba[(y * w + x) * 4 + 1] = rgba[(y * w + x) * 4 + 2] = tone;
    }
  return { rgba, w, h };
}
const WALL = [
  { n: 0, x: 0.75, y: 0.55, w: 1, h: 0.56, turn: 0 },
  { n: 1, x: 2.1, y: 0.7, w: 0.6, h: 0.45, turn: 25 },
  { n: 2, x: 3.2, y: 0.8, w: 0.5, h: 0.9, turn: 0 },
  { n: 3, x: 1.5, y: 1.5, w: 0.8, h: 0.5, turn: -12.5 },
];

test('screens are found and measured in a photo taken from the side', () => {
  assert.ok(through);
  const { rgba, w, h } = photo(WALL, [4, 2], [[0.06, 0.05], [0.93, 0.2], [0.9, 0.82], [0.1, 0.97]]),
    seen = seenScreens(rgba, w, h, 6);
  assert.deepEqual(seen.map((s) => s.n), [0, 1, 2, 3]);
  const { screens, error } = placeScreens(seen);
  assert.ok(error < 0.02, 'fits: ' + error);
  // The same up to size and place: compare with the first screen.
  const k = WALL[0].w / screens[0].w;
  screens.forEach((s, i) => {
    near(s.w * k, WALL[i].w, 0.02, 'width ' + i);
    near(s.h * k, WALL[i].h, 0.02, 'height ' + i);
    near(s.turn, WALL[i].turn, 1.5, 'turn ' + i);
    near((s.x - screens[0].x) * k, WALL[i].x - WALL[0].x, 0.04, 'across ' + i);
    near((s.y - screens[0].y) * k, WALL[i].y - WALL[0].y, 0.04, 'down ' + i);
  });
});

test('each screen gets the part of the picture that lies behind it', () => {
  const aspect = 16 / 9,
    parts = shareOut(WALL, aspect);
  const [left, right] = [0.25, 3.45],
    k = aspect / (right - left);
  assert.equal(parts[0].view, null);
  near(parts[0].crop[0], 0, 0.001, 'left');
  near(parts[0].crop[2] * aspect, 1 * k, 0.001, 'wide');
  near(parts[2].crop[0] + parts[2].crop[2], 1, 0.001, 'right');
  for (const i of [1, 3]) {
    const s = WALL[i],
      view = cleanSurface({ corners: [[0, 0], [1, 0], [1, 1], [0, 1]], fit: 'cover', view: parts[i].view }).view,
      m = pictureMatrix('cover', view, s.w / s.h, aspect);
    // Its four corners, on the picture and on the wall.
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], c) => {
      near(m[0] * u + m[1] * v + m[2], parts[i].corners[c][0], 0.002, i + ' across ' + c);
      near(m[3] * u + m[4] * v + m[5], parts[i].corners[c][1], 0.002, i + ' down ' + c);
    });
  }
});

test('the marks are a pattern of their own that a receiver accepts', () => {
  const plain = { crop: [0, 0, 1, 1], corners: [[0, 0], [1, 0], [1, 1], [0, 1]], feather: { left: 0, right: 0, top: 0, bottom: 0 } },
    show = (pattern) => validateProjection({ version: 1, layout: 'solo', overlap: 0, selected: 0, grid: true, outputs: [{ ...plain, pattern }] });
  assert.equal(show('screen:' + (MOST_SCREENS - 1)).outputs[0].pattern, 'screen:63');
  assert.throws(() => show('screen:64'));
  assert.throws(() => show('screen:x'));
});
