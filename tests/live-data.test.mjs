import assert from 'node:assert/strict';
import test from 'node:test';
import { addressOf, asNumber, createLiveData, defaultSource, freeName, pick, sunHeight, toUnit, validateSources, watchList } from '../live-data.js';
import { fillIn } from '../overlays.js';
import { isContinuous, sourceValue } from '../modulation.js';
import { parseSendText, sendText } from '../show-control.js';
import { bridgeConfig } from '../bridge-client.js';

test('sources are cleaned and names stay unique and usable', () => {
  const [a, b] = validateSources([{ name: 'temp', kind: 'weather', field: 'nope', lat: 99, lon: 5 }, { name: 'door', kind: 'mqtt', topic: ' home/door ', min: 1, max: 0 }, { name: 'door', kind: 'clock' }, { name: 'title', kind: 'clock' }, { name: '__proto__', kind: 'clock' }, null, { name: 'x', kind: 'wat' }]);
  assert.equal(a.field, 'temperature_2m');
  assert.equal(a.lat, 90);
  assert.deepEqual(b, { name: 'door', kind: 'mqtt', min: 1, max: 0, path: '', topic: 'home/door' });
  assert.equal(validateSources([{ name: 'w', kind: 'json', url: 'javascript:alert(1)' }])[0].url, '');
  assert.equal(freeName('Front Door 2!', []), 'front_door_2');
  assert.equal(freeName('time'), 'time_2');
  assert.equal(freeName('door', ['door', 'door_2']), 'door_3');
  assert.ok(defaultSource('air').max === 75);
  assert.deepEqual(watchList([b, { kind: 'osc', address: '/a' }, { kind: 'osc', address: '' }]), { topics: ['home/door'], osc: ['/a'] });
});

test('values are found in JSON and read as numbers', () => {
  const j = { main: { temp: 7.5 }, list: [{ name: 'a' }, { name: 'b' }], 'odd key': { x: 1 } };
  assert.equal(pick(j, 'main.temp'), 7.5);
  assert.equal(pick(j, 'list[1].name'), 'b');
  assert.equal(pick(j, 'list[-1].name'), 'b');
  assert.equal(pick(j, "['odd key'].x"), 1);
  assert.equal(pick(j, 'main.constructor'), undefined);
  assert.equal(pick(5, ''), 5);
  assert.deepEqual(['21,5', '21.5 °C', 'ON', 'closed', 'hello', '', true, NaN].map(asNumber), [21.5, 21.5, 1, 0, null, null, 1, null]);
  assert.equal(toUnit(5, { min: 10, max: 0 }), 0.5);
  assert.equal(toUnit(3, { min: 3, max: 3 }), 1);
});

test('the sun stands where almanacs put it', () => {
  // Quito at the March equinox around noon, London at midsummer noon and midnight.
  assert.ok(sunHeight(new Date('2026-03-20T17:21:00Z'), { lat: -0.18, lon: -78.47 }) > 88);
  assert.ok(Math.abs(sunHeight(new Date('2026-06-21T12:02:00Z'), { lat: 51.5, lon: 0 }) - 61.9) < 0.3);
  assert.ok(Math.abs(sunHeight(new Date('2026-06-21T00:02:00Z'), { lat: 51.5, lon: 0 }) + 15.1) < 0.3);
});

test('polling, messages and scripts all end up as values', async () => {
  let at = 1000,
    body = { a: { b: 5 } };
  const asked = [],
    news = [];
  const sources = validateSources([
    { name: 'web', kind: 'json', url: 'http://x.test/a', path: 'a.b', every: 10, max: 10 },
    { name: 'web2', kind: 'json', url: 'http://x.test/a', path: 'a.none', every: 10 },
    { name: 'door', kind: 'mqtt', topic: 'home/+', path: 'state' },
    { name: 'fader', kind: 'osc', address: '/f', smooth: 1 },
    { name: 'mine', kind: 'script' },
  ]);
  const live = createLiveData({ getSources: () => sources, now: () => at, onValue: (...a) => news.push(a), fetchImpl: async (url, o) => (asked.push([url, o.credentials]), { ok: true, text: async () => JSON.stringify(body) }) });
  live.tick();
  await new Promise((r) => setTimeout(r, 5));
  live.receive({ 'mqtt:home/+': ['{"state":"ON"}', 1], 'osc:/f': [1, 1] });
  assert.equal(live.put('mine', 0.25), true);
  assert.equal(live.put('door', 1), false);
  live.tick();
  assert.deepEqual(asked, [['http://x.test/a', 'omit']]);
  assert.deepEqual(live.units(), { web: 0.5, web2: 0, door: 1, fader: 1, mine: 0.25 });
  assert.match(live.get('web2').error, /Nothing found/);
  assert.deepEqual(live.texts(), { web: '5', door: 'ON', fader: '1', mine: '0.25' });
  // The same message again counts again; an unchanged page does not.
  live.receive({ 'mqtt:home/+': ['{"state":"ON"}', 2], 'osc:/f': [0, 2] });
  at += 500;
  live.tick();
  assert.ok(live.units().fader > 0 && live.units().fader < 1);
  assert.deepEqual(news.map(([n]) => n), ['mine', 'web', 'door', 'fader', 'door', 'fader']);
  body = { a: { b: 9 } };
  at += 10000;
  live.tick();
  await new Promise((r) => setTimeout(r, 5));
  live.tick();
  assert.equal(live.get('web').raw, 9);
  assert.equal(asked.length, 2);
});

test('weather asks for a rounded place only', () => {
  const s = validateSources([{ name: 'w', kind: 'weather', lat: 52.123456, lon: 4.98765 }])[0];
  assert.match(addressOf(s), /latitude=52\.12&longitude=4\.99&/);
  assert.equal(addressOf({ ...s, lat: null }), '');
});

test('live data in overlays, links and cue messages', () => {
  assert.equal(fillIn('{temp}° {title} {unknown} {constructor}', { temp: '7' }), '7°  {unknown} {constructor}');
  assert.ok(isContinuous('data:temp') && !isContinuous('data:Bad Name'));
  assert.equal(sourceValue('data:temp', { data: { temp: 0.4 } }), 0.4);
  assert.equal(sourceValue('data:temp', {}), 0);
  const send = parseSendText('mqtt home/lamp ON now');
  assert.deepEqual(send, { kind: 'mqtt', topic: 'home/lamp', value: 'ON now' });
  assert.equal(sendText(send), 'mqtt home/lamp ON now');
  assert.throws(() => parseSendText('mqtt home/+ ON'));
  assert.deepEqual(bridgeConfig({ 'mqtt.host': 'b', 'mqtt.port': 1883 }, [], { topics: ['t'], osc: [] }).data, { host: 'b', port: 1883, tls: 'off', user: '', password: '', topics: ['t'], osc: [] });
});
