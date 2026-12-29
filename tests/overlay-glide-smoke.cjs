// Overlays that glide between cues: two cues keep a logo in two places, and taking
// the second lets it travel across the picture. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#overlays-panel');
    await panel.locator('#overlay-kind').selectOption('image');
    await panel.locator('#overlay-add').click();
    await panel.locator('.overlay-edit input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#ff0000"/></svg>') });
    await panel.locator('.overlay-images img').waitFor();
    await panel.getByRole('button', { name: 'Logo or flyers on screen' }).click();
    const across = panel.locator('.overlay-edit label').filter({ hasText: 'Across' }).locator('input');
    const place = async (v) => {
      await across.fill(String(v));
      await across.press('Tab');
    };
    const page = (name) => p.evaluate((h) => (location.hash = h), name);
    const keep = async (i) => {
      await page('cues');
      await p.waitForSelector('#cues-page:not([hidden])');
      const row = p.locator('#cue-list .cue-row').nth(i);
      if ((await row.locator('.cue-opts-toggle').getAttribute('aria-expanded')) !== 'true') await row.locator('.cue-opts-toggle').click();
      await p.getByRole('button', { name: `Cue ${i + 1}: keep the overlays as they are now` }).click();
      return p.locator('.cue-places').nth(i);
    };
    // Where the red logo is, as a fraction of the picture's width.
    const red = () =>
      p.evaluate(() => {
        const c = document.getElementById('program'),
          d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let [n, x] = [0, 0];
        for (let i = 0; i < d.length; i += 16) if (d[i] > 235 && d[i + 1] < 20 && d[i + 2] < 20) (n++, (x += (i / 4) % c.width));
        return n > 20 ? x / n / c.width : null;
      });
    while ((await p.locator('#cue-list .cue-row').count()) < 2) {
      await page('cues');
      await p.click('#add-cue');
    }
    await page('stage');
    await place(10);
    await keep(0);
    await page('stage');
    await place(90);
    const second = await keep(1);
    await second.getByRole('spinbutton').fill('3');
    await second.getByRole('spinbutton').press('Tab');
    await second.getByRole('combobox').selectOption('linear');
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '.png' });
    // Back to the first place at once, then off to the second.
    const first = p.locator('.cue-places').first();
    await first.getByRole('spinbutton').fill('0');
    await first.getByRole('spinbutton').press('Tab');
    await first.getByRole('button', { name: 'try it' }).click();
    await page('stage');
    const until = async (check, what) => {
      for (let i = 0; i < 100; i++) {
        if (await check()) return;
        await p.waitForTimeout(60);
      }
      assert.fail(what + ' ' + (await red()));
    };
    await until(async () => { const x = await red(); return x !== null && x < 0.25; }, 'it stands left');
    const go = (cue) => p.evaluate((c) => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify(c) }), { type: 'cue', index: cue });
    await go(1);
    await until(async () => { const x = await red(); return x > 0.3 && x < 0.7; }, 'it is on its way');
    await until(async () => (await red()) > 0.75, 'it arrives right');
    assert.deepEqual(errors, []);
    console.log('PASS: an overlay glides from its place in one cue to its place in the next');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
