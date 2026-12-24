import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createFrameClock } from '../frame-clock.js';

test('a hidden studio gets its next frame only after the last one is done', async (t) => {
  let source, timer, made;
  const saved = { Worker: globalThis.Worker, create: URL.createObjectURL };
  t.after(() => {
    globalThis.Worker = saved.Worker;
    URL.createObjectURL = saved.create;
  });
  URL.createObjectURL = (blob) => ((source = blob.text()), 'blob:test');
  const asked = [];
  globalThis.Worker = class {
    constructor() {
      made = this;
      this.queue = [];
    }
    postMessage(data) {
      this.scope ? this.scope.onmessage({ data }) : this.queue.push(data);
    }
    async run() {
      this.scope = vm.createContext({ postMessage: (m) => asked.push(m), setInterval: (f) => ((timer = f), 1), clearInterval: () => (timer = null) });
      vm.runInContext(await source, this.scope);
      this.queue.forEach((data) => this.scope.onmessage({ data }));
    }
  };
  let ticks = 0, broken = false;
  const doc = { hidden: true, addEventListener() {}, removeEventListener() {} };
  const clock = createFrameClock(() => {
    ticks++;
    if (broken) throw new Error('broken frame');
  }, { doc });
  clock.start();
  await made.run();
  for (let i = 0; i < 5; i++) timer();
  assert.equal(asked.length, 1, 'a slow frame does not make a queue');
  made.onmessage();
  assert.equal(ticks, 1);
  timer();
  assert.equal(asked.length, 2);
  broken = true;
  assert.throws(() => made.onmessage(), /broken frame/);
  timer();
  assert.equal(asked.length, 3, 'a frame that failed does not stop the clock');
});
