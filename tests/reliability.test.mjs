import assert from 'node:assert/strict';
import test from 'node:test';
import { createContextHealer, createBootGuard, closeWarning, createWakeLock, trackGlContexts, LOWER_RESOLUTION } from '../reliability.js';
import { graphicsProblem } from '../graphics-check.js';

test('lost contexts rebuild, then lower resolution, then give up within a minute', () => {
  let t = 0;
  const h = createContextHealer({ now: () => t });
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(() => ((t += 1000), h.lost())), ['rebuild', 'rebuild', 'rebuild', 'lower', 'lower', 'lower', 'give-up']);
  t += 61000;
  assert.equal(h.lost(), 'rebuild');
  assert.equal(LOWER_RESOLUTION.uhd, 'full');
});

test('boot guard opens safe after three unsettled starts and resets once settled', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(createBootGuard(storage).safe, false);
  assert.equal(createBootGuard(storage).safe, false);
  assert.equal(createBootGuard(storage).safe, false);
  const fourth = createBootGuard(storage);
  assert.equal(fourth.safe, true);
  assert.equal(fourth.failedStarts, 3);
  // Safe mode itself starts the count again.
  assert.equal(createBootGuard(storage).safe, false);
  createBootGuard(storage).settled();
  assert.equal(createBootGuard(storage).failedStarts, 0);
  assert.equal(createBootGuard(storage, { force: true }).safe, true);
  assert.equal(createBootGuard({ getItem() { throw new Error(); }, setItem() { throw new Error(); } }).safe, false);
});

test('close warning names what would stop', () => {
  assert.equal(closeWarning({ enabled: true }), '');
  assert.equal(closeWarning({ enabled: false, outputs: 2 }), '');
  assert.equal(closeWarning({ enabled: true, outputs: 1, recording: true }), 'Closing the studio stops 1 output window, a recording.');
  assert.match(closeWarning({ enabled: true, network: 2 }), /2 network receivers/);
});

test('wake lock is held only while wanted and visible, and asked for again', async () => {
  const doc = new EventTarget();
  doc.visibilityState = 'visible';
  let requests = 0;
  const wakeLock = {
    async request() {
      requests++;
      const l = new EventTarget();
      l.release = async () => l.dispatchEvent(new Event('release'));
      return l;
    },
  };
  const w = createWakeLock({ wakeLock, doc });
  await w.set(true);
  assert.equal(w.held, true);
  await w.set(false);
  assert.equal(w.held, false);
  await w.set(true);
  assert.equal(requests, 2);
  doc.visibilityState = 'hidden';
  await w.set(false);
  await w.set(true);
  assert.equal(requests, 2);
  assert.equal(createWakeLock({ wakeLock: undefined, doc }).supported, false);
});

test('GL tracking tags the owner and ignores deliberate releases', () => {
  class Canvas extends EventTarget {
    getContext(type) {
      return type === '2d' ? {} : { getExtension: () => ({ loseContext: () => this.dispatchEvent(new Event('webglcontextlost')) }) };
    }
  }
  const lost = [];
  let owner = 'deck A';
  trackGlContexts({ owner: () => owner, onLost: (c) => lost.push(c.eidolariumOwner), proto: Canvas.prototype });
  const a = new Canvas();
  a.getContext('webgl');
  owner = 'deck B';
  const b = new Canvas();
  const gl = b.getContext('webgl2');
  a.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  gl.getExtension('WEBGL_lose_context').loseContext();
  assert.deepEqual(lost, ['deck A']);
  assert.equal(new Canvas().getContext('2d').eidolariumOwner, undefined);
  // The pictures a scene draws from are blank after a reset of the graphics chip.
  const sheet = new Canvas();
  sheet.getContext('2d');
  sheet.getContext('2d');
  sheet.dispatchEvent(new Event('contextrestored'));
  owner = null;
  const other = new Canvas();
  other.getContext('2d');
  other.dispatchEvent(new Event('contextrestored'));
  assert.deepEqual(lost, ['deck A', 'deck B']);
});

test('graphics chip preference is added to new WebGL contexts only', () => {
  const seen = [];
  const proto = {
    getContext(type, options) {
      seen.push([type, options]);
      return type === '2d' ? {} : { getExtension: () => null };
    },
    addEventListener() {},
  };
  trackGlContexts({ owner: () => null, onLost() {}, power: 'low-power', proto });
  const canvas = Object.create(proto);
  canvas.addEventListener = () => {};
  canvas.getContext('webgl2', { alpha: false });
  Object.create(proto).getContext('2d');
  assert.deepEqual(seen[0], ['webgl2', { alpha: false, powerPreference: 'low-power' }]);
  assert.deepEqual(seen[1], ['2d', undefined]);
});

test('GL tracking counts contexts in use and reports a refused one', () => {
  const missing = [];
  let refuse = false;
  const proto = {
    getContext() {
      return refuse ? null : { lost: false, isContextLost() { return this.lost; }, getExtension: () => null };
    },
    addEventListener() {},
  };
  const tracker = trackGlContexts({ owner: () => null, onLost() {}, onMissing: (type) => missing.push(type), proto });
  const first = Object.create(proto).getContext('webgl2');
  const second = Object.create(proto).getContext('webgl');
  assert.equal(tracker.live(), 2);
  first.lost = true;
  assert.equal(tracker.live(), 1);
  assert.equal(second.lost, false);
  refuse = true;
  assert.equal(Object.create(proto).getContext('webgl2'), null);
  assert.deepEqual(missing, ['webgl2']);
});

test('the graphics check names the first thing to fix', () => {
  assert.equal(graphicsProblem('No WebGL'), 'missing');
  assert.equal(graphicsProblem('Google, Vulkan 1.3.0 (SwiftShader Device (Subzero))'), 'software');
  assert.equal(graphicsProblem('Microsoft, Microsoft Basic Render Driver Direct3D11'), 'software');
  assert.equal(graphicsProblem('NVIDIA, NVIDIA GeForce RTX 4080 SUPER Direct3D11', false), 'insecure');
  assert.equal(graphicsProblem('NVIDIA, NVIDIA GeForce RTX 4080 SUPER Direct3D11'), '');
});
