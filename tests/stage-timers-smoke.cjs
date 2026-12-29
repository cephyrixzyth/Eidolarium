// Stage timers: made on the Cue list page, run there, shown on the stage display that a QR code
// opens, ordered over OSC-style commands, and still running after a reload.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 11000);

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    const issues = [];
    p.setDefaultTimeout(12000);
    p.on('pageerror', (e) => issues.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#settings'));
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.fill('#setting-bridge-pin', '24680');
    await p.press('#setting-bridge-pin', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');

    await p.evaluate(() => (location.hash = '#cues'));
    await p.click('#stage-timers summary');
    await p.click('#timer-add');
    await p.click('#timer-add');
    const row = (i) => p.locator('.timer-row').nth(i);
    await row(0).getByLabel('Name of timer 1').fill('Talk');
    await row(0).getByLabel('Name of timer 1').press('Tab');
    await row(0).getByLabel('Length').fill('0:03');
    await row(0).getByLabel('Length').press('Tab');
    await row(0).getByLabel('Yellow for the last').fill('0:01');
    await row(0).getByLabel('Yellow for the last').press('Tab');
    await row(1).getByLabel('Timer 2: kind').selectOption('up');
    assert.equal(await row(0).locator('.timer-face').textContent(), '0:03');
    const saved = await savedShow(p);
    assert.deepEqual(saved.timers.map((t) => [t.name, t.mode, t.seconds, t.warn]), [['Talk', 'down', 3, 1], ['Timer 2', 'up', 600, 60]]);

    // The address behind the QR code signs in and opens the large view.
    await p.locator('#timer-qr').click();
    await p.locator('#stage-timers .cx-qr svg').waitFor();
    const s = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    s.on('pageerror', (e) => issues.push('stage: ' + e.message));
    await s.goto('http://127.0.0.1:' + remotePort + '/stage.html#pin=24680&timers');
    await s.locator('#timers .timer').nth(1).waitFor();
    assert.equal(await s.evaluate(() => location.hash), '', 'the PIN leaves the address bar');
    assert.deepEqual(await s.locator('#timers span').allTextContents(), ['Talk', 'Timer 2']);

    await row(0).getByRole('button', { name: 'Start' }).click();
    await row(1).getByRole('button', { name: 'Start' }).click();
    await s.locator('#timers .timer.over b', { hasText: '-0:02' }).waitFor({ timeout: 15000 });
    assert.equal(await row(0).getAttribute('data-tone'), 'over');
    if (process.env.SHOT) {
      await s.screenshot({ path: process.env.SHOT + '/timers.png' });
      await p.locator('#stage-timers').screenshot({ path: process.env.SHOT + '/timers-panel.png' });
    }
    // The big numbers stay on the screen, also with eight of them.
    assert.ok(await s.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1));

    // From another program, by name.
    const command = await p.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify({ type: 'timer', text: 'Talk 5:00' }) }).then((r) => r.status));
    assert.equal(command, 200);
    await s.locator('#timers b', { hasText: /^4:5\d$/ }).waitFor();
    // Under the running cue in the plain view.
    await s.click('#view');
    assert.match(await s.locator('#stage-timers b').first().textContent(), /^4:5\d$/);

    await savedShow(p);
    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    await p.click('#stage-timers summary');
    await p.waitForFunction(() => /^4:[345]\d$/.test(document.querySelector('.timer-face')?.textContent));
    await row(0).getByRole('button', { name: 'Remove' }).click();
    assert.equal(await p.locator('.timer-row').count(), 1);
    assert.deepEqual(issues, []);
    console.log('PASS stage timers');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
