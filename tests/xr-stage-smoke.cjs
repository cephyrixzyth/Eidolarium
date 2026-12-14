const assert = require('node:assert/strict');
const { chromium } = require(process.env.PRISM_PLAYWRIGHT || 'playwright');
const origin = process.env.PRISM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.goto(new URL('guide.html', origin).href);
    await page.evaluate(async () => {
      const { mountXrStage } = await import('./xr-stage.js');
      const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
      const projection = identity.slice();
      projection[10] = -0.3;
      const source = { targetRaySpace: {} };
      const ray = identity.slice();
      const frame = {
        getPose: () => ({ transform: { matrix: ray } }),
        getViewerPose: () => ({ views: [{ projectionMatrix: projection, transform: { inverse: { matrix: identity } } }] }),
      };
      class Session extends EventTarget {
        inputSources = [source];
        requestReferenceSpace() { return Promise.resolve({}); }
        updateRenderState(state) { this.state = state; }
        requestAnimationFrame(callback) { this.tick = callback; }
        end() { this.dispatchEvent(new Event('end')); return Promise.resolve(); }
      }
      Object.defineProperty(navigator, 'xr', { configurable: true, value: {
        isSessionSupported: async () => true,
        requestSession: async (mode) => (window.xrTestSession = Object.assign(new Session(), { mode })),
      } });
      WebGLRenderingContext.prototype.makeXRCompatible = async () => {};
      window.XRWebGLLayer = class {
        constructor(_session, gl, options) {
          this.gl = gl;
          this.options = options;
          this.framebuffer = null;
        }
        getViewport() {
          return { x: 0, y: 0, width: this.gl.drawingBufferWidth, height: this.gl.drawingBufferHeight };
        }
      };
      const host = document.createElement('section');
      document.body.prepend(host);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 64, 64);
      const macros = [];
      const cues = [];
      window.xrTestRender = () => {
        const session = window.xrTestSession;
        const layer = session.state.baseLayer;
        ray[12] = ray[13] = 0;
        session.dispatchEvent(Object.assign(new Event('selectstart'), { inputSource: source, frame }));
        session.tick(0, frame);
        const pixel = new Uint8Array(4);
        layer.gl.readPixels(140, 70, 1, 1, layer.gl.RGBA, layer.gl.UNSIGNED_BYTE, pixel);
        session.dispatchEvent(Object.assign(new Event('selectend'), { inputSource: source }));
        ray[12] = -0.38;
        ray[13] = -0.97;
        session.dispatchEvent(Object.assign(new Event('selectstart'), { inputSource: source, frame }));
        return { mode: session.mode, alpha: layer.options.alpha, pixel: [...pixel], macros: [...macros], cue: cues.at(-1) };
      };
      await mountXrStage(host, { getCanvas: () => canvas, setMacro: (i, value) => { macros[i] = value; },
        takeCue: (direction) => cues.push(direction), notify: (message) => { throw Error(message); } });
    });
    for (const [name, alpha] of [['VR', false], ['AR', true]]) {
      await page.getByRole('button', { name: 'Enter ' + name }).click();
      const exit = page.getByRole('button', { name: 'Exit ' + name });
      await exit.waitFor();
      const state = await page.evaluate(() => window.xrTestRender());
      assert.equal(state.mode, 'immersive-' + name.toLowerCase());
      assert.equal(state.alpha, alpha);
      assert.ok(state.pixel[0] > 200 && state.pixel[1] < 50, 'the XR panel renders the program texture');
      assert.equal(state.macros[0], 0.5);
      assert.ok(Math.abs(state.macros[1] - 0.425287) < 0.001);
      assert.equal(state.cue, 1);
      await exit.click();
      await page.getByRole('button', { name: 'Enter ' + name }).waitFor();
    }
    console.log('Simulated VR and AR sessions rendered the live frame and mapped a controller ray.');
  } finally {
    await browser.close();
  }
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
