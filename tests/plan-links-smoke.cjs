// Links that let a client view a plan from the user's own server. Starts its own
// web-only server with sign-in on, so it needs no running studio.
//   node tests/plan-links-smoke.cjs
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const python = ['python3', 'python', 'py'].find((cmd) => spawnSync(cmd, ['--version'], { timeout: 3000 }).status === 0);
const port = 21000 + Math.floor(Math.random() * 20000);
const url = `http://127.0.0.1:${port}/`;
const shots = process.env.EIDOLARIUM_SHOTS;

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-links-'));
  const server = spawn(python, ['launch.py', '--web-only', '--no-browser', '--accounts', '--port', String(port)], {
    cwd: root,
    env: { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_ADMIN_USER: 'admin', EIDOLARIUM_ADMIN_PASSWORD: 'admin password' },
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const errors = [], watch = (p) => p.on('pageerror', (e) => errors.push(e.message));
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    watch(page);
    await page.goto(url + '#stage');
    await page.waitForURL(/login\.html/);
    await page.fill('#username', 'admin');
    await page.fill('#password', 'admin password');
    await page.click('#submit');
    await page.waitForURL((u) => !u.pathname.endsWith('login.html'));
    await waitForStudio(page);
    await page.evaluate(() => void (location.hash = '#venue'));
    await page.locator('#venue-view').waitFor();
    await page.locator('#venue-live').uncheck();
    await page.locator('#venue-add').selectOption('screen');
    await page.locator('#venue-add').selectOption('projector');
    for (const id of ['venue-study', 'venue-share']) await page.locator('#' + id).evaluate((d) => void (d.open = true));
    await page.locator('#venue-title-project').fill('Harbour stage');
    await page.locator('#venue-title-project').press('Tab');
    await page.locator('#venue-link-name').fill('Client A');
    await page.locator('#venue-link-make').click();
    const row = page.locator('.venue-link');
    await row.waitFor();
    const link = await row.locator('input').inputValue();
    assert.match(link, /\/plan-view\.html#[\w-]{32}$/);
    assert.match(await row.innerText(), /open until .*not opened yet/s);

    // The client: another browser, never signed in.
    const client = await (await browser.newContext({ viewport: { width: 900, height: 700 } })).newPage(), asked = [];
    watch(client);
    client.on('request', (r) => asked.push(r.url()));
    await client.goto(link);
    await client.locator('h1', { hasText: 'Harbour stage' }).waitFor();
    const colours = () => client.evaluate(() => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [40, 30];
      c.getContext('2d').drawImage(document.getElementById('view'), 0, 0, 40, 30);
      return new Set(c.getContext('2d').getImageData(0, 0, 40, 30).data).size;
    });
    await client.waitForTimeout(500);
    assert.ok((await colours()) > 10, 'the room is drawn');
    if (shots) await client.screenshot({ path: path.join(shots, 'plan-link.png') });
    const key = link.split('#')[1];
    assert.ok(asked.every((u) => u.startsWith(url) && !u.replace(/#.*/, '').includes(key)), 'the key is in no address the server sees');

    // A newer plan behind the same link, now with a password.
    await page.locator('#venue-title-project').fill('Harbour two');
    await page.locator('#venue-title-project').press('Tab');
    await page.locator('#venue-password').fill('gull');
    await page.getByRole('button', { name: 'Send the plan as it is now' }).click();
    await page.locator('.venue-link', { hasText: 'with a password' }).waitFor();
    assert.match(await row.innerText(), /opened 1 time/);
    await client.reload();
    await client.locator('#password').fill('gull');
    await client.locator('#lock button').click();
    await client.locator('h1', { hasText: 'Harbour two' }).waitFor();
    // Without the password at hand it is not opened up by mistake.
    await page.locator('#venue-password').fill('');
    await page.getByRole('button', { name: 'Send the plan as it is now' }).click();
    await page.waitForTimeout(500);
    assert.match(await row.innerText(), /with a password/);
    if (shots) await row.scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: path.join(shots, 'plan-links-list.png') });

    await page.getByRole('button', { name: 'Switch off' }).click();
    await row.waitFor({ state: 'detached' });
    await client.reload();
    await client.getByText('This link is no longer open').waitFor();
    assert.deepEqual(errors, []);
    console.log('Plan links smoke passed.');
  } finally {
    await browser.close();
    server.removeAllListeners('exit');
    server.kill();
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
