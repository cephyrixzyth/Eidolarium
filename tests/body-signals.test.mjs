import assert from 'node:assert/strict';
import test from 'node:test';
import { createBodySignals, createBrain, createCytonReader, createGanglionReader, createHeart, createNeuroReader, createPulse, isFinger, readHeartRate, unpack12 } from '../body-signals.js';
import { createLiveData, defaultSource, validateSources } from '../live-data.js';

const view = (...b) => new DataView(Uint8Array.from(b).buffer);
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, a + ' is not near ' + b);

test('Bluetooth heart rate messages are read in all their forms', () => {
  assert.deepEqual(readHeartRate(view(0, 72)), { rate: 72, gaps: [], touching: true });
  assert.deepEqual(readHeartRate(view(4, 0)), { rate: 0, gaps: [], touching: false });
  // Sixteen bits, energy spent and two gaps of 1 and 0.5 seconds.
  assert.deepEqual(readHeartRate(view(0x1f, 90, 0, 9, 9, 0, 4, 0, 2)), { rate: 90, gaps: [1000, 500], touching: true });
  assert.equal(readHeartRate(view(1, 90)), null);
});

test('packets of the headsets are read, across cuts and past rubbish', () => {
  assert.deepEqual(unpack12([0x80, 0x07, 0xff]), [0x800, 0x7ff]);
  const cyton = [];
  const read = createCytonReader((s) => cyton.push(s));
  const packet = [0xa0, 1, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, ...new Array(24).fill(0), 0xc0];
  read([1, 2, 0xa0, ...packet.slice(0, 10)]);
  read([...packet.slice(10), ...packet]);
  assert.equal(cyton.length, 2);
  near(cyton[0][0], 187500, 1);
  near(cyton[0][1], -0.0224, 0.001);

  const rows = [];
  const neuro = createNeuroReader((code, b) => rows.push([code, ...b]));
  const body = [0x02, 0, 0x55, 0x04, 9, 0x04, 61, 0x80, 2, 0xff, 0xfe];
  const good = [0xaa, 0xaa, body.length, ...body, ~body.reduce((a, b) => a + b) & 255];
  neuro([0xaa, ...good.slice(0, 5)]);
  neuro([...good.slice(5), ...good.slice(0, -1), 0]);
  assert.deepEqual(rows, [[2, 0], [4, 61], [0x80, 0xff, 0xfe]]);
});

