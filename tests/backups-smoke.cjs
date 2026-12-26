// Automatic backups in a real browser: as an administrator of a server with
// sign-in, on a computer of one's own, and on a server that has nothing to back up.
// Starts its own servers with throwaway data.
//   node tests/backups-smoke.cjs [server | computer | web]
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const python = ['python3', 'python', 'py'].find((cmd) => spawnSync(cmd, ['--version'], { timeout: 3000 }).status === 0);
const shots = process.env.EIDOLARIUM_SHOTS;
const servers = [];
const wanted = (part) => !process.argv[2] || process.argv[2] === part;

async function start(options, env = {}) {
  const port = 21000 + Math.floor(Math.random() * 11000);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-backups-'));
  const server = spawn(python, ['launch.py', '--no-browser', '--port', String(port), ...options], { cwd: root, env: { ...process.env, EIDOLARIUM_DATA: data, ...env } });
  servers.push({ server, data });
  server.stderr.resume();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  return `http://127.0.0.1:${port}/`;
}

async function test() {
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const open = async (url) => {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: shots ? 2 : 1 })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    await page.goto(url);
    return page;
  };
  const signIn = async (page, name, password, ready = waitForStudio) => {
    await page.waitForURL(/login\.html/);
    await page.fill('#username', name);
    await page.fill('#password', password);
    await page.click('#submit');
    await page.waitForURL((u) => !u.pathname.endsWith('login.html'));
    await ready(page);
  };
  const settings = (page) => page.evaluate(() => (location.hash = '#settings'));
  const shot = async (page, name) => {
    if (!shots) return;
    await page.locator('#settings-backups').scrollIntoViewIfNeeded();
    await page.locator('#settings-backups').screenshot({ path: path.join(shots, name) });
  };
  try {
    if (wanted('server')) {
      // With sign-in, an administrator sets it up for the whole server.
      const server = await start(['--web-only', '--accounts'], { EIDOLARIUM_ADMIN_USER: 'admin', EIDOLARIUM_ADMIN_PASSWORD: 'admin password' });
      let page = await open(server);
      await signIn(page, 'admin', 'admin password');
      const ask = (what, body) =>
        page.evaluate(async ([w, b]) => (await fetch('/account/' + w, b ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Account': '1' }, body: JSON.stringify(b) } : {})).json(), [what, body]);
      await ask('users/create', { username: 'guest', password: 'guest password' });
      await ask('shows/save', { name: 'Kept', show: JSON.stringify({ format: 'eidolarium', version: 1, name: 'Kept' }) });
      await settings(page);
      const panel = page.locator('#settings-backups');
      await panel.locator('#backups-days').selectOption('7');
      await panel.locator('#backups-keep').fill('3');
      await panel.locator('#backups-keep').press('Enter');
      await page.waitForFunction(async () => {
        const s = (await (await fetch('/account/backups')).json()).settings;
        return s.days === 7 && s.keep === 3;
      });
      await panel.locator('#backups-now').click();
      await panel.locator('#backups-list li').filter({ hasText: '2 people · 1 show' }).waitFor();
      await shot(page, 'server.png');
      // Find a setting looks through these rows too.
      await page.fill('#settings-search', 'how many to keep');
      assert(await panel.locator('#backups-keep').isVisible());
      await page.fill('#settings-search', '');
      await ask('shows/delete', { name: 'Kept' });
      await panel.getByRole('button', { name: /^Put back/ }).click();
      // Signing in again leads back to the settings, not to the stage.
      await signIn(page, 'admin', 'admin password', (p) => p.waitForSelector('#account-shows', { state: 'attached' }));
      assert.deepEqual((await ask('shows')).shows.map((s) => s.name), ['Kept']);
      assert.equal((await ask('backups')).backups.length, 2, 'What was there before is kept too.');
      // Nobody else sees any of it.
      page = await open(server);
      await signIn(page, 'guest', 'guest password');
      await settings(page);
      await page.waitForSelector('#settings-storage');
      await page.waitForSelector('#account-shows', { state: 'attached' });
      assert.equal(await page.locator('#settings-backups').count(), 0);
    }
    if (wanted('computer')) {
      // On a computer of one's own the page hands its show to the launcher.
      const page = await open(await start([]));
      await waitForStudio(page);
      await page.fill('#show-name', 'Night one');
      await page.press('#show-name', 'Enter');
      await settings(page);
      await page.locator('#backups-now').click();
      const own = page.locator('#settings-backups #backups-list li').filter({ hasText: 'Night one · without clips' });
      await own.waitFor();
      await shot(page, 'computer.png');
      await page.evaluate(() => (location.hash = '#stage'));
      await page.fill('#show-name', 'Something else');
      await page.press('#show-name', 'Enter');
      await settings(page);
      await own.getByRole('button', { name: /^Open the show/ }).click();
      await page.waitForFunction(() => document.getElementById('show-name').value === 'Night one');
      await own.getByRole('button', { name: /^Use the rig/ }).click();
      await page.waitForEvent('load');
      await own.waitFor(); // Still there after the reload that puts the rig in place.

    }
    if (wanted('web')) {
      // Without either there is nothing on the server to back up, and it says so.
      const page = await open(await start(['--web-only']));
      await waitForStudio(page);
      await settings(page);
      await page.locator('#settings-backups').getByText('Turn on sign-in').waitFor();
    }
    assert.deepEqual(errors, []);
    console.log('Automatic backups work.');
  } finally {
    await browser.close();
    for (const { server, data } of servers) {
      server.removeAllListeners('exit');
      server.kill();
      await new Promise((r) => (server.exitCode !== null || server.signalCode ? r() : server.once('exit', r)));
      fs.rmSync(data, { recursive: true, force: true });
    }
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
