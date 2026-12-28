// Projectors by maker, other devices, Hue areas and Art-Net timecode, from the studio page.
// Starts its own launcher.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const port = 21000 + Math.floor(Math.random() * 9000);
const url = 'http://127.0.0.1:' + port + '/';

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-hardware-'));
  const launcher = spawn(process.env.PYTHON || 'python3', ['launch.py', '--no-browser', '--port', String(port)], { cwd: path.join(__dirname, '..'), env: { ...process.env, EIDOLARIUM_DATA: data }, stdio: 'ignore' });
  const heard = [];
  const projector = net.createServer((s) => {
    s.on('error', () => {});
    s.on('data', (d) => {
      const text = d.toString();
      heard.push(text);
      s.write(text === '(PWR?)' ? '(PWR!001 "On")' : text);
    });
  });
  const device = net.createServer((s) => {
    s.on('error', () => {});
    s.on('data', (d) => (heard.push(d.toString()), s.end('READY\r\n')));
  });
  const listen = (server) => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port)));
  const [projectorPort, devicePort] = [await listen(projector), await listen(device)];
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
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

    const pj = p.locator('#settings-projectors');
    await pj.getByRole('button', { name: 'Add projector' }).click();
    assert.equal(await pj.getByLabel('light level').count(), 0);
    await pj.getByLabel('Control protocol').selectOption('christie');
    assert.equal(await pj.getByLabel('Port').inputValue(), '3002');
    await pj.getByLabel('IP address').fill('127.0.0.1');
    await pj.getByLabel('Port').fill(String(projectorPort));
    await pj.getByLabel('Port').press('Tab');
    await pj.getByRole('button', { name: 'Status', exact: true }).click();
    await pj.locator('output', { hasText: 'On' }).waitFor();
    await pj.getByLabel('light level').fill('60');
    await pj.getByLabel('light level').dispatchEvent('change');
    await pj.locator('output', { hasText: 'Done.' }).waitFor();
    assert.ok(heard.includes('(#LPP60)'), heard.join());

    const other = p.locator('#settings-other-devices');
    await other.getByRole('button', { name: 'Add device' }).click();
    await other.getByLabel('IP address').fill('127.0.0.1');
    await other.getByLabel('Port').fill(String(devicePort));
    await other.getByLabel('command 1 text to send').fill('IN2\\r');
    await other.getByLabel('command 1 text to send').press('Tab');
    await other.getByRole('button', { name: 'Send On to Device 1' }).click();
    await other.locator('output', { hasText: 'It answered: READY' }).waitFor();
    assert.ok(heard.includes('IN2\r'));

    // The Hue area row shows only for its protocol, and says what is missing.
    assert.equal(await p.locator('#hue-area-row').isVisible(), false);
    await p.selectOption('#setting-dmx-protocol', 'hue-area');
    await p.locator('#hue-area-row').waitFor();
    assert.equal(await p.locator('#hue-pair').isVisible(), true);

    // Nanoleaf panels are paired, LIFX lamps only looked for. Nobody answers at this address.
    await p.selectOption('#setting-dmx-protocol', 'nanoleaf');
    const room = p.locator('#room-lights-row');
    await room.getByRole('button', { name: 'Pair with the panels' }).waitFor();
    assert.equal(await p.locator('#hue-area-row').isVisible(), false);
    await p.selectOption('#setting-dmx-protocol', 'lifx');
    assert.equal(await room.getByRole('button', { name: 'Pair with the panels' }).isVisible(), false);
    await p.fill('#setting-dmx-host', '127.0.0.1');
    await p.press('#setting-dmx-host', 'Tab');
    await room.getByRole('button', { name: 'Find lamps' }).click();
    await room.getByRole('status').filter({ hasText: 'no lamp answered' }).waitFor();
    assert.equal(await room.getByRole('button', { name: 'Place them on the picture' }).isDisabled(), true);

    // Art-Net timecode of the clock goes out through the launcher.
    const told = p.waitForResponse((r) => r.url().endsWith('/api/timecode-out'));
    await p.evaluate(() => (document.getElementById('setting-timecode-outSource').closest('details') || {}).open = true);
    await p.selectOption('#setting-timecode-outSource', 'clock');
    await p.fill('#setting-timecode-outHost', '127.0.0.1');
    await p.press('#setting-timecode-outHost', 'Tab');
    await p.check('#setting-timecode-outArtnet');
    assert.deepEqual(await (await told).json(), { ok: true, error: '' });
    assert.deepEqual(errors, []);
    if (process.env.EIDOLARIUM_SHOTS) await pj.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/projectors.png' });
    console.log('hardware smoke passed');
  } finally {
    await browser.close();
    launcher.kill();
    projector.close();
    device.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
