import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHAPES,
  TARGET,
  applyOffset,
  createFlashGuard,
  defaultPerformance,
  describeSource,
  lfoHz,
  lfoValue,
  macroValue,
  modulation,
  sanitizePerformance,
  createPhase,
  strobeLit,
  strobeRate,
  isAudioShape,
} from '../performance-model.js';
import { defaults } from '../settings.js';

test('every LFO shape stays within -1..1', () => {
  for (const shape of SHAPES.map(([id]) => id).filter((id) => !isAudioShape(id)))
    for (let c = 0; c < 8; c += 0.037) {
      const v = lfoValue(shape, c);
      assert.ok(v >= -1 - 1e-9 && v <= 1 + 1e-9, shape + ' ' + c + ' ' + v);
    }
  assert.equal(lfoValue('square', 0.25), 1);
  assert.equal(lfoValue('square', 0.75), -1);
  assert.ok(Math.abs(lfoValue('sine', 0.25) - 1) < 1e-9);
});

test('beat-synced LFO follows tempo', () => {
  assert.equal(lfoHz({ sync: '1', rate: 3 }, 120), 2);
  assert.equal(lfoHz({ sync: '4', rate: 3 }, 120), 0.5);
  assert.equal(lfoHz({ sync: '0', rate: 3 }, 120), 3);
});

test('modulation sums LFOs per target and clamps to the range', () => {
  const lfos = [
    { on: true, target: 'control.hue', shape: 'square', sync: '0', rate: 1, depth: 1 },
    { on: true, target: 'control.hue', shape: 'square', sync: '0', rate: 1, depth: 0.5 },
    { on: false, target: 'look.dimmer', shape: 'square', sync: '0', rate: 1, depth: 1 },
  ];
  const m = modulation(lfos, 0.1, 120);
  assert.equal(m.get('control.hue'), 0.75);
  assert.ok(!m.has('look.dimmer'));
  assert.equal(applyOffset('control.hue', 0.5, 0.75), 1);
  assert.equal(applyOffset('look.hue', 170, 50), 180);
});

test('audio LFOs follow their band and stay put in silence', () => {
  const lfos = [
    { on: true, target: 'control.intensity', shape: 'audio-bass', sync: '4', rate: 1, depth: 0.5 },
    { on: true, target: 'look.hue', shape: 'audio-treble', sync: '0', rate: 1, depth: 1 },
    { on: true, target: 'control.scale', shape: 'audio-hit', sync: '0', rate: 1, depth: 1 },
  ];
  const loud = modulation(lfos, 3.7, 120, { bass: 0.8, treble: 0.25, hit: 2, level: 0.5, mid: 0.1 });
  assert.ok(Math.abs(loud.get('control.intensity') - 0.4) < 1e-9);
  assert.equal(loud.get('look.hue'), 90);
  assert.equal(loud.get('control.scale'), 1, 'band values are clamped to 0..1');
  for (const audio of [null, { bass: 0, treble: 0, hit: 0 }, { bass: NaN }]) {
    const quiet = modulation(lfos, 1, 120, audio);
    assert.equal(quiet.get('control.intensity'), 0);
  }
  const air = modulation([{ on: true, target: 'look.hue', shape: 'audio-air', sync: '0', rate: 1, depth: 1 }], 1, 120, { air: 0.5, treble: 1 });
  assert.equal(air.get('look.hue'), 180, 'the fixed bands are followed by name');
  assert.equal(sanitizePerformance({ lfos: [{ on: true, target: 'control.hue', shape: 'audio-sub', sync: '0', rate: 1, depth: 1 }] }).lfos[0].shape, 'audio-sub');
  assert.ok(isAudioShape('audio-mid'));
  assert.ok(!isAudioShape('sine'));
  const clean = sanitizePerformance({ lfos: [{ on: true, target: 'control.hue', shape: 'audio-level', sync: '0', rate: 1, depth: 1 }] });
  assert.equal(clean.lfos[0].shape, 'audio-level');
  assert.equal(sanitizePerformance({ previewB: true }).previewB, true);
  assert.equal(sanitizePerformance({ previewB: 'yes' }).previewB, false);
});

