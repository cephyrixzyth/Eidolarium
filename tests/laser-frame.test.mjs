import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFrame, cornerMap, encodePoints, framePaths, guard, orderPaths, readIlda, sanitizeLaser, shapePaths, shiftColors, testPaths, tracedPaths, writeIlda } from '../laser-frame.js';
import { createHelios, heliosFrame } from '../laser-usb.js';

const lit = (p) => p.r > 0 || p.g > 0 || p.b > 0;
const set = (more) => sanitizeLaser({ level: 1, ...more });
const circle = () => shapePaths('circle', { aspect: 1 });

test('settings are cleaned, start at a fifth of full light and never hold an armed state', () => {
  const s = sanitizeLaser({ level: NaN, pps: 9e9, host: 'a b;c', armed: true, corners: [[0, 0]], masks: [[2, 2, 0, 0], 'x'] });
  assert.equal(s.level, 0.2);
  assert.equal(s.pps, 45000);
  assert.equal(s.host, '');
  assert.equal('armed' in s, false);
  assert.deepEqual(s.corners[2], [1, 1]);
  assert.deepEqual(s.masks, [[1, 1, 0.01, 0.01]]);
});

test('a frame keeps its steps small, its light at the level, and travels dark between lines', () => {
  const { points, dropped } = buildFrame(testPaths(), set({ level: 0.5, pps: 30000 }));
  assert.equal(dropped, 0);
  assert.ok(points.length <= 1500);
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) <= 0.081);
    assert.ok(Math.max(p.r, p.g, p.b) <= 0.5 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1);
  });
  assert.ok(points.some(lit) && points.some((p) => !lit(p)));
});

test('dark zones, corners and mirroring hold for every point', () => {
  const s = set({ corners: [[0.5, 0], [1, 0], [1, 0.5], [0.5, 0.5]], masks: [[0.7, 0, 0.1, 1]] });
  const lights = buildFrame(circle(), s).points.filter(lit);
  assert.ok(lights.length > 20);
  for (const p of lights) {
    assert.ok(p.x >= 0 && p.y >= 0);
    const u = (p.x + 1) / 2;
    assert.ok(u < 0.7 || u > 0.8);
  }
  assert.ok(buildFrame(circle(), set({ ...s, flipX: true })).points.filter(lit).every((p) => p.x <= 0));
  assert.equal(cornerMap([[0, 0], [0, 0], [0, 0], [0, 0]]), null);
});

test('too much to draw drops the shortest lines, not the speed', () => {
  const paths = Array.from({ length: 80 }, (_, i) => ({ points: [[0, i / 80], [i / 80 + 0.01, i / 80]], closed: false, color: [1, 1, 1] }));
  const { points, dropped } = buildFrame(paths, set({ pps: 15000 }));
  assert.ok(dropped > 0 && points.length <= 750);
});

test('a beam that stands still, blinks in place or draws a tiny picture goes dark', () => {
  const still = Array(500).fill({ x: 0.3, y: 0.3, r: 1, g: 1, b: 1 });
  assert.equal(guard(still, 20000).some(lit), false);
  const line = Array.from({ length: 60 }, (_, i) => ({ x: i / 60, y: 0, r: 1, g: 0, b: 0 }));
  assert.equal(guard([...line, ...still], 20000).filter(lit).length, 100);
  const blink = Array.from({ length: 400 }, (_, i) => ({ x: 0.9, y: 0.9, r: i % 2, g: 0, b: 0 }));
  assert.equal(guard([...line, ...blink], 20000).filter(lit).length, 100);
  assert.equal(buildFrame(shapePaths('circle', { size: 0.02, aspect: 1 }), set()).points.some(lit), false);
});

test('lines are ordered nearest first and colours can be moved', () => {
  const far = { points: [[0.9, 0.9], [1, 1]], closed: false }, near = { points: [[0, 0], [0.5, 0.5]], closed: false };
  const [a, b] = orderPaths([far, near]);
  assert.deepEqual(a.points[0], [0.5, 0.5]);
  assert.deepEqual(b.points[0], [0.9, 0.9]);
  const moved = shiftColors([{ x: 1, y: 0, r: 1, g: 0, b: 0 }, { x: 2, y: 0, r: 0, g: 0, b: 0 }], 1);
  assert.deepEqual(moved.map((p) => [p.x, p.r]), [[1, 0], [2, 1]]);
});

