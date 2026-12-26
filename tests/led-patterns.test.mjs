import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUniverses, pixelPlaces, powerScale, sanitizeFixtures, stripParts, testColours } from '../dmx.js';
import { applyPatterns, defaultLayer, patternAt, safeBeats, sanitizeLayers } from '../led-patterns.js';
import { parseOfl, patchCsv, patchFromCsv, placeRig } from '../fixture-files.js';
import { adalightFrame, createSerialLights, enttecFrame, firmataFrame, pixelRun, tpm2Frame } from '../serial-lights.js';

const strip = (more = {}) => sanitizeFixtures([{ type: 'strip', name: 'S', count: 4, x: 0, y: 0, x2: 1, y2: 0, ...more }])[0];
const layer = (more) => sanitizeLayers([{ ...defaultLayer(), on: true, color: '#ff0000', ...more }])[0];

test('strips without the new options are stored as before', () => {
  assert.deepEqual(Object.keys(strip()).sort(), ['address', 'count', 'name', 'order', 'size', 'type', 'universe', 'x', 'x2', 'y', 'y2']);
});

test('strip layouts: curve, ring, grid and snake', () => {
  const near = (a, b) => assert.ok(a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < 0.01), JSON.stringify(a));
  near(pixelPlaces(strip({ layout: 'snake', cols: 2, y2: 1 })), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  near(pixelPlaces(strip({ layout: 'grid', cols: 2, y2: 1 })), [[0, 0], [1, 0], [0, 1], [1, 1]]);
  near(pixelPlaces(strip({ layout: 'ring', x: 0.5, y: 0.5, x2: 0.75, y2: 0.5 }), 1), [[0.75, 0.5], [0.5, 0.75], [0.25, 0.5], [0.5, 0.25]]);
  const curve = pixelPlaces(strip({ layout: 'curve', count: 21, cx: 0.5, cy: 1 }), 1);
  near([curve[0], curve[10], curve[20]], [[0, 0], [0.5, 0.5], [1, 0]]);
  const gaps = curve.slice(1).map((p, i) => Math.hypot(p[0] - curve[i][0], p[1] - curve[i][1]));
  assert.ok(Math.max(...gaps) / Math.min(...gaps) < 1.05, 'pixels sit evenly along the curve');
});

test('RGBW pixels, a supply limit, a brightness curve and dithering', () => {
  const w = strip({ white: true, count: 130 });
  assert.deepEqual(stripParts(w).map((p) => [p.universe, p.pixels, p.channels]), [[0, 128, 512], [1, 2, 8]]);
  const u = buildUniverses([w], [Array(130).fill([100, 60, 50])]);
  assert.deepEqual([...u.get(1).slice(0, 5)], [50, 10, 0, 50, 50]);
  const limited = strip({ count: 100, maxAmps: 3 });
  const white = Array(100).fill([255, 255, 255]);
  assert.equal(powerScale(limited, white), 0.5);
  assert.equal(buildUniverses([limited], [white]).get(0)[0], 128);
  assert.equal(powerScale(limited, white, 0.4), 1);
  assert.equal(buildUniverses([strip({ gamma: 2 })], [[[128, 0, 0]]]).get(0)[0], 64);
  const dither = new Map();
  let sum = 0;
  for (let i = 0; i < 100; i++) sum += buildUniverses([strip()], [[[10.3, 0, 0]]], 1, -1, [], { dither }).get(0)[0];
  assert.ok(Math.abs(sum / 100 - 10.3) < 0.02);
});

test('custom channel layouts', () => {
  const [f] = sanitizeFixtures([{ type: 'custom', address: 10, channels: ['pan', 'panFine', 'tilt', 'dimmer', 'red', 'green', 'blue', 'white', 'cyan'].map((role) => ({ role })).concat({ role: 'fixed', value: 200 }, { role: 'nonsense' }) }]);
  assert.equal(f.channels.length, 10);
  const u = buildUniverses([f], [[[200, 100, 50]]], 0.5, -1, [[0.5, 1]]).get(0);
  assert.deepEqual([...u.slice(9, 19)], [128, 0, 255, 128, 150, 50, 0, 50, 55, 200]);
  const [d] = sanitizeFixtures([{ type: 'custom', channels: [{ role: 'dimmer' }, { role: 'white' }] }]);
  assert.deepEqual([...buildUniverses([d], [[[200, 100, 50]]], 0.5).get(0).slice(0, 2)], [100, 255]);
});