test('macro ranges map onto target units', () => {
  assert.equal(macroValue({ target: 'control.scale', lo: 0, hi: 1 }, 0.5), 0.5);
  assert.equal(macroValue({ target: 'look.hue', lo: 0.5, hi: 1 }, 1), 180);
  assert.equal(macroValue({ target: 'playback.speed', lo: 1, hi: 0 }, 0), TARGET.get('playback.speed').max);
});

test('performance store sanitizes untrusted input', () => {
  const clean = sanitizePerformance({
    macros: [{ name: 'X'.repeat(80), value: 5, targets: [{ target: 'nope' }, { target: 'look.dimmer', lo: -1, hi: 2 }] }],
    lfos: [{ on: true, target: 'control.motion', shape: 'zigzag', sync: '1', rate: 99, depth: 0.4 }],
    crossfader: 'a lot',
    bindings: [
      { source: 'cc:1:7', target: 'master-dimmer' },
      { source: 'cc:1:7', target: 'blackout' },
      { source: 'note:16:127', target: 'play' },
      { source: 'note:17:1', target: 'play' },
      { source: 'key:Shift+KeyQ', target: 'blackout' },
      { source: 'key:KeyQ', target: '<img>' },
    ],
  });
  assert.equal(clean.macros[0].name.length, 24);
  assert.equal(clean.macros[0].value, 1);
  assert.deepEqual(clean.macros[0].targets, [{ target: 'look.dimmer', lo: 0, hi: 1 }]);
  assert.equal(clean.macros.length, 8);
  assert.equal(clean.lfos[0].shape, 'sine');
  assert.equal(clean.lfos[0].rate, 10);
  assert.equal(clean.crossfader, 0);
  assert.deepEqual(
    clean.bindings.map((b) => b.source),
    ['cc:1:7', 'note:16:127', 'key:Shift+KeyQ'],
  );
  assert.deepEqual(sanitizePerformance('junk'), defaultPerformance());
  assert.equal(sanitizePerformance({ bindings: [{ source: 'cc:1:108', target: 'x' }] }).bindings.length, 1);
});

test('strobe rate is capped by the flash limiter', () => {
  const v = { ...defaults(), 'strobe.rate': 12 };
  assert.equal(strobeRate(v, 120), 3);
  assert.equal(strobeRate({ ...v, 'safety.limiter': false }, 120), 12);
  assert.equal(strobeRate({ ...v, 'safety.limiter': false, 'strobe.sync': '0.5' }, 120), 4);
  assert.equal(strobeLit(0.01, 2, 0.3), true);
  assert.equal(strobeLit(0.2, 2, 0.3), false);
});

test('flash guard keeps output at or under three flashes a second', () => {
  for (const max of [1, 2, 3]) {
    const guard = createFlashGuard();
    let shown = 0,
      swings = 0,
      lastDir = 0,
      softened = 0;
    guard.check(0, 0);
    // A 20 Hz full-white strobe for one second.
    for (let i = 1; i <= 20; i++) {
      const input = i % 2;
      const k = guard.check(input, i * 50, { maxFlashes: max, threshold: 0.1 });
      if (k < 1) softened++;
      const out = shown + (input - shown) * k;
      const delta = out - shown;
      if (Math.abs(delta) > 0.1 && Math.sign(delta) !== lastDir) {
        swings++;
        lastDir = Math.sign(delta);
      }
      shown = out;
    }
    assert.ok(swings <= max * 2, max + ': ' + swings + ' swings');
    assert.ok(softened > 0);
  }
  // After a quiet second, flashes are allowed again.
  const after = createFlashGuard();
  after.check(0, 0);
  for (let i = 1; i <= 6; i++) after.check(i % 2, i * 50);
  assert.equal(after.check(1, 2000), 1);
  // Gradual change never counts.
  const slow = createFlashGuard();
  for (let i = 0; i <= 100; i++) assert.equal(slow.check(i / 100, i * 10), 1);
});

