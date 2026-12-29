import test from 'node:test';
import assert from 'node:assert/strict';
import { createObs, cueForScene, obsAuth, obsOrder } from '../obs.js';
import { parseSendText, sendText } from '../show-control.js';

test('orders become OBS requests', () => {
  assert.deepEqual(obsOrder('scene  Main camera'), { request: 'SetCurrentProgramScene', data: { sceneName: 'Main camera' } });
  assert.equal(obsOrder('Record START').request, 'StartRecord');
  assert.deepEqual(obsOrder('hide Logo').data, { find: 'Logo', sceneItemEnabled: false });
  assert.deepEqual(obsOrder('unmute Mic').data, { inputName: 'Mic', inputMuted: false });
  assert.equal(obsOrder('volume 50 Music').data.inputVolumeMul, 0.125);
  assert.deepEqual(obsOrder('request SetStudioModeEnabled {"studioModeEnabled": true}').data, { studioModeEnabled: true });
  for (const bad of ['', 'scene', 'record', 'volume 900 Mic', 'request X {', 'toString', 'request A {bad}']) assert.equal(obsOrder(bad), null, bad);
  const send = parseSendText('obs scene Main');
  assert.deepEqual(send, { kind: 'obs', command: 'scene Main' });
  assert.equal(sendText(send), 'obs scene Main');
  assert.throws(() => parseSendText('obs dance'), /OBS takes/);
});
test('a scene names its cue', () => {
  assert.equal(cueForScene('drop', ['Intro', 'Drop']), 1);
  assert.equal(cueForScene('Cue 2', ['Intro', 'Drop']), 1);
  assert.equal(cueForScene('Cue 3', ['Intro', 'Drop']), -1);
});

// A stand-in for OBS.
function fake({ password = '' } = {}) {
  const log = [];
  let live;
  class Socket {
    constructor(url, protocol) {
      log.push([url, protocol]);
      live = this;
      setTimeout(() => this.say({ op: 0, d: { rpcVersion: 1, ...(password ? { authentication: { salt: 's', challenge: 'c' } } : {}) } }));
    }
    say(m) {
      this.onmessage?.({ data: JSON.stringify(m) });
    }
    async send(text) {
      const { op, d } = JSON.parse(text);
      log.push(d.requestType || d);
      if (op === 1) {
        if (password && d.authentication !== (await obsAuth(password, { salt: 's', challenge: 'c' }))) return this.onclose?.({ code: 4009 });
        return this.say({ op: 2, d: { negotiatedRpcVersion: 1 } });
      }
      const data = { GetSceneList: { currentProgramSceneName: 'A', scenes: [{ sceneName: 'B' }, { sceneName: 'A' }] }, GetSceneItemId: { sceneItemId: 7 } }[d.requestType] || {};
      const ok = d.requestData.sceneName !== 'Nope';
      this.say({ op: 7, d: { requestId: d.requestId, requestStatus: { result: ok, code: ok ? 100 : 600, comment: 'No source was found' }, responseData: data } });
      if (d.requestType === 'SetCurrentProgramScene' && ok) this.change(d.requestData.sceneName);
      if (d.requestType === 'SetSceneItemEnabled') log.push(d.requestData);
    }
    change(sceneName) {
      this.say({ op: 5, d: { eventType: 'CurrentProgramSceneChanged', eventData: { sceneName } } });
    }
    close() {}
  }
  return { Socket, log, live: () => live };
}
const soon = () => new Promise((r) => setTimeout(r, 30));

test('signs in, lists scenes and hears only changes made in OBS', async () => {
  const f = fake({ password: 'pw' });
  const heard = [];
  const obs = createObs({ getOptions: () => ({ host: 'h', port: 4455, password: 'pw' }), Socket: f.Socket, onScene: (n) => heard.push(n) });
  await assert.rejects(obs.order('scene A'), /not connected/);
  obs.connect();
  await soon();
  assert.deepEqual(f.log[0], ['ws://h:4455', 'obswebsocket.json']);
  assert.equal(obs.state.status, 'on');
  assert.deepEqual(obs.state.scenes, ['A', 'B']);
  await obs.order('scene B');
  assert.equal(obs.state.scene, 'B');
  f.live().change('A');
  assert.deepEqual(heard, ['A']);
  await obs.order('hide Logo');
  assert.deepEqual(f.log.at(-1), { sceneName: 'A', sceneItemId: 7, sceneItemEnabled: false });
  await assert.rejects(obs.order('scene Nope'), /No source was found/);
  obs.close();
  assert.equal(obs.state.status, 'off');
});
test('says when the password is wrong and does not try again', async () => {
  const f = fake({ password: 'pw' });
  const obs = createObs({ getOptions: () => ({ host: 'h', port: 1, password: 'no' }), Socket: f.Socket });
  obs.connect();
  await soon();
  assert.match(obs.state.message, /password/);
  assert.equal(obs.state.status, 'off');
});
test('hashes the password as OBS does', async () => {
  const { createHash } = await import('node:crypto');
  const h = (s) => createHash('sha256').update(s).digest('base64');
  assert.equal(await obsAuth('supersecret', { salt: 'salt', challenge: 'chal' }), h(h('supersecretsalt') + 'chal'));
});