test('patterns move with the beat, blend, and keep to their target', () => {
  const black = [Array(4).fill([0, 0, 0])];
  const reds = (l, beats, more) => applyPatterns([strip()], black, [l], { beats, ...more })[0].map((c) => Math.round(c[0]));
  assert.deepEqual(reds(layer({ width: 0.25, beats: 4 }), 0), [255, 0, 0, 0]);
  assert.deepEqual(reds(layer({ width: 0.25, beats: 4 }), 2), [0, 0, 255, 0]);
  assert.deepEqual(reds(layer({ pattern: 'meter' }), 0, { level: 0.5 }), [255, 255, 255, 0]);
  assert.deepEqual(reds(layer({ pattern: 'solid', level: 0.5 }), 0), [128, 128, 128, 128]);
  const under = [[[10, 20, 30]], [[10, 20, 30]]];
  const lights = sanitizeFixtures([{ type: 'rgb', group: 'Truss' }, { type: 'rgb' }]);
  assert.deepEqual(applyPatterns(lights, under, [layer({ pattern: 'solid', target: 'Truss', blend: 'add' })]), [[[255, 20, 30]], [[10, 20, 30]]]);
  assert.deepEqual(applyPatterns(lights, under, [layer({ pattern: 'solid', blend: 'multiply', color: '#ff0000' })])[1], [[10, 0, 0]]);
  assert.equal(applyPatterns(lights, under, [layer({ on: false })]), under);
  for (const [id] of [['fire'], ['sparkle'], ['wave'], ['comet'], ['bounce'], ['breathe'], ['strobe']])
    for (let k = 0; k < 40; k++) {
      const v = patternAt(layer({ pattern: id }), (k % 7) / 7, k, k * 0.13);
      assert.ok(v >= 0 && v <= 1, id + ' gave ' + v);
    }
});

test('a strobe stays within the flash limiter', () => {
  const l = layer({ pattern: 'strobe', beats: 0.25 });
  assert.equal(safeBeats(l, 120, 3), 1);
  assert.equal(safeBeats(l, 120, 0), 0.25);
  assert.equal(safeBeats(layer({ beats: 0.25 }), 120, 3), 0.25);
});

test('test modes', () => {
  assert.deepEqual(testColours('order', 2, 800), [[0, 255, 0], [0, 255, 0]]);
  assert.deepEqual(testColours('chase', 4, 1100).map((c) => c[0]), [0, 255, 0, 0]);
});

test('reads an Open Fixture Library file', () => {
  const [m] = parseOfl({
    name: 'Spot 60',
    availableChannels: {
      Pan: { fineChannelAliases: ['Pan fine', 'Pan finer'], capability: { type: 'Pan' } },
      Dimmer: { capability: { type: 'Intensity' } },
      Shutter: { capabilities: [{ type: 'ShutterStrobe', shutterEffect: 'Closed', dmxRange: [0, 9] }, { type: 'ShutterStrobe', shutterEffect: 'Open', dmxRange: [10, 19] }] },
      Red: { capability: { type: 'ColorIntensity', color: 'Red' } },
      Gobo: { capabilities: [{ type: 'WheelSlot' }] },
    },
    modes: [{ name: '8ch', channels: ['Pan', 'Pan fine', 'Pan finer', 'Dimmer', 'Shutter', 'Red', 'Gobo', null] }],
  });
  assert.equal(m.mode, '8ch');
  assert.deepEqual(m.channels.map((c) => c.role + (c.value ?? '')), ['pan', 'panFine', 'fixed0', 'dimmer', 'fixed10', 'red', 'fixed0', 'fixed0']);
  assert.throws(() => parseOfl({}), /Open Fixture Library/);
});

