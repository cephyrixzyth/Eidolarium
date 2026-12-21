// A Shadertoy JSON export with two buffers runs as an ISF multipass shader: each
// buffer keeps its last frame, later passes read earlier ones, buffers hold values
// above 1, and passes may reuse helper names.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const pg = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const errors = [];
    pg.on('pageerror', (e) => errors.push(e.message));
    await pg.goto(new URL('output.html', url).href);
    const { multipass } = await import('./fixtures/shadertoy-multipass.mjs');
    const seen = await pg.evaluate(async (exported) => {
      const { shaderLab } = await import('./shader-lab.js');
      const { fromShadertoy } = await import('./shadertoy-import.js');
      const output = document.createElement('canvas');
      output.width = output.height = 32;
      const player = shaderLab.createPlayer(output, shaderLab.validate({ source: fromShadertoy(exported), values: {} }));
      const controls = { scale: 0.5, motion: 0.5, intensity: 0.5, hue: 0 };
      const px = () => [...output.getContext('2d').getImageData(16, 16, 1, 1).data];
      const reds = [];
      for (let i = 0; i < 3; i++) {
        player.render(i / 30, controls, {});
        reds.push(px()[0]);
      }
      const green = px()[1];
      player.clearHistory();
      player.render(3 / 30, controls, {});
      const afterClear = px()[0];
      player.dispose();
      return { reds, green, afterClear };
    }, JSON.stringify(multipass));
    // Buffer A adds 0.25 a frame to its own last frame; Buffer B halves it; the image shows B.
    const expected = [0.125, 0.25, 0.375].map((v) => Math.round(v * 255));
    seen.reds.forEach((r, i) => assert.ok(Math.abs(r - expected[i]) <= 3, JSON.stringify(seen)));
    assert.equal(seen.green, 255, 'Buffer A keeps 2.5, so the image reads 2.5 - 1.5 = 1: ' + JSON.stringify(seen));
    assert.ok(Math.abs(seen.afterClear - 32) <= 3, 'clearing history restarts the buffers: ' + JSON.stringify(seen));

    // Importing the export from the scene library makes a shader scene and opens the report.
    const studio = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    studio.on('pageerror', (e) => errors.push(e.message));
    await studio.goto(url + '#stage');
    await waitForStudio(studio);
    await studio.setInputFiles('#preset-file', {
      name: 'counter-trail.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(multipass)),
    });
    const dialog = studio.locator('#import-report');
    await dialog.waitFor();
    assert.match(await dialog.textContent(), /Counter trail/);
    assert.match(await dialog.locator('[data-section="kept"]').textContent(), /Buffer A, Buffer B, Image/);
    await dialog.locator('button', { hasText: 'Close' }).click();
    assert.equal(await studio.textContent('#scene-name'), 'Counter trail');
    assert.deepEqual(errors, []);
    console.log('shadertoy-multipass-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