test('mapping sources describe themselves', () => {
  assert.equal(describeSource('cc:1:74'), 'CC 74 · ch 1');
  assert.equal(describeSource('note:10:36'), 'Note 36 · ch 10');
  assert.equal(describeSource('key:Shift+KeyQ'), 'Key Shift Q');
});

test('LFO and macro presets are valid and apply cleanly', async () => {
  const m = await import('../performance-model.js');
  for (const [id] of m.LFO_PRESETS) {
    const p = m.lfoPreset(id);
    assert.equal(p.on, true, id);
    assert.ok(m.TARGET.has(p.target), id);
    assert.deepEqual(m.sanitizePerformance({ lfos: [p] }).lfos[0], p, id + ' survives sanitizing unchanged');
  }
  for (const [id, , raw] of m.MACRO_PRESETS) {
    const p = m.macroPreset(id);
    assert.ok(p.targets.length >= 1 && p.targets.length <= 4, id);
    assert.deepEqual(p.targets, raw.targets, id + ' targets are in range');
  }
  assert.equal(m.lfoPreset('nope'), null);
  assert.equal(m.macroPreset('saved:missing', { lfo: [], macro: [] }), null);
});

test('saved presets get unique readable names and survive sanitizing', async () => {
  const m = await import('../performance-model.js');
  let presets = { lfo: [], macro: [] };
  const lfo = { on: true, target: 'look.hue', shape: 'smooth', sync: '0', rate: 0.5, depth: 0.4 };
  let r = m.savePreset(presets, 'lfo', lfo);
  assert.equal(r.name, 'Hue rotate · Smooth random · 0.50 Hz');
  r = m.savePreset(r.presets, 'lfo', lfo);
  assert.equal(r.name, 'Hue rotate · Smooth random · 0.50 Hz 2');
  r = m.savePreset(r.presets, 'lfo', { ...lfo, shape: 'audio-bass' });
  assert.equal(r.name, 'Hue rotate · Follow bass');
  r = m.savePreset(r.presets, 'macro', { name: 'Glow', targets: [{ target: 'look.blur', lo: 0, hi: 2 }, { target: 'bogus' }] });
  presets = r.presets;
  assert.deepEqual(presets.macro[0], { name: 'Glow', settings: { name: 'Glow', targets: [{ target: 'look.blur', lo: 0, hi: 1 }] } });
  assert.deepEqual(m.lfoPreset('saved:Hue rotate · Follow bass', presets).shape, 'audio-bass');
  assert.equal(m.macroPreset('saved:Glow', presets).name, 'Glow');
  const clean = m.sanitizePerformance({ presets: { ...presets, lfo: [...presets.lfo, { name: '' }, 7] } }).presets;
  assert.deepEqual(clean, presets);
  const many = Array.from({ length: 40 }, (_, i) => ({ name: 'P' + i, settings: lfo }));
  assert.equal(m.sanitizePerformance({ presets: { lfo: many } }).presets.lfo.length, m.PRESET_LIMIT);
  assert.deepEqual(m.sanitizePerformance(null).presets, { lfo: [], macro: [] });
});

test('crossfader curves and dead zone', async () => {
  const { crossfadeLevel, SYNCS } = await import('../performance-model.js');
  assert.equal(crossfadeLevel(0.5), 0.5);
  assert.equal(crossfadeLevel(0.01, 'linear', 0.02), 0);
  assert.equal(crossfadeLevel(0.99, 'linear', 0.02), 1);
  assert.equal(crossfadeLevel(0.5, 'linear', 0.1), 0.5);
  assert.equal(crossfadeLevel(0.5, 'smooth'), 0.5);
  assert.ok(crossfadeLevel(0.25, 'fast') > 0.25 && crossfadeLevel(0.25, 'slow') < 0.25);
  assert.equal(crossfadeLevel(0.49, 'cut'), 0);
  assert.equal(crossfadeLevel(0.51, 'cut'), 1);
  assert.equal(crossfadeLevel(NaN), 0);
  assert.ok(SYNCS.some(([v]) => v === '0.3333'), 'triplet divisions');
});