test('the patch goes out as a table and comes back the same', () => {
  const rig = sanitizeFixtures([
    { type: 'rgb', name: 'Front, left', group: 'Front', universe: 2, address: 7, x: 0.25, gamma: 2.2 },
    { type: 'strip', count: 300, layout: 'snake', cols: 30, white: true, maxAmps: 5, order: 'grb' },
    { type: 'mover16', move: 'sweep', panMin: 0.1 },
    { type: 'custom', channels: [{ role: 'dimmer' }, { role: 'fixed', value: 40 }] },
  ]);
  assert.deepEqual(patchFromCsv(patchCsv(rig)), { fixtures: rig, notes: [] });
  const { fixtures, notes } = patchFromCsv('Type;Universe;Address;X\nrgb;1;4;0,5\nlaser;1;1;0\n');
  assert.equal(fixtures.length, 1);
  assert.equal(fixtures[0].x, 0.5);
  assert.match(notes[0], /Row 3 .*laser/);
  assert.throws(() => patchFromCsv('a,b\n1,2'), /columns/);
  assert.deepEqual(placeRig([{ position: [-2, 0, 5] }, { position: [2, 0, 5] }]).map((f) => [Math.round(f.x * 100), f.y]), [[5, 0.5], [95, 0.5]]);
});

test('USB frames', async () => {
  assert.deepEqual([...adalightFrame(new Uint8Array([1, 2, 3, 4, 5, 6]))], [65, 100, 97, 0, 1, 0x54, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...tpm2Frame(new Uint8Array([9, 8, 7]))], [0xc9, 0xda, 0, 3, 9, 8, 7, 0x36]);
  assert.deepEqual([...enttecFrame(new Uint8Array([5, 6]))], [0x7e, 6, 3, 0, 0, 5, 6, 0xe7]);
  const long = strip({ count: 200 });
  const u = buildUniverses([long], [Array.from({ length: 200 }, (_, i) => [i, 0, 0])]);
  const run = pixelRun(u, [long]);
  assert.equal(run.length, 600);
  assert.deepEqual([run[170 * 3], run[199 * 3]], [170, 199]);
  // A frame that cannot be written closes the port and says so.
  const said = [];
  const port = { open: async () => {}, close: async () => {}, writable: { getWriter: () => ({ write: async () => { throw new Error('gone'); }, releaseLock() {} }) } };
  const usb = createSerialLights({ serial: { getPorts: async () => [port] }, onState: (t) => said.push(t) });
  usb.configure({ kind: 'pro', baud: 57600 });
  assert.equal(await usb.resume(), true);
  assert.equal(await usb.send(u, [long]), false);
  assert.equal(usb.connected, false);
  assert.match(said.at(-1), /stopped answering: gone/);
});

test('Arduino pins follow the channels with their numbers', () => {
  const levels = new Uint8Array(512);
  levels[2] = 200;
  levels[3] = 200;
  const all = firmataFrame(levels, null, true);
  assert.equal(all.length, 12 * 6);
  assert.deepEqual([...all.slice(6, 18)], [0xf4, 3, 3, 0xe3, 72, 1, 0xf4, 4, 1, 0xf5, 4, 1]);
  const next = levels.slice();
  next[3] = 90;
  assert.deepEqual([...firmataFrame(next, levels)], [0xf5, 4, 0]);
  assert.equal(firmataFrame(next, next).length, 0);
});

test('across the lights, a ring is lit by where its pixels are', () => {
  const ring = strip({ layout: 'ring', x: 0.5, y: 0.5, x2: 0.75, y2: 0.5 });
  const dark = [[[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]];
  // A meter from the left at 0.4 reaches only the leftmost pixel, the third.
  const out = applyPatterns([ring], dark, [layer({ pattern: 'meter', spread: 'x' })], { level: 0.4 });
  assert.deepEqual(out[0].map((c) => c[0]), [0, 0, 255, 0]);
});
