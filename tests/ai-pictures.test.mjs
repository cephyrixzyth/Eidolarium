import assert from 'node:assert/strict';
import test from 'node:test';
import { createAiPictures, createPicturePainter, createPromptTurns, createSpend, duePrompts, newPrompt, placePicture, MOVES, usesAiPictures, validateAiPictures } from '../ai-pictures.js';
import { parseSendText, sendText } from '../show-control.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

test('the show keeps only sound prompts, and nothing when there are none', () => {
  assert.equal(usesAiPictures(validateAiPictures(undefined)), false);
  const p = { ...newPrompt(), text: 'fog' };
  const s = validateAiPictures({ opacity: 4, blend: 'evil', prompts: [p, p, { id: 'x' }, { ...newPrompt(2), when: 'bars', bars: 999 }] });
  assert.equal(s.opacity, 1);
  assert.equal(s.blend, 'source-over');
  assert.deepEqual(s.prompts.map((x) => [x.name, x.when, x.bars]), [['Prompt 1', 'hand', undefined], ['Prompt 2', 'bars', 256]]);
  assert.ok(usesAiPictures(s));
  assert.deepEqual(validateAiPictures(s), s);
});

test('lines take turns, the style follows, and live words are filled in', () => {
  const turns = createPromptTurns();
  const p = { id: 'a', text: 'city in {mood}\n\nsea' };
  assert.deepEqual([0, 1, 2].map(() => turns.take(p, ' film grain ', { mood: 'rain' })), ['city in rain, film grain', 'sea, film grain', 'city in rain, film grain']);
  assert.equal(turns.take({ id: 'b', text: ' \n' }), '');
});

test('prompts follow bars, drops and sections, never when set to by hand', () => {
  const prompts = [{ id: 'h', when: 'hand' }, { id: 'b', when: 'bars', bars: 8 }, { id: 'd', when: 'drop' }];
  const due = (...events) => duePrompts(prompts, events).map((p) => p.id);
  assert.deepEqual(due({ event: 'bar', value: 16 }, { event: 'cue', value: 1 }), ['b']);
  assert.deepEqual(due({ event: 'bar', value: 17 }), []);
  assert.deepEqual(due({ event: 'drop', value: 1 }), ['d']);
});

test('the hourly limit holds and the cost adds up', () => {
  let t = 0;
  const spend = createSpend({ now: () => t });
  spend.add(0.04);
  spend.add(0.04);
  assert.match(spend.check(2), /limit of 2/);
  assert.equal(spend.check(0), '');
  assert.equal(spend.text(0.04), '2 pictures made since the page opened, about 0.08 spent');
  t = 3600_001;
  assert.equal(spend.check(2), '');
});

test('a camera move never uncovers an edge', () => {
  for (const [move] of MOVES)
    for (const age of [0, 5, 60, 3600]) {
      const r = placePicture(1000, 1000, 1600, 900, move, age, 1);
      const c = Math.cos(r.turn),
        s = Math.sin(Math.abs(r.turn));
      if (r.turn) assert.ok(r.w >= 1600 * c + 900 * s && r.h >= 900 * c + 1600 * s, move + ' ' + age);
      else assert.ok(r.x <= 1e-6 && r.y <= 1e-6 && r.x + r.w >= 1600 - 1e-6 && r.y + r.h >= 900 - 1e-6, move + ' ' + age);
    }
  const wide = placePicture(1024, 576, 1600, 900, 'roll', 3600, 0);
  assert.ok(wide.h >= 900 * Math.cos(wide.turn) + 1600 * Math.sin(wide.turn));
});

test('pictures fade in over the last one, and out when cleared', () => {
  const p = createPicturePainter();
  const closed = [];
  const image = (name) => ({ name, width: 10, height: 10, close: () => closed.push(name) });
  let drawn = [];
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, drawImage: (i) => drawn.push([i.name, Math.round(ctx.globalAlpha * 100)]) };
  const s = { fade: 1, opacity: 1, blend: 'source-over', move: 'none' };
  const paint = (now) => ((drawn = []), p.paint(ctx, 10, 10, s, now));
  assert.equal(paint(0), false);
  p.show(image('a'), 0);
  paint(500);
  assert.deepEqual(drawn, [['a', 50]]);
  p.show(image('b'), 2000);
  paint(2250);
  assert.deepEqual(drawn, [['a', 100], ['b', 25]]);
  paint(3000);
  assert.deepEqual(drawn, [['b', 100]]);
  assert.deepEqual(closed, ['a']);
  p.clear(4000);
  paint(4500);
  assert.deepEqual(drawn, [['b', 50]]);
  paint(5001);
  assert.equal(paint(5002), false);
  assert.deepEqual(closed, ['a', 'b']);
});

test('one request at a time; only the newest waits, and a failure disarms', async () => {
  const asked = [],
    notes = [];
  let answer;
  const show = validateAiPictures({ style: 'ink', prompts: [{ id: 'pabcdef1', name: 'City', text: 'one\ntwo\nthree', when: 'bars', bars: 1 }] });
  const ai = createAiPictures({
    get: () => show,
    ask: (text) => (asked.push(text), new Promise((ok, no) => (answer = { ok, no }))),
    allowed: () => '',
    decode: async () => ({ width: 1, height: 1 }),
    notify: (t) => notes.push(t),
    now: () => 0,
  });
  const bar = [{ event: 'bar', value: 1 }];
  ai.events(bar);
  assert.deepEqual(asked, []);
  ai.armed = true;
  ai.events(bar);
  ai.events(bar);
  ai.events(bar);
  assert.deepEqual(asked, ['one, ink']);
  answer.ok('blob');
  await tick();
  assert.deepEqual(asked, ['one, ink', 'three, ink']);
  assert.ok(ai.painter.shown);
  answer.no(new Error('down'));
  await tick();
  assert.equal(ai.armed, false);
  assert.match(notes[0], /down/);
  assert.equal(ai.made.length, 1);
  // From a cue; clearing while it works keeps the late picture off the screen.
  assert.equal(ai.cue('city'), '');
  assert.equal(ai.cue('off'), '');
  answer.ok('late');
  await tick();
  assert.equal(ai.painter.shown, false);
  assert.equal(ai.made.length, 2);
  assert.match(ai.cue('nope'), /no AI picture prompt/);
});

test('a cue message starts a prompt', () => {
  const send = parseSendText('picture  Night city');
  assert.deepEqual(send, { kind: 'picture', name: 'Night city' });
  assert.equal(sendText(send), 'picture Night city');
});
