// Face effects: the bundled face detector loads in the worker and runs on a
// frame, and each effect draws. Start `python3 launch.py --no-browser` first.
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
    const result = await page.evaluate(async () => {
      const { createOfflineFaceTracker, faceEffect, FACE_EFFECTS } = await import('./face.js');
      // A grey frame with no face in it: the detector must load and answer with none.
      const frame = document.createElement('canvas');
      frame.width = 320;
      frame.height = 240;
      const f = frame.getContext('2d');
      f.fillStyle = '#808080';
      f.fillRect(0, 0, 320, 240);
      const tracker = createOfflineFaceTracker();
      const found = await tracker.update(frame, 0, 0);
      tracker.dispose();
      // Each effect on a known face box changes the pixels inside it (spotlight: outside it).
      const face = [{ x: 0.4, y: 0.3, w: 0.2, h: 0.3 }];
      f.fillStyle = '#ffffff';
      for (let x = 0; x < 320; x += 8) f.fillRect(x, 0, 4, 240);
      const changed = {};
      for (const [effect] of FACE_EFFECTS.slice(1)) {
        const out = document.createElement('canvas');
        faceEffect(out, frame, face, { faceEffect: effect, faceSize: 1.2, fill: '#ff00ff', stroke: '#00ffff', strokeWidth: 0.02 }, {});
        const d = out.getContext('2d').getImageData(0, 0, out.width, out.height).data;
        const s = frame.getContext('2d').getImageData(0, 0, 320, 240).data;
        const at = (x, y) => (y * 320 + x) * 4;
        const diff = (x, y) => Math.abs(d[at(x, y)] - s[at(x, y)]) + Math.abs(d[at(x, y) + 1] - s[at(x, y) + 1]) + Math.abs(d[at(x, y) + 2] - s[at(x, y) + 2]);
        changed[effect] = { inside: diff(160, 108) + diff(162, 108) + diff(150, 120), outside: diff(22, 200) }; // the middle of a grey stripe, away from its edges
      }
      return { found, changed };
    });
    assert.deepEqual(result.found, []);
    const c = result.changed;
    for (const effect of ['blur', 'pixelate', 'cover']) assert.ok(c[effect].inside > 30, effect + ' left the face as it was');
    for (const effect of ['blur', 'pixelate', 'cover', 'ring']) assert.equal(c[effect].outside, 0, effect + ' changed the background');
    assert.ok(c.spotlight.outside > 60, 'spotlight did not darken the background');
    assert.deepEqual(errors, []);
    console.log('face smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
