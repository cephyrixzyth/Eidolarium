// The panels Time left and Signals sent: a clip and the running cue count down, and a
// cue's MIDI and OSC show with where they went.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const rx = dgram.createSocket('udp4');
  await new Promise((r) => rx.bind(0, '127.0.0.1', r));
  const port = rx.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      window.went = [];
      const out = { id: 'o1', name: 'Pretend desk', send: (bytes) => window.went.push([...bytes]) };
      Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => ({ inputs: new Map(), outputs: new Map([['o1', out]]), addEventListener() {} }) });
    });
    await p.goto(url + '#cues');
    await p.locator('.cue-row').first().waitFor();
    // The first cue lasts long and sends a note and an OSC message.
    const row = p.locator('.cue-row').first();
    await row.locator('input[type=number]').first().fill('200');
    await row.locator('input[type=number]').first().press('Tab');
    await row.locator('.cue-opts-toggle').click();
    for (const [i, text] of ['note 1 60 100', '/desk/go 7 @127.0.0.1:' + port].entries()) {
      const box = row.locator('.cue-send input').nth(i);
      await box.fill(text);
      await box.press('Tab');
    }
    await p.evaluate(() => (location.hash = '#stage'));
    await waitForStudio(p);
    const left = p.locator('#time-left-panel'),
      sent = p.locator('#sent-panel');

    // A clip on the first layer.
    const chooser = p.waitForEvent('filechooser');
    const slot = p.locator('#clip-panel .clip-trigger[data-layer="0"][data-slot="0"]');
    await slot.click();
    await (await chooser).setFiles({ name: 'rgb.webm', mimeType: 'video/webm', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'media-rgb.webm')) });
    await p.locator('#clip-panel .clip-trigger[data-layer="0"][data-slot="0"]:not(.empty)').click();
    const clip = left.locator('li', { hasText: 'rgb.webm' });
    await clip.waitFor();
    assert.match(await clip.innerText(), /then again/i);
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      seen.add(await clip.locator('strong').textContent());
      await p.waitForTimeout(100);
    }
    assert.ok(seen.size > 3, 'the clip counts: ' + [...seen]);
    assert.ok([...seen].every((t) => Number(t) >= 0 && Number(t) <= 2.6), [...seen].join());

    // The cue starts from the top.
    await p.keyboard.press('Home');
    await p.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: '{"type":"cue","index":0}' }));
    await left.locator('li', { hasText: 'Cue 1' }).locator('strong', { hasText: /^3:(20|1\d)$/ }).waitFor();
    await sent.locator('li', { hasText: 'Note 60 (C4) on, velocity 100' }).first().filter({ hasText: 'MIDI to Pretend desk' }).waitFor();
    await sent.locator('li', { hasText: '/desk/go 7' }).first().filter({ hasText: 'OSC to 127.0.0.1:' + port }).waitFor();
    assert.ok((await p.evaluate(() => window.went.length)) > 0, 'the note itself still went out');
    if (process.env.SHOT) {
      await left.scrollIntoViewIfNeeded();
      await p.screenshot({ path: process.env.SHOT + '-left.png' });
    }
    await sent.locator('#sent-way').selectOption('OSC');
    assert.equal(await sent.locator('li', { hasText: 'Note 60' }).count(), 0);
    await sent.locator('#sent-clear').click();
    await sent.locator('.notes-empty').waitFor();
    assert.deepEqual(errors, []);
    console.log('time-left-smoke: ok');
  } finally {
    await browser.close();
    rx.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