test('a wave goes on from where it is when its rate changes', () => {
  const lfo = { on: true, target: 'look.hue', shape: 'sine', sync: '4', rate: 1, depth: 1 },
    phases = [];
  const at = (seconds, bpm) => [...modulation([lfo], seconds, bpm, null, phases).values()][0];
  const before = at(3600.1, 120);
  assert.ok(Math.abs(at(3600.1, 120.5) - before) < 1e-6);
  // A strobe whose rate moves all the time still flashes at about that rate.
  const phase = createPhase();
  let flashes = 0,
    was = false;
  for (let f = 0; f < 600; f++) {
    const t = 3600 + f / 60,
      on = strobeLit(phase(t, 2 + 0.5 * Math.sin(t * 3)), 1, 0.3);
    if (on && !was) flashes++;
    was = on;
  }
  assert.ok(flashes >= 18 && flashes <= 22, String(flashes));
});

test('up to 16 LFOs are kept, and never fewer than four', () => {
  const lfo = { on: true, target: 'fx.zoom', shape: 'heart', sync: '0', rate: 1, depth: 0.5, phase: 0.25, run: 'note', by: 'lfo:2' };
  const many = sanitizePerformance({ lfos: Array(40).fill(lfo) });
  assert.equal(many.lfos.length, 16);
  assert.deepEqual(many.lfos[15], lfo);
  assert.equal(sanitizePerformance({ lfos: [lfo] }).lfos.length, 4);
  // An old show's LFO reads as it was written.
  const old = { on: true, target: 'control.hue', shape: 'sine', sync: '0', rate: 1, depth: 0.5 };
  assert.deepEqual(sanitizePerformance({ lfos: [old] }).lfos[0], old);
  const bad = sanitizePerformance({ lfos: [{ ...old, phase: 'x', run: 'never', by: 'nothing' }] }).lfos[0];
  assert.deepEqual(bad, old);
});

test('an LFO can wait for a note, run once for it, and be shaped by another', () => {
  const played = { notes: 0, struck: [], levels: [], play: {} },
    once = { on: true, target: 'control.hue', shape: 'saw', sync: '0', rate: 1, depth: 1, run: 'once' },
    at = (seconds, lfos = [once]) => modulation(lfos, seconds, 120, null, null, played).get('control.hue');
  assert.equal(at(3.3), undefined, 'nothing has been played');
  played.notes = 1;
  const first = at(5.25),
    later = at(5.75);
  assert.ok(first < later, first + ' ' + later);
  assert.equal(at(6.5), undefined, 'it ran once');
  played.notes = 2;
  assert.equal(at(7.25), first, 'and again from its start');
  // Without its own shaping it is twice as strong as with an LFO that rests in the middle.
  const free = { on: true, target: 'control.hue', shape: 'square', sync: '0', rate: 1, depth: 1 },
    shaper = { ...free, on: false, shape: 'sine', rate: 1e-9 },
    state = () => ({ notes: 0, struck: [], levels: [], play: {} });
  modulation([free, shaper], 0.1, 120, null, null, Object.assign(played, state()));
  const whole = modulation([free, shaper], 0.1, 120, null, null, played).get('control.hue'),
    half = modulation([{ ...free, by: 'lfo:2' }, shaper], 0.1, 120, null, null, played).get('control.hue');
  assert.ok(Math.abs(half - whole / 2) < 0.01, whole + ' ' + half);
});
