import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALLOW_MINUTES, createAssistant, createGate, describeChange } from '../ai-assistant.js';
import { MAX_TRIES, codeFrom, writeShader } from '../ai-shader.js';

const studio = (over = {}) => ({
  run: () => '', names: () => ({ cues: ['Open', 'Drop'], actions: [{ id: 'blackout', label: 'Blackout' }], sceneName: (id) => (id === 'a' ? 'Aurora' : '') }),
  diagnostics: () => ({ notices: [] }), parameters: () => [], preview: () => ({ image: 'x' }), addShader: () => ({ sceneId: 'user-1' }), ...over,
});

test('changes follow the setting; looking is always allowed', async () => {
  let mode = 'off', reply = 'no', asked = 0, ran = 0, clock = 0;
  const gate = createGate({ mode: () => mode, ask: async () => (asked++, reply), now: () => clock });
  const answer = createAssistant({ gate, studio: studio({ run: () => (ran++, '') }) });
  const cue = { kind: 'command', command: { type: 'cue', index: 1 } };
  assert.match((await answer(cue)).error, /not change it/);
  assert.deepEqual(await answer({ kind: 'diagnostics' }), { notices: [] });
  mode = 'ask';
  assert.match((await answer(cue)).error, /said no/);
  reply = 'late';
  assert.match((await answer(cue)).error, /in time/);
  assert.equal(ran, 0);
  reply = 'while';
  assert.deepEqual(await answer(cue), { done: true });
  await answer(cue);
  assert.deepEqual([asked, ran], [3, 2]);
  clock = ALLOW_MINUTES * 60000;
  reply = 'yes';
  await answer(cue);
  await answer(cue);
  assert.equal(asked, 5);
  mode = 'allow';
  await answer(cue);
  assert.equal(asked, 5);
  assert.match((await answer({ kind: 'constructor' })).error, /Unknown/);
});

test('switching control off while the card is open refuses the change', async () => {
  let mode = 'ask';
  const gate = createGate({ mode: () => mode, ask: async () => ((mode = 'off'), 'yes') });
  assert.match(await gate.check('take cue 1'), /said no/);
});

test('changes and failures are logged with a tag', async () => {
  const lines = [];
  const answer = createAssistant({ gate: createGate({ mode: () => 'allow' }), log: (t) => lines.push(t), studio: studio({ run: (c) => (c.index > 1 ? 'There is no cue 3.' : '') }) });
  await answer({ kind: 'command', command: { type: 'cue', index: 1 } });
  assert.deepEqual(await answer({ kind: 'command', command: { type: 'cue', index: 2 } }), { error: 'There is no cue 3.' });
  assert.deepEqual(lines, ['[AI] Take cue 2 (Drop).', '[AI] Failed to take cue 3: There is no cue 3.']);
  assert.equal(describeChange({ kind: 'command', command: { type: 'scene', id: 'a' } }, studio().names()), 'load the scene Aurora');
  assert.equal(describeChange({ kind: 'command', command: { type: 'action', id: 'blackout' } }, studio().names()), 'press "Blackout"');
});

test('a shader is taken out of the reply and compile errors go back to the model', async () => {
  assert.equal(codeFrom('Here:\n```glsl\n/*{}*/\nvoid main(){}\n```\nEnjoy'), '/*{}*/\nvoid main(){}');
  assert.equal(codeFrom('Sure! /*{"a":1}*/ x'), '/*{"a":1}*/ x');
  const seen = [];
  const chat = async (m) => (seen.push(structuredClone(m)), { ok: true, text: '```\n/*{}*/ v' + seen.length + '\n```' });
  const compile = (s) => { if (!s.endsWith('v3')) throw new Error('ERROR: 0:4: bad'); };
  assert.deepEqual(await writeShader({ wish: 'ink', chat, compile }), { source: '/*{}*/ v3', tries: 3 });
  assert.deepEqual(seen.map((m) => m.length), [2, 4, 4]);
  assert.match(seen[2][2].content, /v2/);
  assert.match(seen[2][3].content, /0:4: bad/);
  await assert.rejects(writeShader({ wish: 'ink', chat, compile: () => { throw new Error('no'); } }), new RegExp('in ' + MAX_TRIES + ' tries'));
  await assert.rejects(writeShader({ wish: 'x', chat: async () => ({ ok: false, error: 'offline' }), compile }), /offline/);
});
