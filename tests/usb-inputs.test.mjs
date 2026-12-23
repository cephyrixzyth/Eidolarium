import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirmata, createLineReader, createUsbInputs, hidFields, readHid } from '../usb-inputs.js';
import { createDeskReader, sanitizeMap } from '../desk-control.js';

test('Firmata analog pins and buttons', () => {
  const got = [];
  const f = createFirmata((n, v) => got.push([n, v]));
  // The version, the sketch's name as sysex, A1 at 1023, split over two reads.
  assert.equal(f.feed([0xf9, 2, 5, 0xf0, 0x79, 2, 5, 65, 0, 0xf7, 0xe1]), true);
  assert.equal(f.feed([0x7f, 0x07]), false);
  assert.deepEqual(got.splice(0), [['A1', 1]]);
  f.feed([0xe1, 0x7e, 0x07]);
  assert.deepEqual(got, [], 'one step of noise is no change');
  // Port 0, D2 low and D3 to D7 high.
  f.feed([0x90, 0x78, 1]);
  assert.deepEqual(got.splice(0), [['D2', 1], ['D3', 0], ['D4', 0], ['D5', 0], ['D6', 0], ['D7', 0]]);
  const hello = f.hello();
  assert.deepEqual([...hello.slice(0, 3)], [0xf4, 2, 0x0b]);
  assert.deepEqual([...hello.slice(-4)], [0xd0, 1, 0xd1, 1]);
});

test('lines from an own sketch', () => {
  const got = [];
  const r = createLineReader((n, v) => got.push([n, v]));
  r.feed(new TextEncoder().encode('knob 0.5\r\nleft pedal: 1\nbad line\nx=2\nhal'));
  r.feed(new TextEncoder().encode('f .25\n'));
  assert.deepEqual(got, [['knob', 0.5], ['left pedal', 1], ['x', 1], ['half', 0.25]]);
});

const STICK = [{
  usagePage: 1, usage: 4, children: [],
  inputReports: [{
    reportId: 1,
    items: [
      { usages: [0x10030, 0x10031], reportSize: 10, reportCount: 2, logicalMinimum: 0, logicalMaximum: 1023 },
      { usages: [0x10039], reportSize: 4, reportCount: 1, logicalMinimum: 1, logicalMaximum: 8 },
      { usages: [0x10036], reportSize: 8, reportCount: 1, logicalMinimum: -128, logicalMaximum: 127 },
      { isRange: true, usageMinimum: 0x90001, usageMaximum: 0x90003, reportSize: 1, reportCount: 3, logicalMinimum: 0, logicalMaximum: 1 },
      { isConstant: true, reportSize: 5, reportCount: 1 },
      { isArray: true, isRange: true, usageMinimum: 0xc0000, usageMaximum: 0xc00ff, reportSize: 8, reportCount: 1, logicalMinimum: 0, logicalMaximum: 255 },
    ],
  }],
}];
const report = () => {
  // X 1023, Y 0, hat 0 (at rest), slider -128, button 2, key 5.
  const bits = (1023n) | (0n << 10n) | (0n << 20n) | (0x80n << 24n) | (2n << 32n) | (5n << 40n);
  return new DataView(Uint8Array.from({ length: 6 }, (_, i) => Number((bits >> BigInt(8 * i)) & 255n)).buffer);
};

test('a HID report is read as its descriptor says', () => {
  const { values, held } = readHid(hidFields(STICK).get(1), report());
  assert.deepEqual(values, [['X', 1], ['Y', 0], ['Hat', 0], ['Slider', 0], ['Button 1', 0], ['Button 2', 1], ['Button 3', 0]]);
  assert.deepEqual([...held], ['Key 5']);
  assert.deepEqual(readHid(hidFields(STICK).get(1), new DataView(new ArrayBuffer(0))).values, []);
});

test('a controller comes and goes', async () => {
  const hid = new EventTarget(),
    device = Object.assign(new EventTarget(), { productName: 'Pedals', collections: STICK, opened: false, open: async () => {}, close: async () => {} });
  hid.getDevices = async () => [device];
  const changes = [];
  const usb = createUsbInputs({ hid, serial: undefined, storage: { getItem: () => null }, onChange: (n) => changes.push(n) });
  await usb.resume();
  device.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 1, data: report() }));
  assert.deepEqual([usb.controllers, usb.values.get('Pedals: X'), usb.values.get('Pedals: Key 5')], [['Pedals'], 1, 1]);
  hid.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
  assert.equal(usb.values.size, 0);
  assert.equal(changes.at(-1), '');
});

test('a USB control moves what a desk channel can move', () => {
  const rows = sanitizeMap([{ from: 'usb', input: 'A0', to: 'look.dimmer', high: 50 }, { from: 'usb', input: 'D2', to: 'go' }]);
  const reader = createDeskReader(),
    inputs = new Map([['A0', 1], ['D2', 0]]);
  assert.deepEqual(reader.read(rows, { inputs }), [{ type: 'set', target: 'look.dimmer', value: 0.5, normalized: true }]);
  inputs.set('D2', 1);
  assert.deepEqual(reader.read(rows, { inputs }).map((c) => c.id), ['nextCue']);
});
