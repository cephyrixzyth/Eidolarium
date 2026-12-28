import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENTS, LOOKS, MAX_EMITTERS, MAX_VOICES, PICTURE_TOOLS, cleanValues, cleanVoice, createGrip, createVoices, keyPlace, lengthSeconds, midiMove, mirrored, usesPlay, validatePlay } from '../play-model.js';
import { MAX_LOOPS, cleanLoops, createLoops } from '../play-loops.js';

const BOX = 16 / 9;
const values = (more) => cleanValues({ weight: 0, throw: 0, ...more });

test('every emitter draws, and every picture tool pulls, with finite numbers', () => {
  for (const [look] of LOOKS) {
    const voices = createVoices(),
      live = values({ look, weight: 0.4, throw: 0.5 });
    let lines = 0,
      pulls = 0;
    voices.down('a', 0.2, 0.5, 0.7);
    for (let i = 0; i < 90; i++) {
      voices.move('a', 0.5 + 0.3 * Math.sin(i * 0.2), 0.5 + 0.3 * Math.cos(i * 0.3));
      if (i === 60) voices.up('a');
      voices.step(1 / 30, BOX, live);
      voices.draw(BOX, (...line) => {
        lines++;
        assert.ok((line.length === 7 || line.length === 9) && line.every(Number.isFinite), look + ' ' + line);
      });
      for (const p of voices.pulls()) {
        pulls++;
        assert.ok([p.x, p.y, p.dx, p.dy, p.r, p.amount].every(Number.isFinite), look);
      }
    }
    assert.ok(PICTURE_TOOLS.includes(look) ? pulls > 60 && !lines : lines > 60 && !pulls, look + ' ' + lines + ' ' + pulls);
  }
});

test('a voice comes in, holds as long as it is held and rings out', () => {
  const voices = createVoices(),
    live = values({ attack: 1, release: 2 }),
    run = (seconds) => {
      for (let t = 0; t < seconds - 1e-9; t += 0.05) voices.step(0.05, BOX, live);
    };
  voices.down('a', 0.5, 0.5);
  run(0.5);
  assert.ok(Math.abs(voices.list[0].level - 0.5) < 0.06);
  run(20);
  assert.equal(voices.list[0].level, 1);
  assert.equal(voices.values.playLevel, 1);
  voices.up('a');
  run(1);
  assert.ok(Math.abs(voices.list[0].level - 0.5) < 0.06);
  run(1.2);
  assert.equal(voices.busy, false);
});

test('a quick hand still leaves one unbroken line', () => {
  const voices = createVoices(),
    lines = [];
  voices.down('a', 0.1, 0.5);
  voices.step(1 / 60, BOX, values({ wobble: 0 }));
  for (const [x, y] of [[0.4, 0.2], [0.8, 0.5], [0.4, 0.8]]) {
    voices.move('a', x, y);
    voices.step(0.1, BOX, values({ wobble: 0 }));
    voices.draw(BOX, (...line) => lines.push(line));
  }
  assert.ok(lines.length >= 18, 'drawn in small steps: ' + lines.length);
  for (let i = 1; i < lines.length; i++) assert.ok(Math.hypot(lines[i][0] - lines[i - 1][2], lines[i][1] - lines[i - 1][3]) < 1e-9);
  assert.ok(Math.abs(lines.at(-1)[2] - (0.4 - 0.5) * BOX) < 1e-9 && Math.abs(lines.at(-1)[3] - (0.5 - 0.8)) < 1e-9, 'ends under the hand');
});

test('every place of the hand between two frames is on the line', () => {
  const voices = createVoices(),
    lines = [],
    corner = [0.7, 0.2];
  voices.down('a', 0.2, 0.2);
  voices.step(1 / 60, BOX, values({ wobble: 0 }));
  // One slow frame, in which the hand went right and then down, and let go.
  for (let i = 1; i <= 10; i++) voices.move('a', 0.2 + 0.05 * i, 0.2);
  for (let i = 1; i <= 10; i++) voices.move('a', 0.7, 0.2 + 0.05 * i);
  voices.up('a');
  voices.step(0.1, BOX, values({ wobble: 0 }));
  voices.draw(BOX, (...line) => lines.push(line));
  const near = Math.min(...lines.map(([, , x, y]) => Math.hypot(x - (corner[0] - 0.5) * BOX, y - (0.5 - corner[1]))));
  assert.ok(near < 0.05, 'the corner is not cut: ' + near);
  assert.ok(lines.length > 20, String(lines.length));
});

test('the pedal holds notes, and pinned emitters stay when the hands let go', () => {
  const voices = createVoices(),
    live = values({ release: 0.05 }),
    run = () => {
      for (let i = 0; i < 20; i++) voices.step(0.05, BOX, live);
    };
  voices.down('pin', 0.2, 0.2, 0.5, { pinned: true, quiet: true });
  voices.sustain(true);
  voices.down('n', 0.5, 0.5);
  voices.up('n');
  run();
  assert.equal(voices.list.length, 2);
  voices.sustain(false);
  run();
  assert.deepEqual(voices.list.map((v) => v.key), ['pin']);
  voices.allUp();
  run();
  assert.equal(voices.list.length, 1);
  assert.equal(voices.notes, 1, 'an emitter is not a note');
  for (let i = 0; i < 100; i++) voices.down('k' + i, 0.5, 0.5);
  assert.equal(voices.list.length, MAX_VOICES);
  assert.ok(voices.list.some((v) => v.key === 'pin'));
});

