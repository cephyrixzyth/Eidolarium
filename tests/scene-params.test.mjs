import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSceneParams, coerceParam, createLiveParams, describeScene } from '../scene-params.js';
import { createMilkLive, milkInputs } from '../milk-inputs.js';
import { prepareArtwork, valuesFor } from '../artwork.js';
import { shaderLab } from '../shader-lab.js';

const source = `/*{"ISFVSN":"2","INPUTS":[
{"NAME":"on","TYPE":"bool","DEFAULT":true},
{"NAME":"speed","TYPE":"float","MIN":0,"MAX":4,"DEFAULT":1},
{"NAME":"mode","TYPE":"long","VALUES":[0,2],"LABELS":["A","B"],"DEFAULT":2},
{"NAME":"count","TYPE":"long","MIN":1,"MAX":9,"DEFAULT":3},
{"NAME":"at","TYPE":"point2D","MIN":[-1,0],"MAX":[1,1],"DEFAULT":[0,0.5]},
{"NAME":"tint","TYPE":"color","DEFAULT":[1,0,0,1]}]}*/ void main(){}`;
const layer = {
  id: 'layer-one', name: 'Shader', engine: 'shader', enabled: true, blend: 'normal',
  opacity: 1, x: 0, y: 0, scale: 1, rotation: 0,
  settings: shaderLab.validate({ source }),
  tracks: [{ target: 'engine.speed', band: 'none', amount: 0, keys: [{ t: 0, v: 3, curve: 'linear' }] }],
};
const model = { version: 1, aspect: 'output', duration: 12, loop: true, background: '#000000', layers: [layer] };
const scene = { id: 'user-a', kind: 'artwork', descriptor: await prepareArtwork(model, new Map(), { prepareResources: false }) };

test('an ISF scene lists its inputs in the author order, then the placement', () => {
  const { groups, convertible } = describeScene(scene);
  assert.equal(convertible, false);
  assert.deepEqual(groups[0].params.map((p) => [p.key.split('.')[1], p.type]), [
    ['on', 'bool'], ['speed', 'number'], ['mode', 'choice'], ['count', 'number'], ['at', 'xy'], ['tint', 'color'],
  ]);
  assert.equal(groups[0].params[1].keyframed, true);
  assert.equal(groups[0].params[3].integer, true);
  assert.equal(groups[1].placement, true);
  assert.deepEqual(groups[1].params.map((p) => p.label)[0], 'Layer opacity');
  assert.equal(describeScene({ id: 'x', kind: 'flame' }).convertible, true);
});

test('live values are cleaned, clamped and win over keyframes until reset', () => {
  const stored = cleanSceneParams({
    'user-a': { 'layer-one/engine.speed': 99, 'layer-one/engine.on': false, 'layer-one/engine.at': [5, 0.2], 'layer-one/engine.mode': 1, '__proto__x': 1, 'layer-one/opacity': 0.5, 'layer-one/engine.tint': 'red' },
    'bad id!': { '/zoom': 1 },
    other: 'x',
  });
  assert.deepEqual(Object.keys(stored), ['user-a']);
  let values = stored;
  const live = createLiveParams({ sceneValues: () => values });
  const map = live.forScene(scene);
  assert.deepEqual(map['layer-one'], { 'engine.speed': 4, 'engine.on': false, 'engine.at': [1, 0.2], opacity: 0.5 });
  assert.equal(live.forScene(scene), map, 'unchanged values reuse the map');
  const { supported } = scene.descriptor.runtimes[0];
  const l = scene.descriptor.model.layers[0];
  assert.equal(valuesFor(l, supported, 1, {}, null).animated.speed, 3);
  const out = valuesFor(l, supported, 1, {}, null, map['layer-one']);
  assert.equal(out.animated.speed, 4);
  assert.equal(out.animated.on, false);
  assert.equal(out.surface.opacity, 0.5);
  values = {};
  assert.equal(live.forScene(scene), null);
});

test('animated values sit on top of the live ones', () => {
  const live = createLiveParams({
    sceneValues: () => ({ 'user-a': { 'layer-one/engine.at': [0.5, 0.25] } }),
    animated: () => [['layer-one/engine.count', -1, 0.5], ['layer-one/engine.at', 0, 0], ['layer-one/engine.gone', -1, 1]],
  });
  assert.deepEqual(live.forScene(scene)['layer-one'], { 'engine.at': [-1, 0.25], 'engine.count': 5 });
});

test('coerceParam refuses values of the wrong kind', () => {
  assert.equal(coerceParam({ type: 'number', min: 0, max: 1 }, NaN), undefined);
  assert.equal(coerceParam({ type: 'number', min: 0, max: 1 }, [1, 2]), undefined);
  assert.equal(coerceParam({ type: 'xy', min: [0, 0], max: [1, 1] }, 0.5), undefined);
  assert.equal(coerceParam({ type: 'bool' }, 'yes'), undefined);
});

test('MilkDrop values come from the preset text', () => {
  const list = milkInputs('[preset00]\nzoom=1.5\nfDecay=0.95\nper_frame_init_1=q1=0.4; q2 = bass;\nper_frame_init_2=q12 = -3;aq3=9;\nper_frame_1=q5=2;', 'deckA.', 'A · ');
  const by = Object.fromEntries(list.map((x) => [x.id, x]));
  assert.equal(by['deckA.zoom'].default, 1.5);
  assert.equal(by['deckA.zoom'].max, 1.5);
  assert.equal(by['deckA.decay'].default, 0.95);
  assert.deepEqual(list.filter((x) => /\.q/.test(x.id)).map((x) => [x.id, x.default, x.min]), [['deckA.q1', 0.4, 0], ['deckA.q12', -3, -6]]);
});

test('MilkDrop live values are put back when released', () => {
  const runner = { mdVS: { zoom: 1, rot: 0 }, mdVSQInit: { q1: 0.4 } };
  const apply = createMilkLive();
  apply(runner, { zoom: 1.1, q1: 0.9, constructor: 4 });
  apply(runner, { q1: 0.7 });
  assert.deepEqual(runner, { mdVS: { zoom: 1, rot: 0 }, mdVSQInit: { q1: 0.7 } });
  apply(runner, null);
  assert.equal(runner.mdVSQInit.q1, 0.4);
});
