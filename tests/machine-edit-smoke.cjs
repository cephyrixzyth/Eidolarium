// A show machine edited from a laptop, each with its own launcher and browser:
// connect, change, send a video over a connection that breaks, run the machine,
// take over in both directions, and put another show on the machine.
//   node tests/machine-edit-smoke.cjs
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const root = path.join(__dirname, '..');
const first = 21000 + Math.floor(Math.random() * 20000);
const remotePort = first + 5;
const python = process.env.EIDOLARIUM_PYTHON || 'python3';

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-machine-'));
  const launchers = [0, 1].map((i) => spawn(python, ['launch.py', '--no-browser', '--port', String(first + i)], { cwd: root, env: { ...process.env, EIDOLARIUM_DATA: path.join(data, String(i)) }, stdio: 'ignore' }));
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const errors = [];
  const shot = (p, name) => process.env.EIDOLARIUM_SHOTS && p.screenshot({ path: path.join(process.env.EIDOLARIUM_SHOTS, name + '.png') });
  const open = async (i, settings) => {
    const url = 'http://127.0.0.1:' + (first + i) + '/';
    for (let n = 0; n < 60; n++) {
      if (await fetch(url + 'api/info').then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const p = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
    p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => errors.push(i + ': ' + e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#settings'));
    for (const [key, value] of Object.entries(settings)) {
      const field = p.locator('#setting-' + key.replace('.', '-'));
      if (typeof value === 'boolean') await field.setChecked(value);
      else if (await field.evaluate((n) => n.tagName === 'SELECT')) await field.selectOption(value);
      else {
        await field.fill(String(value));
        await field.press('Tab');
      }
    }
    return p;
  };
  const rename = async (p, name) => {
    await p.locator('#show-name').fill(name);
    await p.locator('#show-name').blur();
  };
  const named = (p, name) => p.waitForFunction((n) => document.getElementById('show-name').value === n, name);
  try {
    const [stage, laptop] = await Promise.all([
      open(0, { 'bridge.remotePort': remotePort, 'bridge.pin': '24680', 'bridge.remoteEnabled': true, 'machine.role': 'machine' }),
      open(1, { 'machine.role': 'editor', 'machine.address': '127.0.0.1:' + remotePort, 'machine.pin': '24680' }),
    ]);
    await rename(stage, 'On the wall');
    assert.equal(await stage.locator('#machine-open').isVisible(), false);
    await laptop.click('#machine-connect');
    await laptop.locator('#machine-open').filter({ hasText: 'Editing' }).waitFor();
    await named(laptop, 'On the wall');
    await stage.locator('#machine-open').filter({ hasText: 'Edited from' }).waitFor();

    // A change goes over; the machine's own is undone while the laptop edits.
    await laptop.evaluate(() => (location.hash = '#cues'));
    await laptop.locator('.cue-label').nth(0).fill('Doors');
    await laptop.locator('.cue-label').nth(0).blur();
    await stage.waitForFunction(() => document.querySelector('.cue-label')?.value === 'Doors');
    await rename(stage, 'Changed on site');
    await named(stage, 'On the wall');

    // The laptop runs the machine and sees its picture.
    await laptop.click('#machine-open');
    await laptop.click('#machine-go');
    await laptop.waitForFunction(() => /^Cue 1/.test(document.getElementById('machine-now').textContent));
    await laptop.locator('.machine-preview').waitFor();
    await shot(laptop, 'machine-laptop');
    await laptop.keyboard.press('Escape');

    // A video in a cue: the connection breaks on the way, and the cue waits for the whole file.
    let parts = 0;
    await laptop.route('**/api/machine-link/clip-put*', (route) => (++parts <= 2 ? route.abort() : route.continue()));
    await laptop.evaluate(() => (location.hash = '#stage'));
    const chooser = laptop.waitForEvent('filechooser');
    await laptop.locator('#clip-panel .clip-trigger[data-layer="0"][data-slot="0"]').click();
    await (await chooser).setFiles(path.join(__dirname, 'fixtures', 'clip-magenta.webm'));
    await stage.evaluate(() => (location.hash = '#stage'));
    await stage.locator('#clip-panel .clip-trigger[data-layer="0"][data-slot="0"]:not(.empty)').waitFor();
    const hash = await laptop.evaluate(async () => (await import('./media-assets.js')).collectHashes(Object.values(localStorage)).values().next().value);
    await stage.locator('#clip-panel .clip-trigger[data-layer="0"][data-slot="0"]').click();
    await stage.waitForFunction(async (h) => (await import('./media-assets.js')).getClipRecord(h).then(Boolean), hash, { polling: 300 });
    assert.ok(parts >= 3);
    const kept = path.join(data, '0', 'machine-files');
    assert.deepEqual(fs.readdirSync(kept), [hash], 'a whole file and no parts');

    // The machine takes over; the laptop watches, and takes over again.
    await stage.click('#machine-open');
    await shot(stage, 'machine-stage');
    await stage.click('#machine-claim');
    await laptop.locator('#machine-open').filter({ hasText: 'Watching' }).waitFor();
    await rename(stage, 'Changed on site');
    await named(laptop, 'Changed on site');
    await laptop.click('#machine-open');
    await laptop.click('#machine-claim');
    await laptop.locator('#machine-open').filter({ hasText: 'Editing' }).waitFor();

    // After disconnecting, each has its own show. Another one goes to the machine.
    await laptop.click('#machine-leave');
    await laptop.locator('#machine-open').waitFor({ state: 'hidden' });
    await rename(laptop, 'Second night');
    await laptop.evaluate(() => (location.hash = '#settings'));
    assert.equal(await stage.inputValue('#show-name'), 'Changed on site');
    await shot(laptop, 'machine-settings');
    await laptop.click('#machine-push');
    await named(stage, 'Second night');
    await laptop.locator('#machine-open').filter({ hasText: 'Editing' }).waitFor();

    // The laptop goes away with a change that was never sent: it is there after it comes back.
    await laptop.route('**/api/machine-link/**', (route) => route.abort());
    await rename(laptop, 'Written on the train');
    await laptop.waitForTimeout(1500);
    assert.equal(await stage.inputValue('#show-name'), 'Second night');
    await laptop.unroute('**/api/machine-link/**');
    await named(stage, 'Written on the train');

    assert.deepEqual(errors, []);
    console.log('machine edit smoke passed');
  } finally {
    await browser.close();
    launchers.forEach((l) => l.kill());
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
