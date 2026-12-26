import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addressClashes,
  buildUniverses,
  defaultFixture,
  encodeUniverses,
  sampleFixtures,
  sampleRegion,
  sanitizeFixtures,
  smoothColours,
  stripParts,
} from '../dmx.js';

const frame = (w, h, fn) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set([...fn(x, y), 255], (y * w + x) * 4);
  return px;
};

test('fixtures are cleaned; long strips run on into the next universes', () => {
  const [f] = sanitizeFixtures([{ type: 'strip', count: 5000, address: 600, universe: -3, x: 2 }]);
  assert.equal(f.count, 1020);
  assert.equal(f.address, 510);
  assert.equal(f.universe, 0);
  assert.equal(f.x, 1);
  const [g] = sanitizeFixtures([{ type: 'rgbw', address: 600 }]);
  assert.equal(g.address, 509, 'a fixed fixture stays inside its universe');
  // 300 LEDs from address 4: 169 pixels fit the first universe, then 131 in the next.
  const strip = { type: 'strip', count: 300, address: 4, universe: 2, order: 'rgb' };
  assert.deepEqual(stripParts(strip).map((p) => [p.universe, p.address, p.pixels, p.first]), [[2, 4, 169, 0], [3, 1, 131, 169]]);
  const colours = [Array.from({ length: 300 }, (_, p) => [p % 256, 1, 2])];
  const u = buildUniverses([strip], colours);
  assert.deepEqual([...u.get(2).slice(3, 6)], [0, 1, 2]);
  assert.deepEqual([...u.get(3).slice(0, 3)], [169, 1, 2]);
  assert.deepEqual(addressClashes([strip, { name: 'b', type: 'rgb', universe: 3, address: 300, order: 'rgb' }]).length, 1);
  assert.deepEqual(addressClashes([strip, { name: 'b', type: 'rgb', universe: 3, address: 400, order: 'rgb' }]).length, 0);
  assert.deepEqual(sanitizeFixtures([{ type: 'laser' }, null]), []);
});

test('new fixtures follow the previous one and roll to the next universe', () => {
  const a = { ...defaultFixture(0), address: 510 };
  const b = defaultFixture(1, a);
  assert.equal(b.universe, 1);
  assert.equal(b.address, 1);
  const c = defaultFixture(2, defaultFixture(1));
  assert.equal(c.address, 4);
});

test('lights sample the mean colour of their region', () => {
  const px = frame(10, 10, (x) => (x < 5 ? [255, 0, 0] : [0, 0, 255]));
  assert.deepEqual(sampleRegion(px, 10, 10, 0.2, 0.5, 0.1), [255, 0, 0]);
  const [mid] = sampleRegion(px, 10, 10, 0.5, 0.5, 0.2);
  assert.ok(mid > 0 && mid < 255);
  const [strip] = sampleFixtures([{ type: 'strip', x: 0.05, y: 0.5, x2: 0.95, y2: 0.5, count: 2, size: 0.05 }], px, 10, 10);
  assert.deepEqual(strip, [
    [255, 0, 0],
    [0, 0, 255],
  ]);
});

test('universes carry colour order, white extraction, dimmer and master', () => {
  const fixtures = sanitizeFixtures([
    { type: 'rgb', address: 1, order: 'grb' },
    { type: 'rgbw', address: 4 },
    { type: 'drgb', address: 8 },
    { type: 'dimmer', address: 12, universe: 2 },
  ]);
  const colours = [[[200, 100, 50]], [[200, 100, 50]], [[10, 20, 30]], [[0, 128, 64]]];
  const u = buildUniverses(fixtures, colours, 0.5);
  assert.deepEqual([...u.get(0).slice(0, 11)], [50, 100, 25, 75, 25, 0, 25, 128, 10, 20, 30]);
  assert.equal(u.get(2)[11], 64);
  const ident = buildUniverses(fixtures, colours, 0, 0);
  assert.deepEqual([...ident.get(0).slice(0, 3)], [255, 255, 255]);
});

test('wire format lists each universe with its length', () => {
  const bytes = encodeUniverses(new Map([[7, new Uint8Array(512).fill(9)], [1, new Uint8Array(512)]]));
  assert.equal(bytes.length, 2 * 516);
  const v = new DataView(bytes.buffer);
  assert.equal(v.getUint16(0), 1);
  assert.equal(v.getUint16(516), 7);
  assert.equal(bytes[520], 9);
});

