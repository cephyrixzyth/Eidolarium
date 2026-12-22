// Sign-in and "My shows" in a real browser. Starts its own web-only server with
// sign-in on and a throwaway accounts file, so it needs no running studio.
//   node tests/account-smoke.cjs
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

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-accounts-'));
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
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 840 } });
    const errors = [];
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());

    // Signed out: the studio sends you to the sign-in page, which returns you after.
    await page.goto(url + '#stage');
    await page.waitForURL(/login\.html/);
    await page.fill('#username', 'admin');
    await page.fill('#password', 'wrong password');
    await page.click('#submit');
    await page.waitForFunction(() => document.getElementById('error').textContent.includes('Wrong'));
    await page.fill('#password', 'admin password');
    await page.click('#submit');
    await page.waitForURL((u) => !u.pathname.endsWith('login.html'));
    await waitForStudio(page);
    await page.waitForSelector('#account-shows');
    assert.match(await page.locator('.workspace-status').textContent(), /Signed in as admin/);

    // Save the current show to the account, change it, then open the saved one.
    await page.locator('#show-name').fill('Account night');
    await page.click('#account-shows');
    await page.getByRole('button', { name: /Save .Account night. to my account/ }).click();
    await page.waitForSelector('.account-list li:has-text("Account night")');
    await page.click('.account-close');
    await page.locator('#show-name').fill('Changed meanwhile');
    await page.click('#account-shows');
    await page.locator('.account-list li:has-text("Account night") button:has-text("Open")').click();
    await page.waitForFunction(() => document.getElementById('show-name').value === 'Account night');
    assert.equal(await page.locator('#account-dialog').evaluate((d) => d.open), false);

    // The in-browser copy is kept under this person's own key.
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('eidolarium.show.v1')));
    assert.ok(keys.includes('eidolarium.show.v1@admin'), keys.join(', '));
    assert.ok(!keys.includes('eidolarium.show.v1'), keys.join(', '));

    // A second device shows up in the list and can be signed out from here.
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await otherPage.goto(url + 'login.html?next=/manual.html');
    await otherPage.fill('#username', 'admin');
    await otherPage.fill('#password', 'admin password');
    await otherPage.click('#submit');
    await otherPage.waitForURL(/manual\.html/);
    await page.click('#account-shows');
    await page.getByRole('button', { name: 'Signed-in devices' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.account-devices li').length === 2);
    assert.equal(await page.locator('.account-devices li:has-text("this device")').count(), 1);
    if (process.env.EIDOLARIUM_SHOT) await page.screenshot({ path: process.env.EIDOLARIUM_SHOT });
    await page.getByRole('button', { name: 'Sign out all other devices' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.account-devices li').length === 1);
    await otherPage.goto(url);
    await otherPage.waitForURL(/login\.html/);
    await other.close();
    await page.getByRole('button', { name: 'Signed-in devices' }).click();
    await page.click('.account-close');

    // An administrator adds a person, who sees only their own shows.
    await page.click('#account-shows');
    await page.getByRole('button', { name: 'Manage people' }).click();
    const form = page.locator('.account-people form');
    await form.locator('input').nth(0).fill('guest');
    await form.locator('input').nth(1).fill('guest password');
    await form.getByRole('button', { name: 'Add person' }).click();
    await page.waitForSelector('.account-people li:has-text("guest")');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL(/login\.html/);
    await page.fill('#username', 'guest');
    await page.fill('#password', 'guest password');
    await page.click('#submit');
    await waitForStudio(page);
    await page.click('#account-shows');
    await page.waitForSelector('.account-empty');
    assert.equal(await page.getByRole('button', { name: 'Manage people' }).count(), 0);

    assert.deepEqual(errors, []);
    console.log('account-smoke: ok');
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
