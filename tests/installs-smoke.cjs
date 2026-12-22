// Installations: the launcher opens a show from a file, a kiosk link shows the
// program alone and leaves the saved show untouched, metrics and the command line
// answer, and the offline copy opens without the launcher. Starts its own launcher.
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio, savedShow } = require('./readiness.cjs');
const root = path.join(__dirname, '..');
const port = Number(process.env.EIDOLARIUM_INSTALL_PORT || 4877);
const url = 'http://127.0.0.1:' + port + '/';
const python = process.env.EIDOLARIUM_PYTHON || 'python3';

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-installs-'));
  const show = path.join(data, 'lobby.json');
  fs.copyFileSync(path.join(root, 'examples', 'five-windows.eidolarium.json'), show);
  const launcher = spawn(python, ['launch.py', '--no-browser', '--port', String(port), '--show', show], { cwd: root, env: { ...process.env, EIDOLARIUM_DATA: data }, stdio: 'ignore' });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(url + 'api/info').then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.locator('#show-name').fill('My own show');
    await p.locator('#show-name').press('Tab');
    assert.equal((await savedShow(p)).name, 'My own show');

    await p.goto(url + '?show=boot&cue=1&play=1&exhibit=1');
    await waitForStudio(p);
    const wanted = JSON.parse(fs.readFileSync(show, 'utf8'));
    assert.equal(await p.locator('#show-name').inputValue(), wanted.name);
    assert.equal(await p.locator('.ls-exhibit').isVisible(), true);
    assert.equal(await p.locator('.ls-hud').isVisible(), false);
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/exhibit.png' });
    await p.keyboard.press('Escape');
    await p.waitForTimeout(300);
    assert.equal(await p.locator('.ls-exhibit').count(), 1, 'a short Esc does nothing');

    // The command line and the metrics see the same studio.
    const cli = (...args) => execFileSync(python, ['eidolarium_cli.py', '--url', url, ...args], { cwd: root, encoding: 'utf8' });
    cli('wait', '--seconds', '20');
    // A command goes to the page in charge: wait until that is the new one.
    for (let i = 0; i < 40 && JSON.parse(cli('state')).state.show !== wanted.name; i++) await p.waitForTimeout(250);
    cli('action', 'blackout');
    let metrics = '';
    for (let i = 0; i < 40 && !/^eidolarium_blackout 1$/m.test(metrics); i++) {
      metrics = await (await fetch(url + 'api/metrics')).text();
      await p.waitForTimeout(250);
    }
    assert.match(metrics, /^eidolarium_blackout 1$/m);
    assert.match(metrics, /^eidolarium_studio_connected 1$/m);
    assert.equal(JSON.parse(cli('state')).state.show, wanted.name);
    assert.throws(() => execFileSync(python, ['eidolarium_cli.py', '--url', url, 'cue', '999999'], { cwd: root, stdio: 'ignore' }));

    await p.keyboard.down('Escape');
    await p.locator('.ls-exhibit').waitFor({ state: 'detached' });
    await p.keyboard.up('Escape');
    // The show from the link was never saved over the person's own.
    await p.goto(url + '#stage');
    await waitForStudio(p);
    assert.equal(await p.locator('#show-name').inputValue(), 'My own show');
    await p.evaluate(() => (location.hash = '#settings'));
    await p.locator('#settings-system').scrollIntoViewIfNeeded();
    await p.locator('#settings-system').getByText('Memory', { exact: true }).waitFor();
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#settings-system').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/system.png' });

    // The offline copy: the studio opens with the launcher gone.
    await p.locator('#setting-ui-offline').check();
    await p.getByText('now keeps a copy').first().waitFor();
    await p.waitForTimeout(500);
    await p.evaluate(() => (location.hash = '#stage'));
    await p.reload();
    await waitForStudio(p);
    launcher.kill();
    await new Promise((r) => launcher.once('exit', r));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    assert.equal(await p.locator('#show-name').inputValue(), 'My own show');
    assert.deepEqual(errors, []);
    console.log('Installs passed: show from a file, kiosk, command line, metrics, computer figures and offline copy.');
  } finally {
    launcher.kill();
    await browser.close();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
