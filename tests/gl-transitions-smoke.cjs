// GL Transitions and luma wipes draw, and the cue menu lists them.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const result = await p.evaluate(async () => {
      const { drawTransition } = await import('/transitions.js');
      const { createGlTransitions } = await import('/gl-transition.js');
      await createGlTransitions().prepare('gl:Fade'); // warm the shared library load
      const solid = (fill) => {
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 32;
        const x = c.getContext('2d');
        if (typeof fill === 'string') {
          x.fillStyle = fill;
          x.fillRect(0, 0, 64, 32);
        } else fill(x);
        return c;
      };
      const red = solid('#ff0000');
      const blue = solid('#0000ff');
      // The incoming look: dark on the left, white on the right.
      const ramp = solid((x) => {
        const g = x.createLinearGradient(0, 0, 64, 0);
        g.addColorStop(0, '#000');
        g.addColorStop(1, '#fff');
        x.fillStyle = g;
        x.fillRect(0, 0, 64, 32);
      });
      const out = document.createElement('canvas');
      out.width = 64;
      out.height = 32;
      const brush = out.getContext('2d');
      const px = (x, y) => [...brush.getImageData(x, y, 1, 1).data.slice(0, 3)];
      const frames = {};
      for (let i = 0; i < 3; i++) drawTransition(brush, red, blue, 0.5, 'gl:Fade', 'linear', 64, 32);
      frames.fade = px(32, 16);
      drawTransition(brush, red, ramp, 0.5, 'luma-in', 'linear', 64, 32);
      frames.lumaDark = px(2, 16);
      frames.lumaBright = px(61, 16);
      drawTransition(brush, red, blue, 0.5, 'gl:Cube', 'linear', 64, 32);
      for (let i = 0; i < 20 && px(32, 16).join() === frames.fade.join(); i++) {
        await new Promise((r) => setTimeout(r, 50));
        drawTransition(brush, red, blue, 0.5, 'gl:Cube', 'linear', 64, 32);
      }
      frames.cube = px(32, 16);
      return frames;
    });
    // Fade: half red, half blue.
    assert.ok(Math.abs(result.fade[0] - 128) < 10 && Math.abs(result.fade[2] - 128) < 10, 'gl:Fade mixes: ' + result.fade);
    // Luma wipe half way: the bright side already shows the new look, the dark side is still red.
    assert.ok(result.lumaDark[0] > 200, 'dark side still the old look: ' + result.lumaDark);
    assert.ok(result.lumaBright[0] > 200 && result.lumaBright[2] > 200, 'bright side is the new look: ' + result.lumaBright);
    // The cue menu gains the GL group when opened.
    await p.evaluate(() => (location.hash = '#cues'));
    const gear = p.locator('.cue-opts-toggle').first();
    assert.ok(await gear.count(), "the default show has cues");
    {
      await gear.click();
      const menu = p.locator('select:has(option[value="luma-in"])').first();
      await menu.focus();
      const count = await menu.locator('option[value^="gl:"]').count();
      assert.ok(count > 400, 'GL transitions listed: ' + count);
      await menu.selectOption('gl:Cube');
    }
    assert.deepEqual(errors, []);
    console.log('gl transitions smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
