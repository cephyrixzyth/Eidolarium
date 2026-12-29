import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedScene, readLink } from '../link-options.js';
import { computerRows, permissionRows } from '../system-ui.js';
import { setOffline } from '../offline.js';

test('a plain address asks for nothing', () => {
  assert.equal(readLink(''), null);
  assert.equal(readLink('?safe'), null);
  assert.equal(readLink('?show=../../etc'), null);
});
test('a kiosk link opens a show, plays and never saves', () => {
  assert.deepEqual(readLink('?show=boot&cue=1&play=1&exhibit=1'), { show: 'boot', scene: '', cue: 1, play: true, exhibit: true, inWindow: false, change: 0, sound: '', view: true });
  assert.equal(readLink('?show=five-windows').view, true);
  assert.deepEqual(readLink('?scene=Night%20City&play=0'), { show: '', scene: 'Night City', cue: 0, play: false, exhibit: false, inWindow: false, change: 0, sound: '', view: false });
  assert.equal(readLink('?cue=-1'), null);
  const behind = readLink('?exhibit=window&change=1&sound=desktop');
  assert.deepEqual([behind.exhibit, behind.inWindow, behind.change, behind.sound, behind.view], [true, true, 5, 'desktop', true]);
  assert.equal(readLink('?sound=loud&change=x'), null);
});
test('a scene is found by id or name', () => {
  const scenes = [{ id: 'a', name: 'B' }, { id: 'b', name: 'Night City' }, { id: 'c', name: 'M***', realName: 'Mask' }];
  assert.equal(linkedScene(scenes, 'b').id, 'b');
  assert.equal(linkedScene(scenes, 'night city').id, 'b');
  assert.equal(linkedScene(scenes, 'mask').id, 'c');
  assert.equal(linkedScene(scenes, 'x'), null);
});
test('figures and permissions read as plain words', async () => {
  const rows = computerRows({ cpu: 42.4, memory: { used: 1, total: 4 }, disk: { free: 1, total: 4 }, graphics: [{ name: 'RTX', load: 90, used: null, total: null, celsius: 70 }] });
  assert.deepEqual(rows.map((r) => [r[0], r[1]]), [['Processor', 0.424], ['Memory', 0.25], ['RTX', 0.9], ['Disk', 0.75]]);
  assert.equal(rows[2][2], '90%, 70 °C');
  assert.deepEqual(computerRows({ cpu: null, memory: null }), []);
  const asked = await permissionRows({ query: async ({ name }) => (name === 'camera' ? { state: 'denied' } : Promise.reject(new Error('no'))) });
  assert.equal(asked.find((r) => r[0] === 'Camera')[2], 'Blocked in the browser');
  assert.equal(asked[0][2], 'This browser does not say');
});
test('the offline copy is removed when switched off', async () => {
  const gone = [];
  const nav = { serviceWorker: { register: async () => {}, getRegistration: async () => ({ unregister: () => gone.push('worker') }) } };
  const store = { keys: async () => ['eidolarium-offline-1', 'other'], delete: async (k) => gone.push(k) };
  assert.equal(await setOffline(true, nav, store), '');
  assert.equal(await setOffline(false, nav, store), '');
  assert.deepEqual(gone, ['worker', 'eidolarium-offline-1']);
  assert.match(await setOffline(true, {}), /localhost/);
});

test('Link audio channels are listed, and null means there is no launcher', async () => {
  const { linkChoice, listLinkChannels } = await import('../link-audio.js');
  const reply = (ok, body) => async (url, options) => {
    assert.equal(options.headers['X-Eidolarium-Bridge'], '1');
    return { ok, json: async () => body };
  };
  assert.deepEqual(await listLinkChannels(reply(true, { sources: ['Live: Drums', 5, ''] })), ['Live: Drums']);
  assert.equal(await listLinkChannels(reply(false, {})), null);
  assert.equal(await listLinkChannels(reply(true, {})), null);
  assert.equal(linkChoice('Live: Drums'), 'link:Live: Drums');
});
