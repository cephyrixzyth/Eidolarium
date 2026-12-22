const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const origin = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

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
      // Squeeze cancels a pad drag, then squeeze on the panel carries it 0.5 m right.
      window.xrTestEdit = () => {
        const session = window.xrTestSession;
        const gl = session.state.baseLayer.gl;
        const red = (x, y) => {
          const pixel = new Uint8Array(4);
          gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          return pixel[0] > 200 && pixel[1] < 50;
        };
        const send = (type) => session.dispatchEvent(Object.assign(new Event(type), { inputSource: source, frame }));
        macros[0] = 0.2;
        macros[1] = 0.3;
        ray[12] = ray[13] = 0;
        send('selectstart');
        const dragged = [...macros];
        send('squeezestart');
        const cancelled = [...macros];
        send('squeezeend');
        send('selectend');
        session.tick(0, frame);
        const before = [red(15, 75), red(297, 75)];
        send('squeezestart');
        ray[12] = 0.5;
        session.tick(0, frame);
        const after = [red(15, 75), red(297, 75)];
        send('squeezeend');
        ray[12] = 0;
        session.tick(0, frame);
        const settled = red(15, 75);
        return { dragged, cancelled, before, after, settled };
      };
      // The control panel: arm a cue, take it, drag it to a new place, and move
      // a slider then squeeze to cancel it. Rays aim straight at panel points.
      const { homeControls, panelPoint } = await import('./xr-stage.js');
      const { CONTROLS_HALF_HEIGHT, CONTROLS_HALF_WIDTH, CONTROLS_SIZE } = await import('./xr-controls.js');
      const units = CONTROLS_SIZE[1] / 60;
      const show = { names: ['Intro', 'Verse', 'Drop', 'Outro'], live: -1, taken: [], moves: [], params: [0.4, 0.5, 0.6, 0.7] };
      const cueApi = {
        list: () => show.names.slice(),
        live: () => show.live,
        take: (i) => { show.taken.push(i); show.live = i; },
        move: (from, to) => {
          show.moves.push([from, to]);
          const [name] = show.names.splice(from, 1);
          show.names.splice(to, 0, name);
        },
        params: () => show.params.map((value, i) => ({ label: 'P' + i, value, text: Math.round(value * 100) + '%' })),
        setParam: (i, value) => { show.params[i] = value; },
      };
      window.xrTestControls = () => {
        const session = window.xrTestSession;
        const gl = session.state.baseLayer.gl;
        const aim = (u, rowUnits) => {
          const p = panelPoint(homeControls(), CONTROLS_HALF_WIDTH, CONTROLS_HALF_HEIGHT, [u, 1 - rowUnits / units]);
          ray[12] = p[0];
          ray[13] = p[1];
          ray[14] = p[2] + 1;
        };
        const send = (type) => session.dispatchEvent(Object.assign(new Event(type), { inputSource: source, frame }));
        const tap = () => { send('selectstart'); session.tick(0, frame); send('selectend'); };
        aim(0.5, 1 + 1.5);
        tap();
        aim(0.9, 0.5);
        tap();
        const taken = show.taken.slice();
        aim(0.5, 1 + 0.5);
        send('selectstart');
        aim(0.5, 1 + 2.5);
        session.tick(0, frame);
        send('selectend');
        const order = show.names.slice();
        aim(0.94, 1 + 6 + 0.7 + 1.5);
        send('selectstart');
        session.tick(0, frame);
        const dragged = show.params[1];
        send('squeezestart');
        send('squeezeend');
        send('selectend');
        const cancelled = show.params[1];
        // Carry the control panel to the middle of the view and read its colour.
        aim(0.5, units / 2);
        send('squeezestart');
        ray[12] = ray[13] = 0;
        ray[14] = -1.2;
        session.tick(0, frame);
        send('squeezeend');
        const pixel = new Uint8Array(4);
        gl.readPixels(110, 100, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        ray[14] = 0;
        return { taken, order, moves: show.moves.slice(), dragged, cancelled, pixel: [...pixel] };
      };
      await mountXrStage(host, { getCanvas: () => canvas, setMacro: (i, value) => { macros[i] = value; },
        getMacro: (i) => macros[i] ?? 0, cues: cueApi,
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
      const edit = await page.evaluate(() => window.xrTestEdit());
      assert.equal(edit.dragged[0], 0.5, 'select on the panel centre moves the macros');
      assert.ok(Math.abs(edit.dragged[1] - 0.425287) < 0.001);
      assert.deepEqual(edit.cancelled, [0.2, 0.3], 'squeeze during the drag restores the macros');
      assert.deepEqual(edit.before, [true, false], 'the panel starts centred');
      assert.deepEqual(edit.after, [false, true], 'a squeeze grab carries the panel right');
      assert.equal(edit.settled, false, 'the panel stays where it was put down');
      if (name === 'VR') {
        const controls = await page.evaluate(() => window.xrTestControls());
        assert.deepEqual(controls.taken, [1], 'pointing arms cue 2 and Take fires it');
        assert.deepEqual(controls.moves, [[0, 2]], 'a select drag moves cue 1 to row 3');
        assert.deepEqual(controls.order, ['Verse', 'Drop', 'Intro', 'Outro']);
        assert.equal(controls.dragged, 1, 'the slider follows the ray');
        assert.equal(controls.cancelled, 0.5, 'squeeze restores the slider');
        assert.ok(controls.pixel[0] < 60 && controls.pixel[2] > controls.pixel[0], 'the carried control panel is drawn: ' + controls.pixel);
      }
      await exit.click();
      await page.getByRole('button', { name: 'Enter ' + name }).waitFor();
    }
    console.log('Simulated VR and AR sessions rendered the live frame, mapped a controller ray, cancelled a pad drag, moved the panel, and drove the cue strip and sliders.');
  } finally {
    await browser.close();
  }
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
