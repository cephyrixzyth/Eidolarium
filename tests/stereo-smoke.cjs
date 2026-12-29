// 3D pictures: one eye, coloured glasses and 3D screens in a Media layer, and a headset
// that shows each eye its own half, on the panel and all around.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.goto(new URL('guide.html', url).href);
    const seen = await page.evaluate(async () => {
      const { mediaLab: lab } = await import('./media-lab.js');
      // The left eye sees white over red, the right eye white over blue; squeezed.
      const pack = (packing) => {
        const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }),
          g = c.getContext('2d');
        ['#ff0000', '#0000ff'].forEach((ink, n) => {
          const [x, y, w, h] = packing.startsWith('sbs') ? [n * 32, 0, 32, 64] : [0, n * 32, 64, 32];
          g.fillStyle = '#ffffff';
          g.fillRect(x, y, w, h);
          g.fillStyle = ink;
          g.fillRect(x, y + h / 2, w, h / 2);
        });
        return { name: 'eyes.png', data: c.toDataURL('image/png'), width: 64, height: 64 };
      };
      const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const letter = (x, y) => {
        const [r, g, b, a] = ctx.getImageData(x, y, 1, 1).data;
        return a < 200 ? '.' : { 'true,true,true': 'w', 'true,false,false': 'r', 'false,false,true': 'b', 'false,true,true': 'c', 'true,false,true': 'm', 'false,false,false': 'k' }[[r > 128, g > 128, b > 128]] || '?';
      };
      const out = {};
      for (const packing of ['sbs-half', 'tb-half'])
        for (const eyes of ['left', 'right', 'anaglyph', 'sbs', 'tb', 'lines']) {
          const image = pack(packing);
          const player = lab.createPlayer(canvas, { ...lab.defaults(), source: 'image', image, packing, eyes });
          const until = performance.now() + 5000;
          do {
            player.render(0);
            await new Promise((r) => requestAnimationFrame(r));
          } while (letter(8, 8) === '.' && performance.now() < until);
          player.render(0);
          // The corners of the layer, and two lines that follow each other.
          out[packing + ' ' + eyes] = [letter(8, 8), letter(56, 8), letter(8, 56), letter(56, 56), letter(20, 48), letter(20, 49)].join('');
          player.dispose();
        }
      return out;
    });
    for (const packing of ['sbs-half', 'tb-half']) {
      assert.equal(seen[packing + ' left'], 'wwrrrr');
      assert.equal(seen[packing + ' right'], 'wwbbbb');
      assert.equal(seen[packing + ' anaglyph'], 'wwmmmm', 'red for the left eye and blue for the right');
      assert.equal(seen[packing + ' sbs'].slice(0, 4), 'wwrb');
      assert.equal(seen[packing + ' tb'].slice(0, 4), 'wwbb');
      assert.equal(seen[packing + ' lines'], 'wwrrrb');
    }

    // A headset with two eyes, each with its own half of the framebuffer.
    const shown = await page.evaluate(async () => {
      const { mountXrStage } = await import('./xr-stage.js');
      const turned = (yaw) => {
        const c = Math.cos(yaw),
          s = Math.sin(yaw);
        return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
      };
      let yaw = 0;
      const projection = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0]);
      const eyes = () => ['left', 'right'].map((eye) => ({ eye, projectionMatrix: projection, transform: { matrix: turned(yaw), inverse: { matrix: turned(-yaw) } } }));
      class Session extends EventTarget {
        inputSources = [];
        requestReferenceSpace() { return Promise.resolve({}); }
        updateRenderState(state) { this.state = state; }
        requestAnimationFrame(callback) { this.tick = callback; }
        end() { this.dispatchEvent(new Event('end')); return Promise.resolve(); }
      }
      let session;
      Object.defineProperty(navigator, 'xr', { configurable: true, value: { isSessionSupported: async (mode) => mode === 'immersive-vr', requestSession: async () => (session = new Session()) } });
      WebGLRenderingContext.prototype.makeXRCompatible = async () => {};
      window.XRWebGLLayer = class {
        framebuffer = null;
        constructor(_s, gl) { this.gl = gl; }
        getViewport({ eye }) { return { x: eye === 'right' ? 150 : 0, y: 0, width: 150, height: 150 }; }
      };
      // Left eye: red ahead, green behind. Right eye: blue ahead, white behind.
      const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }),
        g = canvas.getContext('2d');
      [['#00ff00', '#ff0000'], ['#ffffff', '#0000ff']].forEach(([behind, ahead], n) => {
        g.fillStyle = behind;
        g.fillRect(0, n * 32, 64, 32);
        g.fillStyle = ahead;
        g.fillRect(16, n * 32, 32, 32);
      });
      const host = document.createElement('section');
      document.body.prepend(host);
      const problems = [];
      await mountXrStage(host, { getCanvas: () => canvas, setMacro() {}, getMacro: () => 0, notify: (m) => problems.push(m) });
      host.querySelector('button').click();
      while (!session?.tick) await new Promise((r) => setTimeout(r, 10));
      const choice = host.querySelector('select');
      const look = (view, turn) => {
        choice.value = view;
        choice.dispatchEvent(new Event('change'));
        yaw = turn;
        session.tick(0, { getPose: () => null, getViewerPose: () => ({ views: eyes() }) });
        const gl = session.state.baseLayer.gl;
        return [0, 150].map((x) => {
          const pixel = new Uint8Array(4);
          // High up, above the panel.
          gl.readPixels(x + 75, 140, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          return [...pixel.slice(0, 3)].map((v) => (v > 128 ? 1 : 0)).join('');
        });
      };
      const out = { ahead: look('360-tb', 0), behind: look('360-tb', Math.PI), panel: look('panel-tb', 0), half: look('180', Math.PI), kept: localStorage.getItem('eidolarium.xr-view.v1') };
      return { ...out, problems };
    });
    assert.deepEqual(shown, { ahead: ['100', '001'], behind: ['010', '111'], panel: ['000', '000'], half: ['000', '000'], kept: '180', problems: [] });
    console.log('stereo-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