test('Ganglion differences add up, and a lost packet waits for a whole sample', () => {
  const pack = (id, wide, values) => {
    const bits = values.map((v) => ((v + (1 << wide)) % (1 << wide)).toString(2).padStart(wide, '0')).join('');
    return Uint8Array.from([id, ...bits.padEnd(152, '0').match(/.{8}/g).map((b) => parseInt(b, 2))]);
  };
  const whole = Uint8Array.from([0, 0, 0, 100, 0, 0, 200, 0xff, 0xff, 0x9c, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const got = [];
  const read = createGanglionReader((s) => got.push(s.map((v) => Math.round((v * 8388607 * 1.5 * 51) / 1.2e6))));
  read(pack(1, 18, [2, 2, 2, 2, 2, 2, 2, 2]));
  assert.equal(got.length, 0);
  read(whole);
  read(pack(101, 19, [10, -11, 0, 2, 10, 20, 0, -3]));
  assert.deepEqual(got, [[100, 200, -100, 0], [90, 211, -100, -2], [80, 191, -100, 1]]);
  read(pack(3, 18, [2, 2, 2, 2, 2, 2, 2, 2]));
  assert.equal(got.length, 3);
});

test('a strap keeps the beat, and goes quiet when it stops', () => {
  const h = createHeart();
  for (let at = 0; at <= 10000; at += 20) {
    if (at % 1000 === 0) h.say(120, [500 + (at % 2000 ? 20 : 0), 500], at);
    h.tick(at);
  }
  const r = h.read(10000);
  assert.equal(r.rate, 120);
  assert.ok(r.beat.count >= 19 && r.beat.count <= 21);
  near(r.variability, 14, 3);
  h.tick(17000);
  assert.deepEqual(h.read(17000), {});
});

test('a pulse is found in light, with drift and noise', () => {
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.3;
  for (const [bpm, fps] of [[55, 30], [75, 30], [130, 30], [75, 64]]) {
    const h = createHeart(),
      p = createPulse((at) => h.seen(at));
    for (let i = 0; i < fps * 20; i++) {
      const t = i / fps,
        phase = (t * bpm) / 60 % 1;
      // Quick fall as the blood arrives, then the second small wave.
      p.push(180 + 4 * Math.sin(t / 3) - 2 * Math.exp(-(((phase - 0.2) / 0.09) ** 2)) - 0.7 * Math.exp(-(((phase - 0.55) / 0.12) ** 2)) + noise(), t * 1000);
    }
    near(h.read(20000).rate, bpm, 4);
  }
  assert.ok(isFinger({ red: 180, green: 40, blue: 30, spread: 20 }));
  assert.ok(!isFinger({ red: 120, green: 110, blue: 100, spread: 40 }));
});

test('brain waves, focus, calm and blinks come out of the samples', () => {
  for (const [hz, wave, k] of [[256, 10, 'alpha'], [250, 20, 'beta'], [200, 6, 'theta'], [512, 38, 'gamma']]) {
    const b = createBrain(hz, 2);
    for (let i = 0; i < hz * 6; i++) b.push([20 * Math.sin((i / hz) * 2 * Math.PI * wave), 0], (i / hz) * 1000);
    const r = b.read(6000);
    assert.ok(r[k] > 90, k + ' ' + r[k]);
    assert.equal(r.blink.count, 0);
    assert.ok(b.contact);
  }
  const b = createBrain(256, 4, [1, 2]);
  for (let i = 0; i < 256 * 10; i++) {
    const t = i / 256,
      blink = [4, 6, 8].reduce((a, x) => a + 250 * Math.exp(-(((t - x) / 0.08) ** 2)), 0);
    b.push([0, blink + 10 * Math.sin(t * 63), blink + 10 * Math.sin(t * 63), 0], t * 1000);
  }
  assert.equal(b.read(10000).blink.count, 3);
  const flat = createBrain(256, 1);
  for (let i = 0; i < 1024; i++) flat.push([0], i * 4);
  assert.equal(flat.contact, false);
});

test('a source reads its person, hears every beat and can set the tempo', () => {
  let at = 1000,
    count = 0;
  const news = [],
    tempos = [];
  const body = { tick() {}, problem: () => '', read: (s) => (s.who === 2 ? undefined : s.field === 'rate' ? 90.4 : { count, level: 0.5 }) };
  const sources = validateSources([{ ...defaultSource('body'), tempo: true }, { name: 'thump', kind: 'body', field: 'beat', who: 1, tempo: true }, { name: 'other', kind: 'body', field: 'rate', who: 2 }, { name: 'x', kind: 'body', field: 'soul', who: 9 }]);
  assert.deepEqual(sources[0], { name: 'heart', kind: 'body', min: 50, max: 150, field: 'rate', who: 1, tempo: true });
  assert.equal(sources[1].tempo, undefined);
  assert.deepEqual([sources[3].field, sources[3].who], ['rate', 4]);
  const live = createLiveData({ getSources: () => sources, now: () => at, body, watch: { tick() {} }, listener: { tick() {} }, onValue: (n, v) => news.push([n, v]), setTempo: (b) => tempos.push(b) });
  for (count of [0, 1, 1, 2]) live.tick((at += 100));
  assert.deepEqual(news.filter(([n]) => n === 'thump').map(([, v]) => v), [0, 1, 2]);
  assert.equal(live.get('thump').unit, 0.5);
  assert.equal(live.get('other').number, null);
  assert.deepEqual(tempos, [90]);
});

test('a serial headset is started, read and stopped', async () => {
  const sent = [];
  let say,
    closed = false;
  const port = {
    async open(o) {
      sent.push(o.baudRate);
      port.readable = new ReadableStream({ start: (c) => (say = (b) => c.enqueue(Uint8Array.from(b))) });
      port.writable = new WritableStream({ write: (b) => void sent.push(...b) });
    },
    async close() {
      closed = true;
    },
  };
  let at = 0;
  const body = createBodySignals({ now: () => at, bluetooth: () => null, serial: () => ({ requestPort: async () => port }) });
  assert.equal(body.supported('strap'), false);
  await body.connect('cyton', 2);
  for (let i = 0; i < 1024; i++) {
    at = i * 4;
    const v = Math.round((20 * Math.sin((i / 250) * 2 * Math.PI * 10)) / (4.5e6 / 24 / 8388607)) & 0xffffff;
    say([0xa0, i & 255, v >> 16, (v >> 8) & 255, v & 255, ...new Array(27).fill(0), 0xc0]);
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(body.read({ field: 'alpha', who: 2 }) > 90);
  assert.equal(body.read({ field: 'alpha', who: 1 }), undefined);
  assert.equal(body.read({ field: 'rate', who: 2 }), undefined);
  await body.disconnect('2:cyton');
  assert.deepEqual(sent, [115200, 0x62, 0x73]);
  assert.ok(closed);
  assert.deepEqual(body.devices, []);
});
