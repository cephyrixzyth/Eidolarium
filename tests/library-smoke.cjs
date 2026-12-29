// The Shared library: looks and shows go into one's own library, onto the server
// for another person, into a link, and come from the community folder. Starts its
// own server with sign-in on.
//   node tests/library-smoke.cjs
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
const shot = (page, name) => process.env.EIDOLARIUM_SHOTS && page.screenshot({ path: path.join(process.env.EIDOLARIUM_SHOTS, name + '.png') });

async function test() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-library-'));
  const env = { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_ADMIN_USER: 'ana', EIDOLARIUM_ADMIN_PASSWORD: 'long enough' };
  const server = spawn(python, ['launch.py', '--web-only', '--no-browser', '--accounts', '--port', String(port)], { cwd: root, env });
  server.stderr.resume();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  const outside = [];
  const signIn = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
    // The community library on the internet, as this test wants it.
    await ctx.route(/^https:\/\//, (route) => {
      outside.push(route.request().url());
      const file = path.join(root, 'library', 'library.json');
      if (!route.request().url().endsWith('/library/library.json')) return route.fulfill({ status: 404, body: '' });
      const list = JSON.parse(fs.readFileSync(file, 'utf8'));
      list.items.unshift({ id: 'from-the-internet', kind: 'look', title: 'From the internet', tags: ['new'] });
      return route.fulfill({ body: JSON.stringify(list), headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    page.on('dialog', (d) => d.accept());
    await page.goto(url + '#stage');
    await page.fill('#username', name);
    await page.fill('#password', 'long enough');
    await page.click('#submit');
    await waitForStudio(page);
    await page.waitForSelector('#account-shows');
    return page;
  };
  const item = (page, title) => page.locator('#library-list li').filter({ has: page.getByText(title, { exact: true }) });
  const add = async (page, what, title, where) => {
    await page.click('#library-add');
    await page.selectOption('#library-what', what);
    await page.selectOption('#library-where', where);
    await page.fill('#library-name', title);
    await page.fill('#library-tags', 'warm, Test');
    await page.locator('#library-form button[type=submit]:not([disabled])').click();
    await item(page, title).first().waitFor();
  };
  try {
    const ana = await signIn('ana');
    await ana.evaluate(() =>
      fetch('/account/users/create', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Account': '1' }, body: JSON.stringify({ username: 'ben', password: 'long enough' }) }),
    );

    // What comes with Eidolarium is there without asking the internet.
    await ana.click('#library-open');
    await item(ana, 'Paper lanterns').waitFor();
    assert.match(await item(ana, 'Paper lanterns').textContent(), /Comes with Eidolarium.*Made with AI/);
    await shot(ana, 'library');
    assert.deepEqual(outside, []);
    await ana.click('#library-refresh');
    await item(ana, 'From the internet').waitFor();
    assert.equal(outside.length, 1);
    await item(ana, 'Paper lanterns').getByRole('button', { name: 'Add the look' }).click();
    await ana.waitForFunction(() => document.querySelector('#scene-name').textContent === 'Paper lanterns');

    // Ana puts the look on screen in her own library, and her show on the server.
    await ana.click('#library-open');
    await add(ana, 'look', 'My lanterns', 'mine');
    await add(ana, 'show', 'Ana’s evening', 'server');
    await ana.selectOption('#library-source', 'mine');
    assert.equal(await ana.locator('#library-list li').count(), 1);
    await ana.selectOption('#library-source', '');
    await ana.fill('#library-search', 'evening');
    assert.equal(await ana.locator('#library-list li').count(), 1);
    await ana.fill('#library-search', '');
    // A link to her own look, for somebody who is not on this server.
    await item(ana, 'My lanterns').getByRole('button', { name: /^Link/ }).click();
    await ana.waitForFunction(async () => (await navigator.clipboard.readText()).includes('#item='));
    const link = await ana.evaluate(() => navigator.clipboard.readText());

    // Ben takes her show; his projector set-up stays his.
    const ben = await signIn('ben');
    await ben.click('#library-open');
    const evening = item(ben, 'Ana’s evening');
    await evening.waitFor();
    assert.equal(await evening.getByRole('button', { name: /^Remove/ }).count(), 0, 'only its owner takes it out');
    assert.equal(await item(ben, 'My lanterns').count(), 0);
    await evening.getByRole('button', { name: 'Open the show' }).click();
    await ben.waitForFunction(() => document.querySelector('#scene-name').textContent === 'Paper lanterns');
    await ben.waitForSelector('#library-window', { state: 'hidden' });

    // Stars, a line of text and who took it, seen by both; and a look that moves in its card.
    await ben.click('#library-open');
    await evening.getByRole('button', { name: '4 stars' }).click();
    await evening.getByLabel('What you think of').fill('Lovely colours');
    await evening.getByLabel('What you think of').blur();
    const before = await ben.locator('#scene-name').textContent();
    await item(ben, 'Paper lanterns').getByRole('button', { name: /^Try/ }).click();
    await item(ben, 'Paper lanterns').locator('canvas').waitFor();
    await ben.waitForFunction(() => {
      const c = document.querySelector('#library-list canvas'),
        g = Object.assign(document.createElement('canvas'), { width: 16, height: 9 }).getContext('2d');
      g.drawImage(c, 0, 0, 16, 9);
      return g.getImageData(0, 0, 16, 9).data.some((v, i) => i % 4 < 3 && v > 40);
    });
    await shot(ben, 'library-try');
    await ben.keyboard.press('Escape');
    assert.equal(await ben.locator('#library-list canvas').count(), 0);
    assert.equal(await ben.locator('#scene-name').textContent(), before, 'trying leaves the show alone');
    await ana.keyboard.press('Escape');
    await ana.click('#library-open');
    await item(ana, 'Ana’s evening').getByText('4.0 of 5 from 1 person, used by 1').waitFor();
    await item(ana, 'Ana’s evening').getByText('“Lovely colours” ben, 4 ★').waitFor();
    await ana.selectOption('#library-order', 'stars');
    assert.match(await ana.locator('#library-list li').first().textContent(), /Ana’s evening/);
    await ana.selectOption('#library-order', 'new');

    // The link asks first.
    await ben.evaluate((hash) => (location.hash = hash), link.slice(link.indexOf('#')));
    await ben.locator('.look-ask').getByText('Add “My lanterns”?').waitFor();
    await ben.locator('.look-ask').getByRole('button', { name: 'Add look' }).click();
    await ben.waitForFunction(() => document.querySelector('#scene-name').textContent === 'My lanterns');
    await ben.evaluate(() => (location.hash = '#library=verse-and-chorus'));
    await ben.locator('.look-ask').getByRole('button', { name: 'Open show' }).click();
    await ben.waitForFunction(() => document.querySelector('#show-name').value === 'Verse and chorus');

    // Handing in: a look without a name to credit is not ready.
    await ana.click('#library-add');
    await ana.selectOption('#library-where', 'community');
    assert.equal(await ana.locator('#library-form button[type=submit]').isDisabled(), true);
    await ana.fill('#library-author', 'Ana');
    await ana.selectOption('#library-licence', 'CC-BY-4.0');
    const [file] = await Promise.all([ana.waitForEvent('download'), ana.click('#library-form button[type=submit]')]);
    const saved = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
    assert.deepEqual([saved.format, saved.author, saved.licence], ['eidolarium-library-item', 'Ana', 'CC-BY-4.0']);

    // Out of the server library again.
    await item(ana, 'Ana’s evening').getByRole('button', { name: /^Remove/ }).click();
    await ana.locator('.look-ask').getByRole('button', { name: 'Remove' }).click();
    await item(ana, 'Ana’s evening').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.removeAllListeners('exit');
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
}
test().then(
  () => console.log('library-smoke: ok'),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
