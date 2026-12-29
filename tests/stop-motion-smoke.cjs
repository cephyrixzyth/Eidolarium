// Stop motion and time-lapse in the Clip layers panel: pictures from a camera, one taken
// out again, kept over a restart, a time-lapse, and the clip in the next empty slot.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const box = p.locator('#clip-panel .takes'),
      button = (name) => box.getByRole('button', { name, exact: true }),
      says = (text) => p.waitForFunction((t) => document.querySelector('#clip-panel .takes-state').textContent.startsWith(t), text);
    await box.locator('summary').click();
    await says('0 pictures');
    assert.equal(await box.getByLabel('Last picture shows through').inputValue(), '0.4');
    assert.equal(await button('Take a picture').isDisabled(), true, 'no camera yet');
    await button('Turn on the camera').click();
    await p.waitForFunction(() => {
      const c = document.querySelector('#clip-panel .takes-view');
      return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].some((v, i) => i < 3 && v > 20);
    });
    for (let i = 1; i <= 3; i++) {
      await button('Take a picture').click();
      await says(i === 1 ? '1 picture ' : i + ' pictures');
    }
    await button('Remove picture 2').click();
    await says('2 pictures');
    if (process.env.SHOT) await box.screenshot({ path: process.env.SHOT + '-takes.png' });

    // After a restart the pictures are still there.
    await p.reload();
    await waitForStudio(p);
    await box.locator('summary').click();
    await says('2 pictures');
    await button('Turn on the camera').click();
    await box.getByLabel('A picture every (s)').fill('1');
    await box.locator('fieldset').getByLabel('Pictures', { exact: true }).fill('3');
    assert.match(await box.locator('.takes-plan').textContent(), /Takes 2 s, plays for 0\.3 s\./);
    await p.waitForTimeout(300);
    await button('Start the time-lapse').click();
    // It goes on with the panel closed.
    await box.locator('summary').click();
    await p.waitForTimeout(2800);
    await box.locator('summary').click();
    await says('5 pictures');
    await button('Start the time-lapse').waitFor();

    await box.getByLabel('And back again').check();
    await box.getByLabel('Pictures per second').fill('4');
    await button('Make the clip').click();
    const slot = p.locator('#clip-panel .clip-trigger[data-layer="0"][data-slot="0"]:not(.empty)');
    await slot.waitFor();
    assert.match(await slot.getAttribute('aria-label'), /Stop motion\.webm/);
    // Five pictures and three back, four a second.
    const seconds = await p.evaluate(async () => {
      const db = await new Promise((r) => (indexedDB.open('eidolarium-local-media').onsuccess = (e) => r(e.target.result)));
      const found = [];
      for (const name of db.objectStoreNames) found.push(...(await new Promise((r) => (db.transaction(name).objectStore(name).getAll().onsuccess = (e) => r(e.target.result)))));
      const blob = found.map((x) => x?.blob || x).find((x) => x instanceof Blob);
      const v = document.createElement('video');
      v.src = URL.createObjectURL(blob);
      await new Promise((r) => (v.onloadedmetadata = r));
      return v.duration;
    });
    assert.ok(Math.abs(seconds - 2) < 0.1, 'the clip lasts ' + seconds + ' s');
    await button('Start again').click();
    await button('Remove all pictures?').click();
    await says('0 pictures');
    assert.deepEqual(errors, []);
    console.log('stop-motion-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