test('a control that follows the hand goes back, swings or stays', () => {
  const go = (letGo) => {
    const g = createGrip(),
      seen = [];
    for (let i = 0; i < 30; i++) g.step(1 / 60, 0.5, letGo, 0.5);
    assert.ok(Math.abs(g.value - 0.5) < 0.01);
    for (let i = 0; i < 90; i++) seen.push(g.step(1 / 60, null, letGo, 0.5));
    return seen;
  };
  assert.ok(go('stay').at(-1) > 0.49);
  const back = go('back');
  assert.ok(Math.abs(back.at(-1)) < 0.01 && Math.min(...back) > -0.01);
  assert.ok(Math.min(...go('swing')) < -0.05, 'past the middle and back');
});

test('loops are as long as they were played, and repeat what the hands did', () => {
  let t = 0;
  const did = [],
    loops = createLoops({
      now: () => t,
      play: { down: (k, x, y, f, voice) => did.push([t, 'down', x, voice.look]), move: (k, x) => did.push([t, 'move', x]), up: () => did.push([t, 'up']) },
    });
  assert.equal(loops.record(), true);
  t = 5000; // Waiting does not count: the clock starts with the first touch.
  loops.down('a', 0.1, 0.5, 0.5, cleanVoice({ look: 'rings' }));
  t += 200;
  loops.move('a', 0.3, 0.5, 0.5);
  t += 300;
  loops.up('a');
  t += 237;
  loops.close();
  assert.equal(loops.list[0].length, 737);
  const from = t;
  loops.tick(1, t);
  for (let i = 0; i < 160; i++) loops.tick(1, (t += 10));
  const at = (what) => did.filter((d) => d[1] === what).map((d) => d[0] - from);
  assert.deepEqual(at('down').map((d) => Math.round(d / 737)), [0, 1, 2]);
  assert.ok(Math.abs(at('down')[1] - 737) <= 10 && Math.abs(at('move')[1] - 937) <= 10);
  assert.equal(did.find((d) => d[1] === 'down')[3], 'rings');
  const saved = JSON.parse(JSON.stringify(loops.save()));
  assert.deepEqual(cleanLoops(saved), saved);
  loops.toggle(loops.list[0].id);
  assert.equal(loops.running, false);
});

test('damaged shows open, within the limits, and never armed by a loop', () => {
  assert.deepEqual(validatePlay(null), { armed: false, emitters: [], instruments: [], loops: [] });
  const p = validatePlay({
    armed: 'yes',
    emitters: [null, { x: 9, y: 'a', voice: { look: 'nonsense', size: 7 } }, ...Array(99).fill({})],
    instruments: [{ name: ' Mine ', values: { copies: 99, mirror: 1 } }, { name: 'Mine', values: {} }, { name: '' }, 3],
    loops: [{ length: NaN, kits: [], events: [] }, { length: 500, kits: [{}], events: [[0, 1, 0, 0, 0, 5]] }, ...Array(20).fill({ length: 500, kits: [{}], events: [[0, 1, 0.5, 0.5, 0.5, 0], 'x', [900, 1]] })],
  });
  assert.equal(p.armed, false);
  assert.equal(p.emitters.length, MAX_EMITTERS - 1);
  assert.deepEqual([p.emitters[0].x, p.emitters[0].y, p.emitters[0].voice.look, p.emitters[0].voice.size], [1, 0.5, 'ribbon', 1]);
  assert.equal(p.instruments.length, 1);
  assert.deepEqual([p.instruments[0].name, p.instruments[0].values.copies, p.instruments[0].values.mirror], ['Mine', 12, false]);
  assert.ok(p.loops.length <= MAX_LOOPS && p.loops.every((l) => l.events.at(-1)[0] === 500));
  assert.ok(usesPlay(p));
  assert.deepEqual(validatePlay(JSON.parse(JSON.stringify(p))), p);
});

test('MIDI notes, bends and pedals become moves', () => {
  assert.equal(midiMove([0x90, 60, 100], 'off'), null);
  assert.equal(midiMove([0x91, 60, 100], '1'), null);
  const low = midiMove([0x90, 40, 30], 'any'),
    high = midiMove([0x90, 90, 120], '1');
  assert.ok(low.do === 'down' && low.x < high.x && low.y > high.y && low.force < high.force);
  assert.equal(midiMove([0x90, 40, 0], 'any').do, 'up');
  assert.equal(midiMove([0xe0, 0, 64], 'any').x, 0);
  assert.deepEqual(midiMove([0xb0, 64, 127], 'any'), { do: 'sustain', on: true });
  assert.equal(midiMove([0xb0, 20, 5], 'any'), null);
});

test('keys, lengths, copies and instruments', () => {
  assert.ok(keyPlace('KeyQ')[1] < keyPlace('KeyZ')[1] && keyPlace('KeyA')[0] < keyPlace('KeyL')[0]);
  assert.equal(keyPlace('Digit1'), null);
  assert.ok(lengthSeconds(0) < 0.1 && lengthSeconds(0.9) > 20 && lengthSeconds(1) === Infinity);
  let n = 0;
  mirrored(5, true, () => n++)(0, 0, 0.1, 0.1, 0.01, 0, 1);
  assert.equal(n, 10);
  assert.equal(new Set(INSTRUMENTS.map((i) => i.name)).size, INSTRUMENTS.length);
  for (const i of INSTRUMENTS) assert.deepEqual(cleanValues(i.values), i.values);
});
