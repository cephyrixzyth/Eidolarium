// Show control: a cue sends OSC when taken, a follow action jumps back, the
// rehearsal log lists the takes, and Lock show stops edits.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { chromium } = require(process.env.PRISM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.PRISM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const rx = dgram.createSocket('udp4');
  const received = [];
  rx.on('message', (m) => received.push(m.toString('latin1')));
  await new Promise((r) => rx.bind(0, '127.0.0.1', r));
  const port = rx.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    // Two cues of one second each.
    while ((await p.locator('.cue-row').count()) < 2) await p.click('#add-cue');
    const rows = p.locator('.cue-row');
    const count = await rows.count();
    for (let i = 0; i < count; i++) {
      const sec = rows.nth(i).locator('input[type=number]').first();
      await sec.fill('1');
      await sec.press('Tab');
    }
    // Cue 1 sends OSC to our socket; cue 2 jumps back to cue 1.
    await rows.nth(0).locator('.cue-opts-toggle').click();
    const send = rows.nth(0).locator('.cue-send input').first();
    await send.fill('/smoke/go 7 @127.0.0.1:' + port);
    await send.press('Tab');
    await rows.nth(1).locator('.cue-opts-toggle').click();
    const then = rows.nth(1).locator('.cue-opt:has-text("Then") select');
    await then.focus();
    await then.selectOption('0');
    await p.locator('#cue-rehearsal summary').click();
    await p.check('#rehearse');
    await p.click('#sequence');
    await p.waitForFunction(() => document.querySelectorAll('#rehearsal-table tbody tr').length >= 3, null, { timeout: 15000 });
    await p.click('#sequence');
    const log = await p.$$eval('#rehearsal-table tbody tr', (trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent)));
    assert.deepEqual(log.slice(0, 3).map((r) => r[0]), ['1', '2', '1']);
    assert.equal(log[2][5], 'jump');
    for (let i = 0; i < 20 && !received.length; i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(received.some((m) => m.startsWith('/smoke/go')), 'cue 1 sent its OSC message');
    // The show keeps the settings.
    const saved = await p.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('prism-stage.show.v1'));
      return JSON.parse(localStorage.getItem(key)).cues;
    });
    assert.equal(saved[1].jump, 0);
    assert.equal(saved[0].sends[0].port, port);
    // Lock show: no removing, no adding.
    await p.click('#show-lock');
    assert.equal(await p.isDisabled('#add-cue'), true);
    assert.equal(await p.locator('.cue-row button[aria-label^="Remove"]:visible').count(), 0);
    await p.click('#show-lock');
    assert.ok((await p.locator('.cue-row button[aria-label^="Remove"]:visible').count()) > 0);
    assert.deepEqual(errors, []);
    console.log('show control smoke passed');
  } finally {
    await browser.close();
    rx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
