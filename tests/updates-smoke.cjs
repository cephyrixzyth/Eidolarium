// Updates end to end: a copy of the studio finds a newer release on a stand-in
// server, downloads it, restarts into it from the page, and the show is still
// there. Also the --app window: the launcher stops when it closes.
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio, savedShow } = require('./readiness.cjs');
const root = path.join(__dirname, '..');
const port = Number(process.env.EIDOLARIUM_UPDATE_PORT || 4879);
const url = 'http://127.0.0.1:' + port + '/';
const python = process.env.EIDOLARIUM_PYTHON || 'python3';

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-updates-'));
  const app = path.join(temp, 'eidolarium');
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter((f) => f && !/^(tests|\.github|unraid|companion)\//.test(f) && fs.existsSync(path.join(root, f)));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true });
    fs.copyFileSync(path.join(root, f), path.join(app, f));
  }
  // The next version: the same studio with one word changed.
  const zip = path.join(temp, 'Eidolarium-v99.0.0-portable.zip');
  fs.writeFileSync(path.join(app, 'VERSION'), '99.0.0\n');
  execFileSync(python, ['-m', 'zipfile', '-c', zip, 'eidolarium/'], { cwd: temp });
  fs.writeFileSync(path.join(app, 'VERSION'), '1.0.0\n');
  const body = fs.readFileSync(zip);
  const site = http.createServer((q, r) => {
    if (q.url === '/latest')
      r.end(JSON.stringify({ tag_name: 'v99.0.0', assets: [{ name: path.basename(zip), digest: 'sha256:' + crypto.createHash('sha256').update(body).digest('hex'), browser_download_url: 'http://127.0.0.1:' + site.address().port + '/zip' }] }));
    else r.end(body);
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const env = { ...process.env, EIDOLARIUM_DATA: path.join(temp, 'data'), EIDOLARIUM_UPDATE_URL: 'http://127.0.0.1:' + site.address().port + '/latest' };
  const launcher = spawn(python, ['launch.py', '--no-browser', '--port', String(port)], { cwd: app, env, stdio: 'inherit' });
  const up = async () => {
    for (let i = 0; i < 80; i++) {
      if (await fetch(url + 'api/info').then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('The launcher did not answer.');
  };
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let window = null;
  try {
    await up();
    const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.locator('#show-name').fill('My own show');
    await p.locator('#show-name').press('Tab');
    assert.equal((await savedShow(p)).name, 'My own show');
    await p.evaluate(() => (location.hash = '#settings'));
    const panel = p.locator('#settings-version');
    await panel.scrollIntoViewIfNeeded();
    await panel.getByText('This is version 1.0.0.').waitFor();
    assert.equal(await p.locator('#update-restart').isVisible(), false);
    await p.locator('#update-check').click();
    await panel.getByText('Version 99.0.0 is out.').waitFor();
    await p.locator('#update-download').click();
    await panel.getByText('Version 99.0.0 is ready.').waitFor();
    if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/version.png' });
    assert.equal(fs.readFileSync(path.join(app, 'VERSION'), 'utf8').trim(), '1.0.0', 'nothing changes under a running studio');
    await Promise.all([p.waitForEvent('load', { timeout: 60000 }), p.locator('#update-restart').click()]);
    await p.evaluate(() => (location.hash = '#stage'));
    await waitForStudio(p);
    assert.equal(fs.readFileSync(path.join(app, 'VERSION'), 'utf8').trim(), '99.0.0');
    assert.equal(await p.locator('#show-name').inputValue(), 'My own show');
    await p.evaluate(() => (location.hash = '#settings'));
    await p.locator('#settings-version').scrollIntoViewIfNeeded();
    await p.locator('#settings-version').getByText('This is version 99.0.0.').waitFor();
    await p.locator('#settings-version').getByText('Version 1.0.0 is kept.').waitFor();
    assert.deepEqual(errors, []);
    // Another page or site can't make the launcher do this.
    const bare = await fetch(url + 'api/update', { method: 'POST', body: '{"do":"restart"}' });
    assert.equal(bare.status, 403);

    // A stand-in for the browser of --app: it closes after nine seconds.
    const fake = path.join(temp, 'browser');
    fs.writeFileSync(fake, '#!/bin/sh\necho "$@" > "' + temp + '/opened"\nsleep 9\n', { mode: 0o755 });
    window = spawn(python, ['launch.py', '--app', '--port', String(port + 1), '--log', path.join(temp, 'log.txt')], { cwd: app, env: { ...env, EIDOLARIUM_BROWSER: fake }, stdio: 'ignore' });
    const code = await new Promise((r) => window.once('exit', r));
    assert.equal(code, 0);
    assert.match(fs.readFileSync(path.join(temp, 'opened'), 'utf8'), new RegExp('--app=http://127.0.0.1:' + (port + 1)));
    assert.match(fs.readFileSync(path.join(temp, 'log.txt'), 'utf8'), /is ready at/);
    console.log('Updates passed: found, downloaded, restarted into, the show kept, and the --app window.');
  } finally {
    launcher.kill();
    window?.kill();
    site.close();
    await browser.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
