import assert from 'node:assert/strict';
import test from 'node:test';
import { EMITTERS, SOURCES, emitters, fluidDefaults, fluidLab, validateFluid } from '../fluid-lab.js';
import { BANKS, PRESETS } from '../preset-catalog.js';
import { buildPresetModel } from '../preset-recipe.js';
import { prepareArtwork } from '../artwork.js';

test('fluid settings are checked and filled in', () => {
  const s = validateFluid({ look: 'smoke', swirl: 1.5 });
  assert.equal(s.look, 'smoke');
  assert.equal(s.source, fluidDefaults().source);
  assert.throws(() => validateFluid({ look: 'gravy' }));
  assert.throws(() => validateFluid({ thickness: 2 }));
  assert.throws(() => validateFluid({ open: 1 }));
  for (const t of fluidLab.motionTargets) assert.ok(t.default >= t.min && t.default <= t.max, t.id);
});

test('every source stays in the picture, never asks for too many jets and pushes harder on the beat', () => {
  for (const source of Object.keys(SOURCES)) {
    const s = { ...fluidDefaults(), source };
    for (let t = 0; t < 40; t += 0.37) {
      const list = emitters(s, t, { bass: 0.5, hit: 1, logSpectrum: new Uint8Array(64).fill(200) });
      assert.ok(list.length < EMITTERS, 'one place is left for the hand');
      for (const e of list) {
        assert.ok(e.x >= 0 && e.x <= 1 && e.y >= 0 && e.y <= 1, source);
        assert.ok(e.colour >= 0.25 && e.colour <= 1, source);
        assert.ok([e.dx, e.dy, e.r, e.k].every(Number.isFinite), source);
      }
    }
  }
  const s = { ...fluidDefaults(), source: 'crossing' },
    speed = (audio) => Math.hypot(emitters(s, 3, audio)[0].dx, emitters(s, 3, audio)[0].dy);
  assert.ok(speed({ bass: 1, hit: 1 }) > 2 * speed({ bass: 0, hit: 0 }));
  assert.deepEqual(emitters({ ...s, source: 'none' }, 1, null), []);
});

test('the spectrum plays its own jets', () => {
  const bands = new Uint8Array(64);
  bands.fill(255, 0, 12);
  const list = emitters({ ...fluidDefaults(), source: 'spectrum' }, 0, { logSpectrum: bands });
  assert.ok(list[0].dy > 4 * list.at(-1).dy);
});

test('Living Liquid has 128 looks inside their ranges, each with a moving control', async () => {
  const bank = BANKS.find((b) => b.slug === 'living-liquid');
  assert.equal(bank.packed, false);
  assert.equal(PRESETS.filter((p) => p.bank === bank.slug).length, 128);
  const limits = new Map(fluidLab.motionTargets.map((t) => ['engine.' + t.id, t]));
  for (let i = 0; i < 128; i++) {
    const model = await buildPresetModel(bank, i);
    await prepareArtwork(model, new Map(), { prepareResources: false });
    const [track] = model.layers[0].tracks,
      values = track.keys.map((k) => k.v),
      { min, max } = limits.get(track.target);
    assert.ok(Math.max(...values) > Math.min(...values));
    assert.ok(values.every((v) => v >= min && v <= max), i + ' ' + track.target);
  }
});
