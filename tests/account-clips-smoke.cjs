// With sign-in on, a video clip imported in one browser is copied to the
// person's account and found again from another browser. Starts its own
// web-only server with sign-in on, so it needs no running studio.
//   node tests/account-clips-smoke.cjs
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const { spawn, spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const python = ['python3', 'python', 'py'].find((cmd) => spawnSync(cmd, ['--version'], { timeout: 3000 }).status === 0);
const port = 21000 + Math.floor(Math.random() * 11000); // Below the ports Linux hands out by itself.
const url = `http://127.0.0.1:${port}/`;

async function signIn(browser, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 840 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '#stage');
  await page.waitForURL(/login\.html/);
  await page.fill('#username', 'admin');
  await page.fill('#password', 'admin password');
  await page.click('#submit');
  await page.waitForURL((u) => !u.pathname.endsWith('login.html'));
  await waitForStudio(page);
  return page;
}

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-clips-'));
  const server = spawn(python, ['launch.py', '--web-only', '--no-browser', '--accounts', '--port', String(port)], {
    cwd: root,
    env: { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_ADMIN_USER: 'admin', EIDOLARIUM_ADMIN_PASSWORD: 'admin password' },
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  try {
    const fixture = [...fs.readFileSync(path.join(__dirname, 'fixtures', 'media-rgb.webm'))];

    // Browser one imports a clip; it reaches the account in the background.
    const first = await signIn(browser, errors);
    const asset = await first.evaluate(async (bytes) => {
      const assets = await import('./media-assets.js');
      return assets.storeClip(new File([new Uint8Array(bytes)], 'rgb.webm'));
    }, fixture);
    await first.waitForFunction(
      async (hash) => (await (await fetch('/account/clips/has?hash=' + hash)).json()).exists,
      asset.hash,
      { polling: 200, timeout: 15000 },
    );
    const onDisk = fs.readdirSync(path.join(data, 'clips'), { recursive: true }).map(String);
    assert.ok(onDisk.some((f) => f.endsWith(asset.hash)), 'the clip is kept in the server data folder');

    // My shows lists the server's clips.
    await first.click('#account-shows');
    await first.locator('.account-clips', { hasText: 'Video clips on the server: 1' }).waitFor();
    await first.close();

    // Browser two has never seen the clip and gets it from the account.
    const second = await signIn(browser, errors);
    const found = await second.evaluate(async (clip) => {
      const assets = await import('./media-assets.js');
      const before = await assets.getClipRecord(clip.hash);
      const source = await assets.prepareClip(clip);
      const after = await assets.getClipRecord(clip.hash);
      return { before: Boolean(before), bytes: source?.blob.size, stored: after?.asset.hash === clip.hash };
    }, asset);
    assert.deepEqual(found, { before: false, bytes: fixture.length, stored: true });
    assert.deepEqual(errors, []);
    console.log('account-clips-smoke: ok');
  } finally {
    await browser.close();
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
