import test from 'node:test';
import assert from 'node:assert/strict';
import { captureMap, pixelMapCsv, readPixelMap, toPicture } from '../led-map.js';
import { createGif, lzw, palette } from '../gif.js';
import { pixelPlaces, sanitizeFixtures } from '../dmx.js';
import { projectorState } from '../connections-ui.js';
import { parseSendText, sendText } from '../show-control.js';
import { sanitizeCameras } from '../ptz-ui.js';

// A camera that sees LEDs as soft blobs, with some light in the room and a dimmer reflection of one LED.
function room(places, { width = 320, height = 180, hidden = [], reflect = null } = {}) {
  let lit = null;
  return {
    show: (colours) => (lit = colours),
    grab() {
      const light = new Float32Array(width * height).fill(18);
      const glow = (x, y, v) => {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
          const px = Math.round(x) + dx, py = Math.round(y) + dy;
          if (px >= 0 && py >= 0 && px < width && py < height) light[py * width + px] += v * Math.exp(-(dx * dx + dy * dy) / 4);
        }
      };
      places.forEach(([x, y], i) => {
        if (hidden.includes(i) || !lit?.[i]?.[0]) return;
        glow(x, y, lit[i][0] * 0.8);
        if (reflect?.[0] === i) glow(reflect[1], reflect[2], lit[i][0] * 0.12);
      });
      const data = new Uint8ClampedArray(width * height * 4);
      light.forEach((v, p) => data.fill(v, p * 4, p * 4 + 3));
      return { width, height, data };
    },
  };
}

test('finds every LED with a camera, wherever it hangs', async () => {
  const places = Array.from({ length: 60 }, (_, i) => [160 + 120 * Math.cos(i / 9), 90 + (20 + i) * Math.sin(i / 9)]);
  const r = room(places, { hidden: [7], reflect: [3, 20, 170] });
  const got = await captureMap({ count: 60, ...r, sleep: async () => {} });
  assert.equal(got.found[7], null);
  got.found.forEach((p, i) => p && assert.ok(Math.hypot(p[0] - 0.5 - places[i][0], p[1] - 0.5 - places[i][1]) < 1.5, 'LED ' + i + ' at ' + p));
  assert.equal(got.found.filter(Boolean).length, 59);
  const points = toPicture(got.found, 320, 180, { fit: 'view' });
  assert.ok(Math.abs(points[7][0] - (points[6][0] + points[8][0]) / 2) < 0.001, 'the hidden one goes between its neighbours');
  assert.equal(await captureMap({ count: 4, ...r, sleep: async () => {}, cancelled: () => true }), null);
});

test('fits what was found onto the picture', () => {
  const found = [[100, 50], [200, 50], null, [200, 100]];
  assert.deepEqual(toPicture(found, 400, 300, { fit: 'fill' }), [[0.02, 0.02], [0.98, 0.02], [0.98, 0.5], [0.98, 0.98]]);
  assert.deepEqual(toPicture(found, 400, 300, { fit: 'view', mirror: true })[0], [0.75, 0.1667]);
  const shape = toPicture(found, 400, 300, { fit: 'shape', aspect: 1 });
  assert.deepEqual([shape[0], shape[3]], [[0.02, 0.26], [0.98, 0.74]]);
  assert.equal(toPicture([[1, 1], null], 4, 4), null);
});

test('pixel maps go out and come back', () => {
  const points = [[0, 0], [0.5, 0.25], [1, 1]];
  const [f] = sanitizeFixtures([{ type: 'strip', count: 3, address: 507, layout: 'points', points }]);
  assert.equal(pixelPlaces(f), f.points);
  const csv = pixelMapCsv(f, points, 3);
  assert.deepEqual(csv.trim().split('\r\n').slice(1), ['1,0,507,0,0', '2,0,510,0.5,0.25', '3,1,1,1,1']);
  assert.deepEqual(readPixelMap(csv), points);
  assert.equal(readPixelMap('0;0\n100;0\n100;100').length, 3);
  assert.throws(() => readPixelMap('name\nx'), /columns x and y/);
  assert.equal(sanitizeFixtures([{ ...f, count: 4 }])[0].layout, undefined, 'a strip of another length needs a new map');
});

// A plain GIF reader, to check the writer against.
function unlzw(bytes) {
  let bits = 0, held = 0, at = 0, size = 9;
  const get = () => {
    while (bits < size) { held |= bytes[at++] << bits; bits += 8; }
    const v = held & ((1 << size) - 1);
    held >>>= size;
    bits -= size;
    return v;
  };
  let table = [], last = null;
  const out = [];
  for (;;) {
    const code = get();
    if (code === 256) {
      table = Array.from({ length: 258 }, (_, i) => [i]);
      size = 9;
      last = null;
      continue;
    }
    if (code === 257) return out;
    const run = table[code] || [...last, last[0]];
    out.push(...run);
    if (last && table.length < 4096) table.push([...last, run[0]]);
    if (table.length === 1 << size && size < 12) size++;
    last = run;
  }
}

test('writes GIF files that read back the same', async () => {
  const noise = Uint8Array.from({ length: 30000 }, (_, i) => (i * i * 7919 + (i >> 3)) & 255);
  assert.deepEqual(unlzw(lzw(noise)), [...noise]);
  assert.deepEqual(unlzw(lzw(new Uint8Array(5000))), Array(5000).fill(0));
  const rgba = Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 37) & 255));
  const { table, index } = palette(rgba);
  let worst = 0;
  index.forEach((c, i) => { for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(table[c * 3 + k] - rgba[i * 4 + k])); });
  assert.ok(worst < 64, 'colours stay close: ' + worst);
  const gif = createGif(2, 1);
  gif.frame(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]), 6);
  const bytes = new Uint8Array(await gif.blob().arrayBuffer());
  assert.equal(String.fromCharCode(...bytes.slice(0, 6)), 'GIF89a');
  assert.equal(bytes.at(-1), 0x3b);
});

test('projector badges and camera cues', () => {
  assert.deepEqual(projectorState({ ok: true, message: 'On' }, { ok: true, message: 'fan error' }, { ok: true, message: 'Lamp hours: 90' }), { on: true, tone: 'warn', text: 'On · fan error · Lamp hours: 90' });
  assert.deepEqual(projectorState({ ok: true, message: 'Standby' }, { ok: true, message: 'No errors' }, { ok: false, message: 'Unknown command' }), { on: false, tone: 'ok', text: 'Standby' });
  const send = parseSendText('camera Stage  left 3');
  assert.deepEqual(send, { kind: 'camera', name: 'Stage left', preset: 3 });
  assert.equal(sendText(send), 'camera Stage left 3');
  assert.throws(() => parseSendText('camera Left 300'), /1 to 128/);
  assert.deepEqual(sanitizeCameras([{ host: ' 10.0.0.4 ', transport: 'x', port: 5 }]), [{ name: 'Camera 1', host: '10.0.0.4', transport: 'udp', port: 5 }]);
});
