import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameClock } from '../frame-clock.js';

test('a hidden studio asks for the next frame only when the last one is drawn', async () => {
  let made = null;
  const real = globalThis.Worker;
  let source;
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = (blob) => ((source = blob.text()), 'blob:clock');
  globalThis.Worker = class {
    constructor() {
      made = this;
      this.sent = [];
    }
    postMessage(m) {
      this.sent.push(m);
    }
    terminate() {}
  };
  try {
    const doc = Object.assign(new EventTarget(), { hidden: true });
    let ticks = 0;
    const clock = createFrameClock(() => {
      ticks++;
      if (ticks === 2) throw new Error('a bad frame');
    }, { doc });
    globalThis.cancelAnimationFrame ??= () => {};
    clock.start();
    const before = made.sent.length;
    made.onmessage();
    assert.equal(made.sent.length, before + 1, 'says that it was drawn');
    assert.throws(() => made.onmessage());
    assert.equal(made.sent.length, before + 2, 'also after a frame that failed');

    // The worker's own side, with a timer that is run by hand.
    let due = null, asked = 0;
    const self = new Function('postMessage', 'setInterval', 'clearInterval', 'let onmessage;' + (await source) + ';return onmessage')(() => asked++, (fn) => ((due = fn), 1), () => {});
    self({ data: 60 });
    for (let i = 0; i < 5; i++) due();
    assert.equal(asked, 1, 'a slow page is not asked again');
    self({ data: made.sent.at(-1) });
    due();
    assert.equal(asked, 2);
  } finally {
    globalThis.Worker = real;
    URL.createObjectURL = createObjectURL;
  }
});
