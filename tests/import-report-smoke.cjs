// Importing a preset from another tool shows what came through.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

const flame =
  '<flame name="Borrowed spiral" size="640 480" center="0 0" scale="200" quality="50" vibrancy="1">' +
  '<xform weight="1" color="0" linear="1" coefs="1 0 0 1 0 0"/>' +
  '<xform weight="1" color="1" spherical="1" coefs="0.5 0 0 0.5 0.2 0"/>' +
  '<palette count="2" format="RGB">ff8800 0088ff</palette></flame>';

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.setInputFiles('#preset-file', { name: 'borrowed-spiral.flame', mimeType: 'application/xml', buffer: Buffer.from(flame) });
    const dialog = p.locator('#import-report');
    await dialog.waitFor();
    assert.match(await dialog.textContent(), /Import report: borrowed-spiral/);
    assert.match(await dialog.locator('[data-section="kept"]').textContent(), /2 transforms/);
    assert.match(await dialog.locator('[data-section="changed"]').textContent(), /quality/);
    assert.match(await dialog.locator('[data-section="dropped"]').textContent(), /vibrancy/);
    assert.match(await p.textContent('#notice'), /Imported borrowed-spiral\. 1 change, 1 setting group not used\./);
    await dialog.locator('button', { hasText: 'Close' }).click();
    assert.equal(await dialog.isVisible(), false);
    assert.equal(await p.textContent('#scene-name'), 'borrowed-spiral');
    assert.deepEqual(errors, []);
    console.log('import-report-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
