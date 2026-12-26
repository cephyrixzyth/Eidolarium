// Clip layers on the live stage: fill a slot, play it over the scene, stop it,
// start one on the next beat, and keep the grid in the saved show.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#clip-panel');
    await panel.waitFor();

    // Fill layer 1, slot 1 from the file picker.
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]').click();
    await (await chooser).setFiles({
      name: 'magenta.webm',
      mimeType: 'video/webm',
      buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-magenta.webm')),
    });
    const slot = panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]:not(.empty)');
    await slot.waitFor();
    assert.match(await slot.getAttribute('aria-label'), /magenta\.webm/);

    // Normal blend at full opacity: the program shows the clip.
    await panel.locator('select[aria-label="Layer 1 blend"]').selectOption('source-over');
    const centre = () =>
      p.evaluate(() => {
        const c = document.getElementById('program');
        return [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data];
      });
    await slot.click();
    await panel.locator('.clip-trigger.playing').waitFor();
    await p.waitForFunction(() => {
      const c = document.getElementById('program');
      const [r, g, b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return r > 220 && g < 40 && b > 220;
    });

    // Half opacity mixes the clip with the scene.
    await panel.locator('input[aria-label="Layer 1 opacity"]').fill('0.5');
    await p.waitForFunction(() => {
      const c = document.getElementById('program');
      const [r, g, b] = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
      return !(r > 220 && g < 40 && b > 220);
    });

    // Tapping the playing clip stops it.
    await panel.locator('.clip-trigger.playing').click();
    await p.waitForFunction(() => !document.querySelector('.clip-trigger.playing, .clip-trigger.waiting'));
    const after = await centre();
    assert.ok(!(after[0] > 220 && after[1] < 40 && after[2] > 220), 'the clip is gone: ' + after);

    // On the next bar at a slow tempo the clip waits before it starts.
    await panel.locator('#clip-launch').selectOption('bar');
    await p.evaluate(() => {
      for (let i = 0; i < 2; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true }));
    });
    await slot.click();
    await panel.locator('.clip-trigger.waiting, .clip-trigger.playing').first().waitFor();
    await panel.locator('.clip-trigger.playing').waitFor({ timeout: 15000 });
    await panel.locator('#clip-stop-all').click();
    await p.waitForFunction(() => !document.querySelector('.clip-trigger.playing'));

    // The grid is part of the show and survives a reload.
    await p.waitForTimeout(800);
    await p.reload();
    await waitForStudio(p);
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]:not(.empty)').waitFor();
    assert.equal(await panel.locator('#clip-launch').inputValue(), 'bar');
    assert.equal(await panel.locator('input[aria-label="Layer 1 opacity"]').inputValue(), '0.5');
    assert.equal(await panel.locator('.clip-trigger.playing').count(), 0, 'playing clips are not saved');

    // OSC and REST reach the clips too (counting from 0 over REST).
    const command = (body) =>
      fetch(url + 'api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' },
        body: JSON.stringify(body),
      });
    await panel.locator('#clip-launch').selectOption('now');
    assert.equal((await command({ type: 'clip', layer: 0, slot: 0 })).status, 200);
    await panel.locator('.clip-trigger.playing').waitFor();
    assert.equal((await command({ type: 'clip', layer: null, slot: null })).status, 200);
    await p.waitForFunction(() => !document.querySelector('.clip-trigger.playing'));
    // Column launch: the button and REST start slot 1 on every layer that has it.
    assert.equal(await panel.locator('#clip-column-2').isDisabled(), true, 'an empty column cannot launch');
    await panel.locator('#clip-column-1').click();
    await panel.locator('.clip-trigger.playing').waitFor();
    assert.equal((await command({ type: 'clip', layer: null, slot: null })).status, 200);
    await p.waitForFunction(() => !document.querySelector('.clip-trigger.playing'));
    assert.equal((await command({ type: 'clip', column: 0 })).status, 200);
    await panel.locator('.clip-trigger.playing').waitFor();
    assert.equal((await command({ type: 'clip', layer: null, slot: null })).status, 200);
    await p.waitForFunction(() => !document.querySelector('.clip-trigger.playing'));

    // Learn maps a key to the slot: the key starts and stops the clip.
    await p.locator('#learn-toggle').click();
    await panel.locator('#clip-1-1').click();
    await p.keyboard.press('KeyJ');
    await p.locator('#learn-toggle').click();
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('KeyJ');
    await panel.locator('#clip-1-1.playing').waitFor();
    await p.keyboard.press('KeyJ');
    await p.waitForFunction(() => !document.querySelector('.clip-trigger.playing'));
    // A learned key on an empty slot only says so; it never opens the file picker.
    await p.locator('#learn-toggle').click();
    await panel.locator('#clip-2-1').click();
    await p.keyboard.press('KeyU');
    await p.locator('#learn-toggle').click();
    let picker = false;
    p.once('filechooser', () => (picker = true));
    await p.keyboard.press('KeyU');
    await p.locator('#notice', { hasText: 'Layer 2, slot 1 is empty' }).waitFor();
    assert.equal(picker, false);

    // Clip inspector: Normal trigger restarts instead of stopping; settings are saved.
    await panel.locator('#clip-edit-1-1').click();
    await panel.locator('#clip-inspector').waitFor();
    await panel.locator('#clip-opt-trigger').selectOption('normal');
    await panel.locator('#clip-opt-fit').selectOption('fit');
    await panel.locator('#clip-opt-speed').fill('1.5');
    await panel.locator('#clip-opt-speed').press('Enter');
    await panel.locator('#clip-opt-from').selectOption('resume');
    await panel.locator('#clip-opt-beats').fill('8');
    await panel.locator('#clip-opt-beats').press('Enter');
    await p.waitForFunction(() => document.getElementById('clip-opt-speed').disabled);
    await panel.locator('#clip-opt-beats').fill('0');
    await panel.locator('#clip-opt-beats').press('Enter');
    await panel.locator('#clip-1-1').click();
    await panel.locator('#clip-1-1.playing').waitFor();
    await p.waitForFunction(() => /\d+:\d/.test(document.getElementById('clip-time')?.textContent || ''));
    await panel.locator('#clip-1-1').click();
    await p.waitForTimeout(300);
    assert.equal(await panel.locator('#clip-1-1.playing, #clip-1-1.waiting').count(), 1, 'a Normal clip restarts');
    await panel.locator('#clip-stop-all').click();
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.clipGrid?.layers[0].slots[0]?.opts?.fit === 'fit');
    const opts = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).clipGrid.layers[0].slots[0].opts);
    assert.deepEqual(opts, { trigger: 'normal', speed: 1.5, from: 'resume', fit: 'fit' });

    // Picture-in-picture: a quarter-size box in the top left corner.
    await panel.locator('input[aria-label="Layer 1 opacity"]').fill('1');
    await panel.locator('#clip-opt-fit').selectOption('stretch');
    await panel.locator('#clip-opt-size').fill('25');
    await panel.locator('#clip-opt-size').press('Enter');
    await panel.locator('#clip-opt-place').selectOption('tl');
    await panel.locator('#clip-1-1').click();
    await p.waitForFunction(() => {
      const c = document.getElementById('program');
      const g = c.getContext('2d');
      const at = (x, y) => [...g.getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data];
      const magenta = ([r, gg, b]) => r > 220 && gg < 40 && b > 220;
      return magenta(at(0.15, 0.15)) && !magenta(at(0.5, 0.5)) && !magenta(at(0.85, 0.85));
    });
    await panel.locator('#clip-stop-all').click();
    await panel.locator('#clip-opt-size').fill('100');
    await panel.locator('#clip-opt-size').press('Enter');
    await panel.locator('#clip-opt-fit').selectOption('fit');

        // Preflight names a clip that is missing on this computer, and Relink restores it.
    await p.evaluate(async () => {
      const hash = document.querySelector('#clip-1-1').closest('.clip-slot') && null;
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('eidolarium-local-media');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('clips', 'readwrite');
        tx.objectStore('clips').clear();
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return hash;
    });
    await p.locator('details:has(#show-preflight-check) > summary').click();
    await p.locator('#show-preflight-check').click();
    const missing = p.locator('#show-preflight-result li[data-state="attention"]', { hasText: 'magenta.webm (clip layer 1, slot 1)' });
    await missing.waitFor();
    const relinkChooser = p.waitForEvent('filechooser');
    await missing.getByRole('button', { name: 'Relink magenta.webm' }).click();
    await (await relinkChooser).setFiles({
      name: 'magenta.webm',
      mimeType: 'video/webm',
      buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-magenta.webm')),
    });
    await p.locator('#show-preflight-result li[data-state="ready"]', { hasText: 'referenced clip(s) are available' }).waitFor();

    // Removing the clip empties the slot.
    await panel.locator('.clip-slot').first().hover();
    await panel.locator('.clip-remove').first().click();
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"].empty').waitFor();

    // The grid grows by a layer and a column, and shrinks back.
    const size = p.locator('#clip-grid-size');
    await size.selectOption('add-layer');
    await size.selectOption('add-column');
    await panel.locator('#clip-4-9').waitFor();
    assert.equal(await panel.locator('.clip-row').count(), 4);
    assert.match(await size.locator('option').first().textContent(), /4 layers × 9 columns/);
    await size.selectOption('remove-column');
    await size.selectOption('remove-layer');
    assert.equal(await panel.locator('.clip-row').count(), 3);
    assert.equal(await panel.locator('#clip-3-9').count(), 0);
    assert.deepEqual(errors, []);
    console.log('clip-layers-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
