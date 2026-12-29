// Fluid: each look draws and moves, a hand and movement in the layer below push
// it, going back starts it again, and it comes back after the browser takes the
// graphics away. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { fluidLab, LOOKS } = await import('./fluid-lab.js');
      const { DEFAULTS } = await import('./project.js');
      const W = 192,
        H = 108,
        audio = { bass: 0.5, hit: 0, logSpectrum: new Uint8Array(64).fill(120) };
      const board = () => Object.assign(document.createElement('canvas'), { width: W, height: H });
      const pixels = (c) => c.getContext('2d').getImageData(0, 0, W, H).data;
      // How much light there is over the background, and where its middle is.
      const middle = (c) => {
        const d = pixels(c);
        let sum = 0,
          x = 0;
        for (let i = 0; i < W * H; i++) {
          const v = Math.max(0, d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] - 60);
          sum += v;
          x += v * (i % W);
        }
        return { sum: sum / (W * H), x: x / (sum || 1) / W };
      };
      const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
      const out = { looks: {} };
      for (const look of Object.keys(LOOKS)) {
        const c = board(),
          player = fluidLab.createPlayer(c, fluidLab.validate({ look }), null, {});
        player.render(0, DEFAULTS, audio);
        const a = pixels(c);
        for (let i = 1; i < 10; i++) player.render(i / 30, DEFAULTS, audio);
        out.looks[look] = { light: middle(c).sum, moved: apart(a, pixels(c)) };
        player.dispose();
      }
      const still = { source: 'none', drift: 0, look: 'ink' };
      {
        // The hand draws from left to right.
        const c = board(),
          player = fluidLab.createPlayer(c, fluidLab.validate(still), null, {});
        player.render(0, DEFAULTS, audio);
        out.empty = middle(c).sum;
        for (let i = 1; i < 12; i++) player.render(i / 30, DEFAULTS, audio, { hand: 1, handX: 0.2 + i * 0.02, handY: 0.5 });
        out.hand = middle(c);
        for (let i = 12; i < 40; i++) player.render(i / 30, DEFAULTS, audio, { hand: 0 });
        out.carried = middle(c);
        player.render(0, DEFAULTS, audio);
        out.again = middle(c).sum;
        player.dispose();
      }
      {
        // A white block that moves in the layer below, and one that stands still.
        const go = (speed) => {
          const c = board(),
            below = board(),
            g = below.getContext('2d'),
            player = fluidLab.createPlayer(c, fluidLab.validate({ ...still, below: 1.5 }), null, {});
          for (let i = 0; i < 14; i++) {
            g.fillStyle = '#000';
            g.fillRect(0, 0, W, H);
            g.fillStyle = '#fff';
            g.fillRect(40 + i * speed, 40, 24, 24);
            player.render(i / 30, DEFAULTS, audio, {}, { inputCanvas: below });
          }
          const m = middle(c);
          player.dispose();
          return m;
        };
        out.below = go(4);
        out.standing = go(0).sum;
      }
      {
        // The browser takes the graphics away.
        const made = [],
          real = document.createElement.bind(document);
        document.createElement = (name) => {
          const e = real(name);
          if (name === 'canvas') made.push(e);
          return e;
        };
        const c = board(),
          player = fluidLab.createPlayer(c, fluidLab.validate({}), null, {});
        document.createElement = real;
        player.render(0, DEFAULTS, audio);
        const gl = made.map((m) => m !== c && m.getContext('webgl2')).find(Boolean);
        gl.getExtension('WEBGL_lose_context').loseContext();
        await new Promise((r) => setTimeout(r, 200));
        c.getContext('2d').clearRect(0, 0, W, H);
        player.render(0.1, DEFAULTS, audio);
        out.back = middle(c).sum;
        player.dispose();
      }
      return out;
    });
    console.log(JSON.stringify(seen));
    for (const [look, { light, moved }] of Object.entries(seen.looks)) {
      assert.ok(light > 1, look + ' draws');
      assert.ok(moved > 0.3, look + ' moves');
    }
    assert.ok(seen.empty < 0.1, 'without jets it starts empty');
    assert.ok(seen.hand.sum > 2, 'the hand pours colour');
    assert.ok(seen.carried.x > seen.hand.x + 0.01, 'and what it pushed goes on moving');
    assert.ok(seen.again < 0.1, 'going back starts again');
    assert.ok(seen.below.sum > 2 && seen.standing < 0.1, 'only movement below pours colour');
    assert.ok(seen.back > 1, 'it comes back after the graphics were taken away');
    assert.deepEqual(errors, []);
    console.log('Fluid smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
