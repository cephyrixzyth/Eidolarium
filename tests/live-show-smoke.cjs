// Two people share a show and edit it at the same time, each in their own
// browser. Starts its own server with sign-in on and a throwaway accounts file.
//   node tests/live-show-smoke.cjs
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
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-live-'));
  const env = { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_ADMIN_USER: 'ana', EIDOLARIUM_ADMIN_PASSWORD: 'long enough' };
  const start = async () => {
    const server = spawn(python, ['launch.py', '--web-only', '--no-browser', '--accounts', '--port', String(port)], { cwd: root, env });
    server.stderr.resume();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
      server.stdout.on('data', (d) => String(d).includes('ready') && (clearTimeout(timer), resolve()));
      server.on('exit', (code) => reject(new Error('server exited ' + code)));
    });
    return server;
  };
  let server = await start();
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  const signIn = async (name, hash = '#stage') => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(name + ': ' + e.message));
    page.on('dialog', (d) => d.accept());
    await page.goto(url + hash);
    await page.fill('#username', name);
    await page.fill('#password', 'long enough');
    await page.click('#submit');
    await waitForStudio(page);
    await page.waitForSelector('#account-shows');
    return page;
  };
  try {
    const ana = await signIn('ana');
    await ana.evaluate(() =>
      fetch('/account/users/create', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Account': '1' }, body: JSON.stringify({ username: 'ben', password: 'long enough' }) }),
    );
    const ben = await signIn('ben');

    // Ana saves her show and shares it with Ben.
    await ana.fill('#show-name', 'Two hands');
    await ana.locator('#show-name').blur();
    await ana.click('#account-shows');
    await ana.getByRole('button', { name: /to my account/ }).click();
    const row = ana.locator('.account-list li:has-text("Two hands")');
    await row.getByRole('button', { name: 'Share' }).click();
    await row.getByLabel('Share with').selectOption('ben');
    await row.getByLabel('What they may do', { exact: true }).selectOption('edit');
    await row.locator('.account-share').getByRole('button', { name: 'Share', exact: true }).click();
    await row.getByRole('button', { name: 'Stop sharing' }).waitFor();
    await shot(ana, 'share');
    await row.getByRole('button', { name: 'Edit together' }).click();
    await ana.waitForSelector('#live-people:not([hidden])');

    // Ben finds it under Shared with me, and joins.
    await ben.click('#account-shows');
    const theirs = ben.locator('.account-list li:has-text("from ana")');
    await theirs.waitFor();
    assert.match(await theirs.textContent(), /being edited by ana/);
    await theirs.getByRole('button', { name: 'Join' }).click();
    await ben.waitForFunction(() => document.getElementById('show-name').value === 'Two hands');
    await ana.waitForFunction(() => document.querySelectorAll('#live-people .live-chip').length === 2);

    // Changes go both ways, and Ana's running cue keeps running from its new place.
    for (const p of [ana, ben]) await p.evaluate(() => (location.hash = '#cues'));
    const count = await ana.locator('.cue-row').count();
    await ana.locator('.cue-row').nth(1).locator('button[aria-label^="Run from"]').click();
    await ana.waitForFunction(() => document.querySelectorAll('.cue-row')[1].classList.contains('active'));
    await ana.locator('.cue-label').nth(0).fill('Doors');
    await ana.locator('.cue-label').nth(0).blur();
    await ben.waitForFunction(() => document.querySelector('.cue-label')?.value === 'Doors');
    // Ana is in the middle of typing a name while Ben moves her cue down.
    await ana.locator('.cue-label').nth(2).pressSequentially('Fina');
    await ben.waitForSelector('.live-box');
    await shot(ben, 'cues');
    await ben.locator('.cue-row').nth(0).locator('button[aria-label$="later"]').click();
    await ana.waitForFunction(() => document.querySelectorAll('.cue-label')[1].value === 'Doors');
    assert.equal(await ana.evaluate(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.classList.contains('active'))), 0);
    await ana.keyboard.type('le');
    await ana.keyboard.press('Tab');
    await ben.waitForFunction(() => document.querySelectorAll('.cue-label')[2].value === 'Finale');
    assert.equal(await ben.locator('.cue-row').count(), count);
    // Ana's Undo takes back her own change, not Ben's.
    await ana.click('#cue-undo');
    await ben.waitForFunction(() => document.querySelectorAll('.cue-label')[2].value === '');
    assert.equal(await ben.locator('.cue-label').nth(1).inputValue(), 'Doors');

    // Ana puts two cues into a nested timeline. Both open it, and Ben's change in it
    // reaches Ana, whose place in the timeline is kept.
    await ana.click('#nested-timelines > summary');
    await ana.fill('#nest-from', '2');
    await ana.fill('#nest-to', '3');
    await ana.fill('#nest-name', 'Verse');
    await ana.click('#nest-make');
    await ben.waitForFunction((n) => document.querySelectorAll('.cue-row').length === n, count - 1);
    for (const p of [ana, ben]) await p.getByRole('button', { name: 'Open the timeline of cue 2' }).click();
    await ana.locator('.cue-row').nth(0).locator('button[aria-label^="Run from"]').click();
    await ben.locator('.cue-row').nth(0).locator('button[aria-label$="later"]').click();
    await ana.waitForFunction(() => document.querySelectorAll('.cue-label')[1]?.value === 'Doors');
    assert.equal(await ana.evaluate(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.classList.contains('active'))), 1);
    await ben.click('#timeline-bar button');
    // Ben unpacks it while Ana still has it open; her page stays on the timeline.
    await ben.locator('.cue-row').nth(1).locator('.cue-opts-toggle').click();
    await ben.getByRole('button', { name: 'Cue 2: unpack into the list' }).click();
    await ana.waitForFunction(() => document.querySelector('#nested-list small').textContent.includes('not played yet'));
    assert.equal(await ana.locator('.cue-row').count(), 2);
    await ana.click('#timeline-bar button');
    await ana.waitForFunction((n) => document.querySelectorAll('.cue-row').length === n, count);
    await ana.locator('.cue-row').nth(2).locator('button[aria-label$="earlier"]').click();
    await ben.waitForFunction(() => document.querySelectorAll('.cue-label')[1].value === 'Doors');

    // The picture stays each person's own.
    const scene = await ben.locator('#scene-name').textContent();
    await ana.evaluate(() => (location.hash = '#stage'));
    await ana.locator('.scene-card').nth(5).click();
    await ana.waitForTimeout(700);
    assert.equal(await ben.locator('#scene-name').textContent(), scene);

    // Mapping: Ana sees where Ben points.
    for (const p of [ana, ben]) await p.evaluate(() => (location.hash = '#mapping'));
    const map = ben.locator('#mapping-page canvas:visible').first();
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    await ben.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await ben.mouse.move(box.x + box.width / 3, box.y + box.height / 3);
    await ana.waitForSelector('.live-arrow', { state: 'attached' });

    // One shader, two people typing in it.
    for (const p of [ana, ben]) {
      await p.evaluate(() => (location.hash = '#workshop'));
      await p.evaluate(async () => {
        const { mountShaderEditor } = await import('./shader-editor.js');
        const area = Object.assign(document.createElement('textarea'), { id: 'code-here', value: p_text() });
        function p_text() {
          return Array.from({ length: 9 }, (_, i) => 'line ' + i).join('\n');
        }
        document.querySelector('#workshop-page').prepend(area);
        window.applied = [];
        mountShaderEditor(area, { apply: (text) => window.applied.push(text), canvas: null });
      });
    }
    const together = (p) => p.locator('#workshop-page [data-s="together"]').first();
    await together(ana).selectOption('new');
    await ben.waitForFunction(() => document.querySelector('#workshop-page [data-s="together"]').options.length > 2);
    await together(ben).selectOption('on:ana');
    const typeAt = (p, line, text) =>
      p.evaluate(([line, text]) => {
        const area = document.getElementById('code-here');
        const at = area.value.indexOf('line ' + line);
        area.focus();
        area.setSelectionRange(at, at);
        document.execCommand('insertText', false, text);
      }, [line, text]);
    await Promise.all([typeAt(ana, 1, 'ANA '), typeAt(ben, 7, 'BEN ')]);
    for (const p of [ana, ben])
      await p.waitForFunction(() => /ANA line 1[^]*BEN line 7/.test(document.getElementById('code-here').value));
    await ana.keyboard.type('more ');
    await ben.waitForFunction(() => document.getElementById('code-here').value.includes('ANA more line 1'));

    // Ben holds the cue list; Ana's change to it is undone.
    await ben.click('#live-people');
    await ben.locator('.live-holds input[data-area="cues"]').check();
    await shot(ben, 'panel');
    await ana.click('#live-people');
    await ana.waitForFunction(() => document.getElementById('live-panel').textContent.includes('held by ben'));
    await ana.keyboard.press('Escape');
    await ana.evaluate(() => (location.hash = '#cues'));
    await ana.locator('.cue-label').nth(0).fill('Mine');
    await ana.locator('.cue-label').nth(0).blur();
    await ana.waitForFunction(() => document.getElementById('notice').textContent.includes('undone'));
    assert.equal(await ana.locator('.cue-label').nth(0).inputValue(), '');
    await ben.locator('.live-holds input[data-area="cues"]').uncheck();

    // The server starts again: both carry on, and nothing is lost.
    server.removeAllListeners('exit');
    server.kill('SIGINT');
    await new Promise((resolve) => server.on('exit', resolve));
    await ana.locator('.cue-label').nth(0).fill('Written while away');
    await ana.locator('.cue-label').nth(0).blur();
    server = await start();
    await ben.waitForFunction(() => document.querySelector('.cue-label').value === 'Written while away', null, { timeout: 40000 });

    // Leaving, and what the server kept.
    await ana.click('#live-people');
    await ana.click('#live-leave');
    await ana.waitForSelector('#live-people', { state: 'hidden' });
    const saved = await ana.evaluate(async () => (await fetch('/account/shows/open?name=Two%20hands')).json());
    assert.deepEqual(saved.cues.map((c) => c.label || '').slice(0, 2), ['Written while away', 'Doors']);

    // Ben opens a show of his own: he leaves, and the shared show stays as it was.
    await ben.evaluate(() => (location.hash = '#cues'));
    await ben.click('#live-people');
    await ben.click('#cue-example');
    await ben.locator('#start-window [data-example="twin-arch"]').click();
    await ben.waitForFunction(() => document.getElementById('show-name').value === 'Twin Arch');
    await ben.waitForSelector('#live-people', { state: 'hidden' });
    await ben.waitForTimeout(600);
    const kept = await ana.evaluate(async () => (await fetch('/account/shows/open?name=Two%20hands')).json());
    assert.deepEqual([kept.name, kept.cues.length], [saved.name, saved.cues.length]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.removeAllListeners('exit');
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
}
test().then(
  () => console.log('live-show-smoke: ok'),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
