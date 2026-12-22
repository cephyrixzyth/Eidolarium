import test from 'node:test';
import assert from 'node:assert/strict';
import { countText, defaultOverlay, direction, fillIn, timeLeft, turn, validateOverlays, wording } from '../overlays.js';
import { checkBytes, qrCode } from '../qr.js';
import { parseSendText, sendText } from '../show-control.js';

const at = (h, m, s = 0) => new Date(2026, 11, 31, h, m, s).getTime();

test('a default overlay of every kind is kept as it is', () => {
  for (const kind of ['text', 'clock', 'countdown', 'image', 'qr', 'lower', 'score']) {
    const [o] = validateOverlays([defaultOverlay(kind)]);
    assert.equal(o.kind, kind);
    assert.deepEqual(validateOverlays([o]), [o]);
  }
  assert.deepEqual(validateOverlays([{ id: 'x', kind: 'text' }, null, { ...defaultOverlay(), kind: 'virus' }]), []);
  const [image] = validateOverlays([{ ...defaultOverlay('image'), images: ['data:image/png;base64,AAAA', 'https://example.com/a.png', 'data:image/svg+xml;base64,AAAA'] }]);
  assert.equal(image.images.length, 1, 'only pictures that travel in the show');
});

test('texts are filled in and take turns', () => {
  assert.equal(fillIn('{title} by {artist} {nope}', { title: 'A' }), 'A by  {nope}');
  const o = { kind: 'text', text: 'one\n\ntwo\nthree', every: 5 };
  assert.deepEqual([0, 5, 10, 15].map((s) => wording(o, { now: s * 1000, since: 0, data: {} })), ['one', 'two', 'three', 'one']);
  const mixed = Array.from({ length: 40 }, (_, k) => turn(4, 1, k * 1000, true));
  mixed.forEach((v, k) => k && assert.notEqual(v, mixed[k - 1]));
  for (let k = 0; k < 40; k += 4) assert.equal(new Set(mixed.slice(k, k + 4)).size, 4);
});

test('countdowns', () => {
  assert.equal(timeLeft('21:00', at(20, 30)), 1800_000);
  assert.equal(timeLeft('21:00', at(21, 30)), 0, 'stays at zero after the start');
  assert.equal(timeLeft('21:00', at(22, 30)), 22.5 * 3600_000, 'then counts to tomorrow');
  assert.equal(timeLeft('2027-01-01T00:00', at(23, 59, 50)), 10_000);
  assert.deepEqual([0, 9500, 65_000, 3_723_000, 90_061_000].map(countText), ['0:00', '0:10', '1:05', '1:02:03', '1 d 01:01:01']);
  assert.equal(wording({ kind: 'countdown', until: '21:00', done: 'Now!' }, { now: at(21, 0), data: {} }), 'Now!');
  assert.equal(direction('12 שלום'), 'rtl');
  assert.equal(direction('Hello שלום'), 'ltr');
});

test('QR codes', () => {
  // The standard's own example: "01234567" at 1-M has these check bytes.
  assert.deepEqual(checkBytes([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11], 10), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  // Compared module by module with the `qrcode` npm package when this was written.
  const rows = qrCode('https://eidolarium.app').map((r) => parseInt(r.map((v) => (v ? 1 : 0)).join(''), 2).toString(36));
  assert.equal(rows.length, 25);
  assert.equal(rows.join(' '), 'jtmdb a61j5 ekbx9 el1zx el4rh a6se9 jvfy7 1urk ev2ik fe8f6 48bvv cxo81 gex93 a2vca crp4r axenl cd3p0 1sm0 jtu8n a75eg ek4xj ekfrz ekd1p a5d4p jvsfz');
  assert.equal(qrCode('x'.repeat(213)).length, 57);
  assert.throws(() => qrCode('x'.repeat(214)), /too long/);
});

test('cues switch overlays', () => {
  const send = parseSendText('overlay Sponsor logo on');
  assert.deepEqual(send, { kind: 'overlay', name: 'Sponsor logo', on: true });
  assert.equal(sendText(send), 'overlay Sponsor logo on');
  assert.equal(parseSendText('overlay on off').name, 'on');
  assert.throws(() => parseSendText('overlay logo'), /Start with/);
});
