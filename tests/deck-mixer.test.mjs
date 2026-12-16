// The program mixer keeps the show going when a scene throws while drawing.
import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakeCanvas() {
  const calls = [];
  const ctx = {
    calls,
    fillStyle: '',
    fillRect: (...a) => calls.push(['fillRect', ...a]),
    drawImage: (src) => calls.push(['drawImage', src.label || 'canvas']),
  };
  return { width: 64, height: 36, calls, getContext: () => ctx };
}
globalThis.document ??= { createElement: () => fakeCanvas() };
const { createMixer } = await import('../deck.js');

function deck(label, fail = () => false) {
  const canvas = fakeCanvas();
  canvas.label = label;
  let frames = 0;
  return {
    scene: { name: label },
    canvas,
    get frames() {
      return frames;
    },
    render() {
      frames++;
      if (fail(frames)) throw new Error(label + ' broke');
    },
    dispose() {},
  };
}

test('a scene that throws is reported once and the last picture is held', () => {
  const program = fakeCanvas();
  const errors = [];
  const mixer = createMixer(program, { onSceneError: (d, e) => errors.push([d.scene.name, e.message]) });
  const good = deck('Good');
  mixer.take(good, 0);
  mixer.render(0, 1 / 60, {}, false);
  const bad = deck('Bad', (n) => n >= 2);
  mixer.take(bad, 0);
  assert.doesNotThrow(() => {
    for (let i = 0; i < 5; i++) mixer.render(i / 60, 1 / 60, {}, false);
  });
  assert.deepEqual(errors, [['Bad', 'Bad broke']]);
  assert.equal(bad.frames, 2, 'a failed scene is not asked to draw again');
  assert.ok(mixer.active.failed instanceof Error);
  // The program still gets the mix every frame, so blackout keeps working.
  mixer.render(1, 1 / 60, {}, true);
  assert.deepEqual(program.calls.at(-1).slice(0, 1), ['fillRect']);
});

test('a scene being faded out that throws ends the fade instead of the show', () => {
  const mixer = createMixer(fakeCanvas());
  const old = deck('Old', (n) => n >= 2);
  mixer.take(old, 0);
  mixer.render(0, 0, {}, false);
  const next = deck('Next');
  mixer.take(next, 2);
  assert.equal(mixer.fadeRemaining, 2);
  assert.doesNotThrow(() => mixer.render(0.1, 0.1, {}, false));
  assert.equal(mixer.fadeRemaining, 0, 'the broken outgoing scene was dropped');
  assert.equal(next.frames, 1);
});
