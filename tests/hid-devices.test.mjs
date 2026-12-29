import assert from 'node:assert/strict';
import test from 'node:test';
import { knownDevice, readJoyCon, wakeJoyCon } from '../hid-devices.js';
import { createUsbInputs } from '../usb-inputs.js';
import { faceMeasures } from '../camera-watch.js';

const LEFT = 0x2006, RIGHT = 0x2007;
// A full report: buttons, sticks (12 bits each way) and one motion sample.
function report({ buttons = [0, 0, 0], left = [2000, 2000], right = [2000, 2000], motion = [0, 0, 4096, 0, 0, 0] }) {
  const d = new DataView(new ArrayBuffer(48));
  buttons.forEach((v, i) => d.setUint8(2 + i, v));
  [[5, left], [8, right]].forEach(([at, [x, y]]) => [x & 255, (x >> 8) | ((y & 15) << 4), y >> 4].forEach((v, i) => d.setUint8(at + i, v)));
  motion.forEach((v, i) => d.setInt16(12 + i * 2, v, true));
  return d;
}

test('a left Joy-Con: its own buttons, the stick and how it is held', () => {
  const read = (r, sticks) => Object.fromEntries(readJoyCon(LEFT, report(r), sticks));
  const still = read({ buttons: [0xff, 0x01, 0x02] });
  assert.equal(still.Up, 1);
  assert.equal(still.Down, 0);
  assert.equal(still.Minus, 1);
  assert.equal(still.A, undefined, 'the other half has that button');
  assert.equal(still['Right stick across'], undefined);
  assert.deepEqual([still['Left stick across'], still['Left stick up and down'], still['Tilt along'], still['Tilt across'], still.Shake], [0.5, 0.5, 0.5, 0.5, 0]);
  assert.equal(read({ motion: [4096, 0, 0, 0, 0, 0] })['Tilt along'], 1);
  assert.equal(read({ motion: [0, -4096, 0, 16384, 0, 0] })['Tilt across'], 0);
  assert.equal(read({ motion: [0, 0, 4096, 16384, 0, 0] }).Shake, 1);
  // The ends of a stick are learned.
  const sticks = {};
  read({ left: [3400, 2000] }, sticks);
  assert.equal(read({ left: [3000, 2000] }, sticks)['Left stick across'], 0.835);
});

test('a right Joy-Con has its sensor the other way up', () => {
  const r = Object.fromEntries(readJoyCon(RIGHT, report({ buttons: [0x08, 0x02, 0], motion: [0, 0, -4096, 0, 0, 0] })));
  assert.equal(r.A, 1);
  assert.equal(r.Plus, 1);
  assert.equal(r.Up, undefined);
  assert.deepEqual([r['Tilt along'], r['Tilt across']], [0.5, 0.5]);
  assert.deepEqual(readJoyCon(RIGHT, new DataView(new ArrayBuffer(4))), []);
});

test('a Joy-Con is asked for motion, and shows up under its name', async () => {
  const sent = [];
  await wakeJoyCon({ sendReport: async (id, b) => void sent.push([id, ...b]) }, async () => {});
  assert.deepEqual(sent.map((s) => [s[0], s[1], ...s.slice(10)]), [[1, 0, 0x40, 1], [1, 1, 3, 0x30], [1, 2, 0x30, 1]]);

  const device = Object.assign(new EventTarget(), { vendorId: 0x057e, productId: LEFT, productName: 'Joy-Con (L)', collections: [], opened: true, sendReport: async () => {} }),
    hid = Object.assign(new EventTarget(), { requestDevice: async () => [device], getDevices: async () => [] }),
    usb = createUsbInputs({ hid, serial: null, storage: { getItem: () => null, setItem() {} } });
  await usb.chooseHid();
  device.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0x30, data: report({ buttons: [0, 0, 1] }) }));
  assert.deepEqual(usb.controllers, ['Joy-Con left']);
  assert.equal(usb.values.get('Joy-Con left: Down'), 1);
  assert.equal(usb.values.get('Joy-Con left: Tilt along'), 0.5);
});

test('a 3D mouse gets names you can recognise', () => {
  const mouse = knownDevice({ vendorId: 0x256f, productId: 0xc635 });
  assert.equal(mouse.rename('Rz'), 'Twist');
  assert.equal(mouse.rename('Button 1'), 'Button 1');
  assert.ok(knownDevice({ vendorId: 0x046d, productId: 0xc626, collections: [{ usagePage: 1, usage: 8 }] }));
  assert.equal(knownDevice({ vendorId: 0x046d, productId: 0xc52b, collections: [{ usagePage: 1, usage: 2 }] }), null);
});

test('sensors the launcher hears join the list and leave it', () => {
  const changed = [],
    usb = createUsbInputs({ hid: null, serial: null, onChange: (n) => changed.push(n) });
  usb.outside({ 'Eyes: across': 0.25, 'Left hand: fist': 3 });
  assert.deepEqual([...usb.values], [['Eyes: across', 0.25], ['Left hand: fist', 1]]);
  usb.outside({ 'Eyes: across': 0.25 });
  assert.deepEqual([...usb.values], [['Eyes: across', 0.25]]);
  assert.deepEqual(changed, ['Eyes: across', 'Left hand: fist', '']);
});

test('where a face looks', () => {
  const level = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const plain = faceMeasures([{ shapes: {}, matrix: level }]);
  assert.deepEqual([plain.lookX, plain.lookY, plain.headX, plain.headY, plain.headTilt, plain.shut], [0.5, 0.5, 0.5, 0.5, 0.5, 0]);
  const turned = [...level];
  turned[8] = Math.sin(Math.PI / 8);
  const m = faceMeasures([{ shapes: { eyeLookOutLeft: 0.8, eyeLookInRight: 0.8, eyeLookUpLeft: 0.4, eyeLookUpRight: 0.4, jawOpen: 0.6 }, matrix: turned }]);
  assert.ok(Math.abs(m.lookX - 0.9) < 1e-9 && Math.abs(m.lookY - 0.7) < 1e-9 && Math.abs(m.headX - 0.75) < 1e-9);
  assert.equal(m.mouth, 0.6);
  assert.equal(faceMeasures([]), null);
});
