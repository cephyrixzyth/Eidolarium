import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLetters, fontSize, withLetters } from '../letter-style.js';
import { validateOverlays } from '../overlays.js';
import { cleanGlide, createGlide, placesOf } from '../overlay-glide.js';

const text = (more) => ({ id: 'oabcdef12', kind: 'text', on: true, x: 0.5, y: 0.5, size: 0.1, text: 'A', ...more });

test('a style is checked, and plain letters keep nothing', () => {
  assert.deepEqual(cleanLetters(text()), {});
  assert.deepEqual(cleanLetters(text({ outline: 9, outlineColor: '#FF0000', glow: 0.5, glowColor: 'red', shadow: 'drop', shadowAngle: 90, shadowAway: 0.08 })), { outline: 0.3, outlineColor: '#ff0000', glow: 0.5, shadow: 'drop', shadowAngle: 90 });
  assert.deepEqual(cleanLetters(text({ outlineColor: '#ff0000', shadow: 'odd', shadowAngle: 9 })), {});
  assert.deepEqual(cleanLetters({ kind: 'image', outline: 0.1 }), {});
  const kept = validateOverlays([text({ turned: 400, glow: 1 })])[0];
  assert.equal(kept.turned, 180);
  assert.equal(kept.glow, 1);
  assert.equal('turned' in validateOverlays([text({ turned: 0 })])[0], false);
  assert.equal(fontSize('700 42px Georgia, serif'), 42);
});

test('letters are written with their outline under them, and the canvas is left as it was', () => {
  const calls = [];
  class Fake {
    font = '700 100px serif';
    save() {}
    restore() {}
    strokeText(t) {
      calls.push(['stroke', t, this.lineWidth, this.strokeStyle, this.shadowColor]);
    }
    fillText(t) {
      calls.push(['fill', t, this.shadowColor]);
    }
  }
  const ctx = new Fake();
  withLetters(ctx, text({ outline: 0.1, outlineColor: '#112233', shadow: 'drop', shadowAngle: 0, shadowAway: 0.2 }), () => ctx.fillText('Hi', 0, 0));
  assert.deepEqual(calls.map((c) => c[0]), ['stroke', 'fill', 'stroke', 'fill']);
  assert.deepEqual(calls[0], ['stroke', 'Hi', 20, '#112233', '#000000']);
  assert.deepEqual(calls.at(-1), ['fill', 'Hi', 'transparent']);
  assert.ok(Math.abs(ctx.shadowOffsetX - 20) < 1e-9);
  assert.equal(Object.hasOwn(ctx, 'fillText'), false);
  assert.throws(() => withLetters(ctx, text({ glow: 1 }), () => assert.fail('stop')));
  assert.equal(Object.hasOwn(ctx, 'fillText'), false);
});

test('an overlay turns on its way to its place in a cue', () => {
  const glide = cleanGlide(JSON.parse(JSON.stringify({ ease: 'linear', places: placesOf([text({ turned: 90 })]) })));
  const g = createGlide();
  const after = g.take([text()], glide, 2, 0);
  assert.equal(after[0].turned, 90);
  assert.equal(g.now(after, 1000)[0].turned, 45);
  const back = g.take(after, cleanGlide({ places: placesOf([text()]) }), 2, 5000);
  assert.equal('turned' in back[0], false);
  assert.equal(g.now(back, 6000)[0].turned, 45);
});
