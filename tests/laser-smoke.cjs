// The Laser panel against a stand-in IDN projector: dark until armed, lit while armed,
// dark in a blackout, and off for good on stop, by key and when the page goes away.
// Starts its own launcher. Needs UDP port 7255 on this computer.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const dgram = require('node:dgram');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const port = 21000 + Math.floor(Math.random() * 9000);
const url = 'http://127.0.0.1:' + port + '/';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-laser-'));
  let heard = { waves: 0, lit: 0, stops: 0 };
  const dac = dgram.createSocket('udp4');
  dac.on('message', (m, from) => {
    if (m[0] === 0x10) return dac.send(Buffer.concat([Buffer.from([0x11, 0, 0, 1]), Buffer.alloc(20), Buffer.from('Stand-in'.padEnd(20, '\0'))]), from.port, from.address);
    if (m[0] === 0x46) heard.stops++;
    if (m[0] !== 0x40) return;
    heard.waves++;
    for (let i = m[6] & 0x40 ? 12 + 4 + 16 + 4 : 16; i + 7 <= m.length; i += 7) if (m[i + 4] || m[i + 5] || m[i + 6]) heard.lit++;
  });
  await new Promise((r) => dac.bind(7255, '127.0.0.1', r));
  const reset = () => (heard = { waves: 0, lit: 0, stops: 0 });
  const launcher = spawn(process.env.PYTHON || 'python3', ['launch.py', '--no-browser', '--port', String(port)], { cwd: path.join(__dirname, '..'), env: { ...process.env, EIDOLARIUM_DATA: data }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    await pause(100);
  }
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    // A Helios is reached from the page itself, so the page must be allowed to use USB.
    assert.equal(await p.evaluate(() => navigator.usb.getDevices().then(() => 'allowed', (e) => e.message)), 'allowed');
    const panel = p.locator('#settings-laser'),
      banner = p.locator('#laser-banner'),
      armed = p.locator('#laser-state', { hasText: 'Armed.' }),
      off = p.locator('#laser-state', { hasText: 'Not armed' });
    await panel.scrollIntoViewIfNeeded();

    // Everything can be set up and seen without any light.
    await panel.locator('#laser-device').selectOption('idn');
    for (const source of ['text', 'shape', 'test']) {
      await panel.locator('#laser-source').selectOption(source);
      await panel.locator('#laser-info', { hasText: 'drawings a second' }).waitFor();
      if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/laser-' + source + '.png' });
    }
    await panel.locator('#laser-arm').click();
    assert.equal(await p.locator('#laser-dialog').isVisible(), false, 'no address yet');
    await panel.locator('#laser-host').fill('127.0.0.1');
    await panel.locator('#laser-host').press('Tab');
    assert.equal(heard.waves, 0);
    assert.equal(await banner.isVisible(), false);

    const arm = async () => {
      await panel.locator('#laser-arm').click();
      assert.equal(await p.locator('#laser-confirm').isDisabled(), true);
      await p.locator('#laser-understood').check();
      if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/laser-dialog.png' });
      await p.locator('#laser-confirm').click();
      await armed.waitFor();
    };
    await arm();
    await pause(600);
    assert.ok(heard.lit > 500, JSON.stringify(heard));
    assert.equal(await banner.isVisible(), true);
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/laser-armed.png' });

    // Blackout keeps it armed and dark.
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('b');
    await pause(500);
    reset();
    await pause(400);
    assert.ok(heard.waves > 5 && heard.lit === 0, JSON.stringify(heard));
    await p.keyboard.press('b');
    await pause(500);
    assert.ok(heard.lit > 100);

    // Stopped by key from another page of the studio, and it stays off.
    await p.goto(url + '#stage');
    assert.equal(await banner.isVisible(), true);
    await p.keyboard.press('Shift+L');
    await banner.waitFor({ state: 'hidden' });
    await pause(200);
    assert.equal(heard.stops, 1);
    reset();
    await pause(300);
    assert.equal(heard.waves, 0);

    // Another address stops it. A reload stops it, and it does not come back armed.
    await p.goto(url + '#settings');
    await arm();
    await panel.locator('#laser-host').fill('127.0.0.2');
    await panel.locator('#laser-host').press('Tab');
    await off.waitFor();
    await panel.locator('#laser-host').fill('127.0.0.1');
    await panel.locator('#laser-host').press('Tab');
    await arm();
    await p.reload();
    await off.waitFor({ state: 'attached' });
    await pause(600);
    reset();
    await pause(500);
    assert.equal(heard.waves, 0);
    assert.equal((await (await fetch(url + 'api/info')).json()).laser.armed, false);
    assert.equal(await panel.locator('#laser-source').inputValue(), 'test');

    // A tab that did not become the lead cannot arm it.
    const refused = await fetch(url + 'api/laser-arm', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1', 'X-Eidolarium-Studio': 'x' }, body: JSON.stringify({ device: 'idn', host: '127.0.0.1', pps: 20000, level: 1 }) });
    assert.equal(refused.status, 403);

    // Behind another tab it goes dark, and then it is disarmed.
    await arm();
    await pause(400);
    const hide = (on) => p.evaluate((h) => {
      if (h) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }, on);
    await hide(true);
    await pause(700);
    reset();
    await pause(300);
    assert.equal(heard.lit, 0, JSON.stringify(heard));
    await off.waitFor();
    await hide(false);
    await pause(300);
    assert.equal(await banner.isVisible(), false, 'coming back does not arm it');

    // Ten seconds of the drawing as an ILDA file, which opens again.
    const saved = p.waitForEvent('download', { timeout: 60000 });
    await panel.locator('#laser-record').click();
    const file = path.join(data, 'laser.ild');
    await (await saved).saveAs(file);
    assert.equal(fs.readFileSync(file).subarray(0, 4).toString(), 'ILDA');
    await panel.locator('#laser-source').selectOption('file');
    await panel.locator('#laser-file').setInputFiles(file);
    await panel.locator('#laser-info', { hasText: 'drawings a second' }).waitFor();
    await panel.locator('#laser-source').selectOption('picture');
    await pause(400);
    if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/laser-picture.png' });
    assert.deepEqual(errors, []);
    console.log('laser smoke passed');
  } finally {
    await browser.close();
    launcher.kill();
    dac.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
