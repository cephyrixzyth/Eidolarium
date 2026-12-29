import test from 'node:test';
import assert from 'node:assert/strict';
import { areaFixtures, lampFixtures, runProjectors, sanitizeProjectors } from '../connections-ui.js';
import { sanitizeFixtures } from '../dmx.js';
import { runDevice, sanitizeDevices } from '../devices-ui.js';
import { parseSendText, projectorOrder, sendText } from '../show-control.js';

const bridge = (answer = { ok: true, message: 'Done.' }) => {
  const sent = [];
  return { available: true, sent, post: async (path, body) => (sent.push([path, JSON.parse(body)]), { json: async () => answer }) };
};

test('projector and device sends read back as typed', () => {
  for (const text of ['projector Main left: close shutter', 'projector all: light 60', 'projector A: input HDMI 1', 'device Switcher: Input 2', 'device Relay: \\x01on:1\\r'])
    assert.equal(sendText(parseSendText(text)), text);
  assert.throws(() => parseSendText('projector Main: explode'), /open shutter/);
  assert.throws(() => parseSendText('projector Main on'), /Start with/);
  assert.deepEqual(projectorOrder('Light 101'), null);
  assert.deepEqual(projectorOrder('OFF'), ['powerOff']);
});

test('saved projectors without a maker stay PJ-Link', () => {
  const [a, b, c] = sanitizeProjectors([{ name: 'A', port: 4352 }, { kind: 'barco' }, { kind: 'toString', port: 99 }]);
  assert.deepEqual([a.kind, a.port], ['pjlink', 4352]);
  assert.deepEqual([b.kind, b.port], ['barco', 9090]);
  assert.deepEqual([c.kind, c.port], ['pjlink', 99]);
});

test('a cue reaches one projector or all of them', async () => {
  const list = sanitizeProjectors([{ name: 'Main', host: '10.0.0.1', kind: 'epson' }, { name: 'Side', host: '10.0.0.2' }, { name: 'New' }]);
  const b = bridge();
  assert.equal(await runProjectors(b, 'main', 'light 40', list), '');
  assert.deepEqual(b.sent, [['/api/projector', { kind: 'epson', host: '10.0.0.1', port: 3629, password: '', command: 'light', value: 40 }]]);
  assert.equal(await runProjectors(b, 'all', 'standby', list), 'New: it has no address');
  assert.equal(b.sent.length, 3);
  assert.match(await runProjectors(b, 'Other', 'on', list), /no projector called Other/);
});

test('a device takes its named commands, or the text itself', async () => {
  const devices = sanitizeDevices([{ name: 'Swit:cher', host: '10.0.0.9', port: 4001, commands: [{ name: 'Input 2', text: 'IN2\\r' }, null] }, 'x']);
  assert.equal(devices.length, 1);
  assert.equal(devices[0].name, 'Switcher');
  const b = bridge();
  await runDevice(b, 'switcher', 'input 2', devices);
  await runDevice(b, 'switcher', 'RAW', devices);
  assert.deepEqual(b.sent.map(([, x]) => x.text), ['IN2\\r', 'RAW']);
  assert.equal((await runDevice(b, 'none', 'x', devices)).ok, false);
});

test('the lamps of a Hue area stand on the picture as in the room', () => {
  const lights = areaFixtures({ name: 'Stage', channels: [{ id: 0, x: -1, y: 0, z: 1 }, { id: 1, x: 1, y: 0, z: -1 }] });
  assert.deepEqual(lights.map((l) => [l.address, l.x, l.y]), [[1, 0, 0], [4, 1, 1]]);
});

test('lamps found on the network follow each other through the universes', () => {
  const lights = lampFixtures([
    { name: 'Desk', pixels: 1, places: null },
    { name: 'Shelf', pixels: 169, places: null },
    { name: 'Wall', pixels: 3, places: [[0.1, 0.2], [0.5, 0.5], [0.9, 0.8]] },
  ]);
  assert.deepEqual(lights.map((l) => [l.name, l.type, l.universe, l.address]), [['Desk', 'rgb', 0, 1], ['Shelf', 'strip', 0, 4], ['Wall', 'strip', 1, 1]]);
  assert.equal(lights[1].count, 169);
  assert.deepEqual(sanitizeFixtures(lights)[2].points, [[0.1, 0.2], [0.5, 0.5], [0.9, 0.8]]);
});

test('a kind of device brings its usual port and keeps to the known ones', () => {
  const [a, b] = sanitizeDevices([{ name: 'A', transport: 'atem' }, { name: 'B', transport: 'fax', port: 70000 }]);
  assert.deepEqual([a.transport, a.port, b.transport, b.port], ['atem', 9910, 'tcp', 23]);
});