test('smoothing eases colours and overlaps are reported', () => {
  const eased = smoothColours([[[0, 0, 0]]], [[[100, 100, 100]]], 0.5);
  assert.deepEqual(eased, [[[50, 50, 50]]]);
  const clashes = addressClashes(sanitizeFixtures([{ type: 'rgb', address: 1, name: 'A' }, { type: 'rgb', address: 3, name: 'B' }]));
  assert.deepEqual(clashes, [['A', 'B']]);
});

test('moving heads aim at their square, the brightest spot or a figure of eight', async () => {
  const { brightestPoint, moverAims, sanitizeFixtures, buildUniverses, channelCount, smoothAims } = await import('../dmx.js');
  const [head, head16, rgb] = sanitizeFixtures([
    { type: 'mover', x: 0.5, y: 0.25, panMin: 0, panMax: 1, tiltMin: 0.2, tiltMax: 0.6, universe: 0, address: 1 },
    { type: 'mover16', move: 'follow', panMin: 0.25, panMax: 0.75, universe: 0, address: 7 },
    { type: 'rgb', universe: 0, address: 20 },
  ]);
  assert.equal(channelCount(head), 6);
  assert.equal(channelCount(head16), 8);
  assert.equal(head.move, 'aim');
  assert.equal(rgb.move, undefined);
  // A 4 × 2 picture, bright in its right column.
  const pixels = new Uint8ClampedArray(4 * 2 * 4);
  for (const i of [3, 7]) pixels.set([255, 255, 255, 255], i * 4);
  const spot = brightestPoint(pixels, 4, 2);
  assert.deepEqual(spot, [0.875, 0.5]);
  assert.equal(brightestPoint(new Uint8ClampedArray(32), 4, 2), null);
  const aims = moverAims([head, head16, rgb], { brightest: spot });
  const r3 = (a) => a.map((v) => Math.round(v * 1000) / 1000);
  assert.deepEqual(r3(aims[0]), [0.5, 0.3]);
  assert.deepEqual(r3(aims[1]), [0.688, 0.4]);
  assert.equal(aims[2], null);
  const sweep = moverAims([{ ...head, move: 'sweep' }], { beats: 1 })[0];
  assert.deepEqual(sweep.map((v) => Math.round(v * 1000) / 1000), [1, 0.4]);
  assert.deepEqual(smoothAims([[0, 0], null], [[1, 1], null], 0.75), [[0.25, 0.25], null]);
  const u = buildUniverses([head, head16], [[[10, 20, 30]], [[40, 50, 60]]], 0.5, -1, [[0.5, 1], [1 / 3, 0]]).get(0);
  assert.deepEqual([...u.slice(0, 6)], [128, 255, 128, 10, 20, 30]);
  const pan16 = Math.round(65535 / 3);
  assert.deepEqual([...u.slice(6, 14)], [pan16 >> 8, pan16 & 255, 0, 0, 128, 40, 50, 60]);
});

test('heads in the same figure follow each other once spread, group by group', async () => {
  const { fanHeads, moverAims, sanitizeFixtures } = await import('../dmx.js');
  const full = { type: 'mover', move: 'circle', panMin: 0, panMax: 1, tiltMin: 0, tiltMax: 1 };
  const heads = sanitizeFixtures([
    { ...full, x: 0.9, moveBeats: 8 },
    { ...full, x: 0.1, moveBeats: 8 },
    { ...full, x: 0.5, group: 'Back' },
    { ...full, x: 0.5, move: 'aim', moveBeats: 8 },
  ]);
  assert.equal('moveBeats' in heads[3], false, 'only figures have a length');
  const spread = fanHeads(heads, 0);
  assert.deepEqual(spread.map((f) => f.movePhase), [0.5, 0, 0, undefined]);
  const at = (beats) => moverAims(spread, { beats }).map((a) => a.map((v) => Math.round(v * 100) / 100));
  assert.deepEqual(at(0).slice(0, 2), [[0.5, 1], [0.5, 0]], 'opposite each other');
  assert.deepEqual(at(2).slice(0, 2), [[0, 0.5], [1, 0.5]], 'a quarter round after two of eight beats');
  const small = moverAims(sanitizeFixtures([{ ...full, move: 'pan', moveSize: 0.5 }]), { beats: 1 })[0];
  assert.deepEqual(small, [0.75, 0.5]);
});
