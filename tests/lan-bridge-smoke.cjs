// LAN bridge mode: a signed-in studio page on another computer reaches the
// bridge, and the same request without sign-in is refused.
// Start the launcher first, bound to the LAN with sign-in on, for example:
//   EIDOLARIUM_ADMIN_USER=admin EIDOLARIUM_ADMIN_PASSWORD='admin password' \
//     python3 launch.py --bridge-lan --accounts --host 0.0.0.0 --port 4865 --no-browser
// then run with EIDOLARIUM_URL=http://<this computer's LAN address>:4865/
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL;

async function test() {
  assert.ok(url && !/\/\/(127\.0\.0\.1|localhost)[:/]/.test(url), 'EIDOLARIUM_URL must be a LAN address, not loopback');
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  try {
    const anonymous = await fetch(url + 'api/info');
    assert.equal(anonymous.status, 403, 'the bridge refuses pages that are not signed in');

    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url + '#settings');
    await page.waitForURL(/login\.html/);
    await page.fill('#username', process.env.EIDOLARIUM_ADMIN_USER || 'admin');
    await page.fill('#password', process.env.EIDOLARIUM_ADMIN_PASSWORD || 'admin password');
    await page.click('#submit');
    await page.waitForURL((u) => !u.pathname.endsWith('login.html'));
    await waitForStudio(page);
    await page.goto(url + '#settings');
    // The studio finds the bridge and takes charge of it.
    await page.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor({ timeout: 30000 });
    const info = await page.evaluate(async () => (await fetch('/api/info')).json());
    assert.equal(info.bridge, 1);
    assert.deepEqual(errors, []);
    console.log('lan-bridge-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
