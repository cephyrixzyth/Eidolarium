// Cells & Grain: each of the four forms compiles, draws and moves.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(new URL('guide.html', base).href);
    const results = await page.evaluate(async () => {
      const { BANKS } = await import('./preset-catalog.js');
      const { buildPresetModel } = await import('./preset-recipe.js');
      const { prepareArtwork, createArtworkPlayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const bank = BANKS.find((b) => b.slug === 'cells-and-grain');
      const out = [];
      for (const index of [0, 8, 16, 24]) {
        const model = await buildPresetModel(bank, index);
        const c = document.createElement('canvas');
        c.width = 192;
        c.height = 108;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        const player = createArtworkPlayer(c, await prepareArtwork(model, new Map()));
        const audio = { bass: 0.5, mid: 0.3, treble: 0.2, level: 0.5 };
        player.renderAt(0, DEFAULTS, audio);
        const a = ctx.getImageData(0, 0, c.width, c.height).data;
        player.renderAt(1.5, DEFAULTS, audio);
        const b = ctx.getImageData(0, 0, c.width, c.height).data;
        let moving = 0,
          lit = 0;
        for (let i = 0; i < a.length; i += 4) {
          if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 12) moving++;
          if (b[i] + b[i + 1] + b[i + 2] > 60) lit++;
        }
        player.dispose?.();
        out.push({ name: model.name || index, form: model.layers[0].settings.values.form, moving, lit });
      }
      return out;
    });
    console.log(JSON.stringify(results));
    assert.deepEqual(results.map((r) => r.form), [0, 1, 2, 3]);
    for (const r of results) {
      assert.ok(r.lit > 500, 'form ' + r.form + ' is nearly black (' + r.lit + ' lit pixels)');
      assert.ok(r.moving > 100, 'form ' + r.form + ' changed only ' + r.moving + ' pixels');
    }
    assert.deepEqual(errors, []);
    console.log('cells-grain smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
