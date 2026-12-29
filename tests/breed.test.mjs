import assert from 'node:assert/strict';
import test from 'node:test';
import { ENGINES, prepareArtwork } from '../artwork.js';
import { childOf, crossOf } from '../breed.js';
import { describeOptions } from '../lab-form.js';

const engines = {};
for (const id of ['fluid', 'life', 'swarm', 'floor', 'flame', 'field', 'reaction', 'kinetics', 'rings', 'vector', 'solid', 'library', 'milk', 'shader', 'media']) engines[id] = await ENGINES[id].load();
const engineOf = (id) => engines[id];
const layer = (id, more = {}) => ({ id: 'layer-' + id, engine: id, name: id, enabled: true, blend: 'normal', opacity: 1, x: 0, y: 0, scale: 1, rotation: 0, settings: engines[id].validate(engines[id].defaults()), tracks: [], ...more });
const art = (...layers) => ({ version: 1, aspect: 'output', duration: 12, loop: true, background: '#000000', layers });
const check = (model) => prepareArtwork(structuredClone(model), new Map(), { prepareResources: false });
const text = (v) => JSON.stringify(v);

test('what a setting may be is learned from the engine', () => {
  const { limits, choices } = describeOptions(engines.fluid.validate, engines.fluid.defaults());
  assert.ok(limits.swirl && choices.look.length > 2);
  assert.throws(() => engines.fluid.validate({ look: 'none' }), 'the check itself is unchanged');
});

test('every engine has children that differ and are valid', async () => {
  for (const id of Object.keys(engines)) {
    const parent = art(layer(id));
    await check(parent);
    const children = [];
    for (let seed = 1; seed < 7; seed++) {
      const child = await childOf(parent, engineOf, seed, 0.6);
      await check(child);
      children.push(text(child));
    }
    if (id !== 'library') assert.ok(new Set([...children, text(parent)]).size > 5, id + ' varies');
  }
});

test('the same seed gives the same child, and amount says how different', async () => {
  const parent = art(layer('life'));
  assert.equal(text(await childOf(parent, engineOf, 4, 0.5)), text(await childOf(parent, engineOf, 4, 0.5)));
  const far = async (amount) => {
    let sum = 0;
    for (let seed = 1; seed < 20; seed++) sum += Math.abs((await childOf(parent, engineOf, seed, amount)).layers[0].settings.force - 1);
    return sum;
  };
  assert.ok((await far(0.1)) < (await far(0.9)));
});

test('parts that are kept stay as they are', async () => {
  const parent = art(layer('fluid'), layer('flame'));
  for (let seed = 1; seed < 8; seed++) {
    const colours = await childOf(parent, engineOf, seed, 0.8, { colour: true }),
      shape = await childOf(parent, engineOf, seed, 0.8, { shape: true });
    assert.equal(colours.layers[0].settings.swirl, parent.layers[0].settings.swirl);
    assert.notDeepEqual(colours.layers[0].settings.palette, parent.layers[0].settings.palette);
    assert.deepEqual(shape.layers[0].settings.palette, parent.layers[0].settings.palette);
    assert.deepEqual(colours.layers[1].settings.layers[0].transforms, parent.layers[1].settings.layers[0].transforms);
    assert.deepEqual(shape.layers[1].settings.layers[0].gradient, parent.layers[1].settings.layers[0].gradient);
  }
});

test('pictures, words and the room are never changed', async () => {
  const parent = art(layer('swarm', { settings: engines.swarm.validate({ shapes: 'heart\nHello', count: 700 }) }), layer('floor', { settings: engines.floor.validate({ x1: 0.1, mirror: true }) }));
  for (let seed = 1; seed < 9; seed++) {
    const [a, b] = (await childOf(parent, engineOf, seed, 1)).layers.map((l) => l.settings);
    assert.deepEqual([a.shapes, a.count, b.x1, b.mirror], ['heart\nHello', 700, 0.1, true]);
  }
});

test('two looks have children with something of both', async () => {
  const a = art(layer('fluid', { settings: engines.fluid.validate({ swirl: 0.1, look: 'ink' }) }), layer('life')),
    b = art(layer('fluid', { settings: engines.fluid.validate({ swirl: 1.9, look: 'fire' }) }), layer('kinetics'));
  const kinds = new Set();
  for (let seed = 1; seed < 20; seed++) {
    const child = await crossOf(a, b, engineOf, seed);
    await check(child);
    child.layers.forEach((l) => kinds.add(l.engine));
    assert.equal(new Set(child.layers.map((l) => l.id)).size, child.layers.length);
  }
  assert.deepEqual([...kinds].sort(), ['fluid', 'kinetics', 'life']);
  const twins = art(layer('milk'));
  await check(await crossOf(twins, twins, engineOf, 3));
});

test('animation curves stay inside their range', async () => {
  const track = { target: 'engine.pace', band: 'none', amount: 0, loop: true, keys: [{ t: 0, v: 0 }, { t: 6, v: 3 }] },
    parent = art(layer('life', { tracks: [{ ...track, keys: track.keys.map((k) => ({ ...k, mode: 'linear' })) }] }));
  for (let seed = 1; seed < 20; seed++) for (const k of (await childOf(parent, engineOf, seed, 1)).layers[0].tracks[0].keys) assert.ok(k.v >= 0 && k.v <= 3);
});