test('traced outlines take the colour beside them and split where it changes', () => {
  const pixels = new Uint8ClampedArray(20 * 10 * 4);
  for (let y = 3; y < 7; y++) for (let x = 3; x < 17; x++) pixels.set(x < 10 ? [200, 0, 0, 255] : [0, 0, 100, 255], (y * 20 + x) * 4);
  const loops = [{ points: [[2.5, 2.5], [6, 2.5], [14, 2.5], [16.5, 6.5], [6, 6.5]] }];
  const paths = tracedPaths(loops, 20, 10, pixels);
  assert.deepEqual(paths.map((p) => p.color), [[1, 0, 0], [0, 0, 1], [1, 0, 0]]);
  assert.deepEqual(paths[0].points.at(-1), paths[1].points[0]);
  assert.equal(tracedPaths(loops, 20, 10, null, [0, 1, 0])[0].closed, true);
});

test('ILDA files come back as they were written, and broken ones say so', () => {
  const frame = buildFrame(circle(), set()).points;
  const bytes = writeIlda([frame, frame]);
  const back = readIlda(bytes.buffer);
  assert.equal(back.length, 2);
  assert.equal(back[0].length, frame.length);
  back[0].forEach((p, i) => assert.ok(Math.abs(p.x - frame[i].x) < 1e-4 && Math.abs(p.g - frame[i].g) < 0.003));
  assert.ok(buildFrame(framePaths(back[0]), set()).points.filter(lit).length > 50);
  assert.throws(() => readIlda(bytes.buffer.slice(0, 200)), /cut short/);
  assert.throws(() => readIlda(new ArrayBuffer(64)));
});

test('points are packed for the launcher and for a Helios', () => {
  assert.deepEqual([...encodePoints([{ x: 1, y: -1, r: 1, g: 0.5, b: 0 }])], [127, 255, 128, 1, 255, 128, 0]);
  const one = heliosFrame([{ x: 1, y: -1, r: 1, g: 0, b: 0 }], 20000);
  assert.deepEqual([...one], [255, 240, 0, 255, 0, 0, 255, 32, 78, 1, 0, 2]);
  // Lengths that get stuck lose a point.
  assert.equal(heliosFrame(Array(109).fill({ x: 0, y: 0, r: 0, g: 0, b: 0 }), 20000).length, 108 * 7 + 5);
});

function fakeUsb() {
  const log = [], frames = [];
  const device = {
    vendorId: 0x1209, productId: 0xe500, configuration: {},
    open: async () => {}, close: async () => log.push('close'), claimInterface: async () => {}, selectAlternateInterface: async () => {},
    async transferOut(ep, data) {
      await new Promise((r) => setTimeout(r, 5));
      if (ep === 2) frames.push(data);
      else if (data[0] !== 3) log.push([...data].join());
    },
    transferIn: async () => ({ data: new DataView(Uint8Array.from([0x83, 1]).buffer) }),
  };
  return { usb: { getDevices: async () => [device], addEventListener() {} }, log, frames };
}
const light = (f) => f.slice(0, -5).some((v, i) => i % 7 > 2 && v);
test('a Helios is dark until a frame comes, goes dark in silence, disarms, and shuts its shutter', async () => {
  const { usb, log, frames } = fakeUsb();
  let ended = null;
  const h = createHelios({ usb, onStop: (e) => (ended = e) });
  await h.arm({ pps: 20000 });
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(frames.length && !frames.some(light));
  h.frame(buildFrame(circle(), set()).points);
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(light(frames.at(-1)));
  assert.equal(frames.at(-1).at(-1), 2);
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(light(frames.at(-1)), false);
  await new Promise((r) => setTimeout(r, 2900));
  assert.match(ended, /disarmed/);
  assert.deepEqual(log, ['7,6', '2,1', '1,0', '2,0', 'close']);
});

test('a Helios that is stopped while it connects never gets light', async () => {
  for (const wait of [0, 2, 7, 12]) {
    const { usb, log, frames } = fakeUsb();
    const h = createHelios({ usb });
    const arming = h.arm({ pps: 20000 }).catch((e) => assert.equal(e.name, 'AbortError'));
    await new Promise((r) => setTimeout(r, wait));
    await h.stop();
    await arming;
    h.frame(buildFrame(circle(), set()).points);
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(frames.length, 0);
    assert.ok(!log.includes('2,1') || log.lastIndexOf('2,0') > log.lastIndexOf('2,1'), log.join(' '));
  }
});

test('thousands of short lines do not hold up the picture', () => {
  const paths = Array.from({ length: 6000 }, (_, i) => ({ closed: false, color: [1, 1, 1], points: [[(i % 80) / 80, Math.floor(i / 80) / 80], [(i % 80) / 80 + 0.01, Math.floor(i / 80) / 80]] }));
  const start = performance.now();
  const { points, dropped } = buildFrame(paths, set());
  assert.ok(points.length && dropped > 5000);
  assert.ok(performance.now() - start < 500);
});
