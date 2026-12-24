// The welcome of a first visit and the walkthroughs: without sign-in, and for an
// administrator and a user of a server with sign-in. Starts its own servers.
//   node tests/walkthrough-smoke.cjs
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForStudio } = require('./readiness.cjs');

const root = path.resolve(__dirname, '..');
const shots = process.env.EIDOLARIUM_SHOTS;
const python = ['python3', 'python', 'py'].find((cmd) => spawnSync(cmd, ['--version'], { timeout: 3000 }).status === 0);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-walk-'));
const servers = [];

async function serve(...args) {
  const port = 21000 + Math.floor(Math.random() * 20000);
  const server = spawn(python, ['launch.py', '--web-only', '--no-browser', '--port', String(port), ...args], {
    cwd: root,
    env: { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_ADMIN_USER: 'admin', EIDOLARIUM_ADMIN_PASSWORD: 'admin password' },
  });
  servers.push(server);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
    server.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  return `http://127.0.0.1:${port}/`;
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  // A person's browser: the welcome stays away from one that a script runs.
  async function visitor(viewport = { width: 1280, height: 860 }) {
    const context = await browser.newContext({ viewport });
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.shot = (name) => shots && page.screenshot({ path: shots + '/walk-' + name + '.png' });
    return page;
  }
  async function signIn(page, url, name, password) {
    await page.goto(url);
    await page.fill('#username', name);
    await page.fill('#password', password);
    await page.click('#submit');
    await page.waitForURL((u) => !u.pathname.endsWith('login.html'));
    await waitForStudio(page);
  }
  // Presses Next to the end; the titles it passed.
  async function walk(page, name) {
    const titles = [], size = page.viewportSize();
    for (;;) {
      await page.waitForFunction((last) => {
        const t = document.getElementById('guide-title');
        return t?.getClientRects().length && t.textContent !== last;
      }, titles.at(-1));
      const title = await page.locator('#guide-title').textContent();
      titles.push(title);
      // A list that fills in a moment later moves the note along.
      await page.waitForTimeout(300);
      const box = await page.locator('#guide-note').boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height, title + ' is off screen: ' + JSON.stringify(box));
      assert.equal(await page.locator('.guide-hidden').count(), 0, title);
      await page.shot(name + '-' + String(titles.length).padStart(2, '0'));
      const next = page.locator('#guide-note').getByRole('button', { name: 'Next' });
      if (!(await next.count())) break;
      await next.click();
    }
    await page.locator('#guide-note').getByRole('button', { name: 'Done' }).click();
    assert.equal(await page.locator('#guide-note').isVisible(), false);
    return titles;
  }
  const welcome = (page) => page.locator('#walkthrough');
  try {
    const open = await serve();
    const secured = await serve('--accounts');

    // Without sign-in: offered at once, and skipping it is for good.
    let page = await visitor();
    await page.goto(open);
    await waitForStudio(page);
    await welcome(page).waitFor();
    assert.equal(await page.locator('#walk-title').textContent(), 'Welcome to Eidolarium');
    assert.equal(await page.locator('#walk-server').count(), 1);
    await page.shot('welcome');
    await page.click('#walk-skip');
    assert.equal(await welcome(page).isVisible(), false);
    await page.reload();
    await waitForStudio(page);
    await page.waitForTimeout(800);
    assert.equal(await welcome(page).isVisible(), false);

    // Looking after this computer, from the Start window.
    await page.click('#start-open');
    await page.click('#start-tour');
    assert.equal(await page.locator('#walk-skip').count(), 0);
    await page.click('#walk-server');
    let titles = await walk(page, 'computer');
    assert.equal(titles[0], 'There is no sign-in here');
    assert.ok(!titles.includes('Add people'));

    // Stopping keeps the place, over a reload too. Back and Skip part work.
    await page.click('#start-open');
    await page.click('#start-tour');
    await page.getByRole('button', { name: 'Building a show', exact: true }).click();
    const title = (text) => page.waitForFunction((t) => document.getElementById('guide-title')?.textContent === t, text);
    await title('Add cues');
    await page.getByRole('button', { name: 'Back', exact: true }).last().click();
    await title('Preset editor');
    await page.getByRole('button', { name: 'Skip part' }).click();
    await title('Add cues');
    await page.getByRole('button', { name: 'Skip part' }).click();
    await title('Projection');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#guide-note').isVisible(), false);
    // waitForStudio looks for the Live stage.
    await page.evaluate(() => (location.hash = 'stage'));
    await page.reload();
    await waitForStudio(page);
    await page.click('#start-open');
    await page.click('#start-tour');
    await page.shot('resume');
    await page.click('#walk-resume');
    await title('Projection');
    await page.keyboard.press('Escape');

    // The Simple view leaves out what it hides.
    await page.click('#ui-depth');
    await page.click('#start-open');
    await page.click('#start-tour');
    await page.click('#walk-studio');
    titles = await walk(page, 'simple');
    assert.ok(titles.includes('Looks') && !titles.includes('Overlays') && !titles.includes('Scene workshop'), titles.join(', '));
    await page.context().close();

    // From a link it stays away.
    page = await visitor();
    await page.goto(open + '?show=five-windows');
    await waitForStudio(page);
    await page.waitForTimeout(800);
    assert.equal(await welcome(page).isVisible(), false);
    await page.context().close();

    // The administrator: people, in the My shows window.
    page = await visitor();
    await signIn(page, secured, 'admin', 'admin password');
    await welcome(page).waitFor();
    assert.equal(await page.locator('#walk-title').textContent(), 'Welcome to Eidolarium, admin');
    await page.shot('welcome-admin');
    await page.click('#walk-server');
    titles = await walk(page, 'admin');
    assert.deepEqual(titles.slice(0, 2), ['Add people', 'Who can sign in']);
    assert.ok(!titles.includes('There is no sign-in here'));
    assert.equal(await page.locator('#account-dialog').evaluate((d) => d.open), false);
    // Escape inside that window ends the walkthrough and closes it.
    await page.click('#start-open');
    await page.click('#start-tour');
    await page.click('#walk-server');
    await title('Add people');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('account-dialog').open);
    assert.equal(await page.locator('#guide-note').isVisible(), false);
    // The window still works, with the people put away again.
    await page.click('#account-shows');
    assert.equal(await page.locator('.account-people').isVisible(), false);
    await page.locator('#account-people-toggle').click();
    const form = page.locator('.account-people form');
    await form.locator('input').nth(0).fill('guest');
    await form.locator('input').nth(1).fill('guest password');
    await form.getByRole('button', { name: 'Add person' }).click();
    await page.waitForSelector('.account-people li:has-text("guest")');
    await page.getByRole('button', { name: 'Sign out', exact: true }).last().click();
    await page.waitForURL(/login\.html/);

    // Somebody else in the same browser is asked for themselves, and gets no server part.
    await page.fill('#username', 'guest');
    await page.fill('#password', 'guest password');
    await page.click('#submit');
    await waitForStudio(page);
    await welcome(page).waitFor();
    assert.equal(await page.locator('#walk-server').count(), 0);
    await page.click('#walk-studio');
    titles = await walk(page, 'user');
    assert.ok(titles.includes('My shows') && titles.includes('Your account'));
    assert.equal(titles.length, 34);

    // In another browser their show follows them, and nobody welcomes them again.
    const copied = page.waitForResponse((r) => r.url().endsWith('/account/draft') && r.request().method() === 'POST' && r.ok(), { timeout: 30000 });
    await page.locator('#show-name').fill('Guest night');
    await page.locator('#show-name').press('Tab');
    await copied;
    await page.context().close();
    page = await visitor();
    await signIn(page, secured, 'guest', 'guest password');
    await page.waitForFunction(() => document.getElementById('show-name').value === 'Guest night');
    await page.waitForTimeout(800);
    assert.equal(await welcome(page).isVisible(), false);
    await page.context().close();

    assert.deepEqual(errors, []);
    console.log('walkthrough-smoke: welcome, skip, resume, Simple view, owner, administrator and user passed');
  } finally {
    await browser.close();
    for (const s of servers) s.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
