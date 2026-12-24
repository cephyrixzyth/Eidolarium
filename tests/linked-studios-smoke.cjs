// Linked studios: a lead and a backup, each with its own launcher and browser.
// The backup gets the show, follows a cue in the dark, and lights up when the
// lead goes away.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const root = path.join(__dirname, '..');
const first = Number(process.env.EIDOLARIUM_LINK_PORT || 4879);
const python = process.env.EIDOLARIUM_PYTHON || 'python3';

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-linked-'));
  const show = path.join(root, 'examples', 'five-windows.eidolarium.json');
  const launch = (i, more = []) => spawn(python, ['launch.py', '--no-browser', '--port', String(first + i), ...more], { cwd: root, env: { ...process.env, EIDOLARIUM_DATA: path.join(data, String(i)) }, stdio: 'ignore' });
  const launchers = [launch(0, ['--show', show]), launch(1)];
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const errors = [];
  const open = async (i) => {
    const url = 'http://127.0.0.1:' + (first + i) + '/';
    for (let n = 0; n < 60; n++) {
      if (await fetch(url + 'api/info').then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const p = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    p.setDefaultTimeout(30000);
    // Two studios share this computer, which may have no graphics card: a 4K show drawn at every
    // frame leaves them hardly any time to answer each other.
    await p.addInitScript(() => localStorage.getItem('eidolarium.settings.v1') || localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'quality.renderScale': 0.25, 'playback.fpsCap': '15' })));
    p.on('pageerror', (e) => errors.push(i + ': ' + e.message));
    await p.goto(url + (i ? '' : '?show=boot') + '#stage');
    await waitForStudio(p);
    return p;
  };
  const set = async (p, values) => {
    await p.evaluate(() => (location.hash = '#settings'));
    for (const [key, value] of Object.entries(values)) {
      const field = p.locator('#setting-' + key.replace('.', '-'));
      if (typeof value === 'boolean') await field.setChecked(value);
      else if (await field.evaluate((n) => n.tagName === 'SELECT')) await field.selectOption(value);
      else {
        await field.fill(String(value));
        await field.press('Tab');
      }
    }
  };
  // The brightest pixel of the program.
  const light = (p) => p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    g.drawImage(document.getElementById('program'), 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    let most = 0;
    for (let i = 0; i < d.length; i += 4) most = Math.max(most, d[i], d[i + 1], d[i + 2]);
    return most;
  });
  try {
    const lead = await open(0);
    const backup = await open(1);
    const remotePort = 20000 + Math.floor(Math.random() * 11000);
    await set(backup, { 'bridge.remotePort': remotePort, 'bridge.pin': '24680', 'bridge.remoteEnabled': true, 'studios.takeover': 3 });
    await set(lead, { 'studios.role': 'lead', 'studios.addresses': '127.0.0.1:' + remotePort, 'studios.pin': '24680' });
    // Last, because a backup that hears no lead takes over after a minute.
    await set(backup, { 'studios.role': 'backup' });
    await backup.locator('#standby-banner').waitFor();
    const row = lead.locator('.studio-list li[data-ok="true"]');
    await row.filter({ hasText: 'standing by' }).waitFor();

    const name = await lead.inputValue('#show-name');
    await lead.getByRole('button', { name: 'Send this show to them' }).click();
    await backup.waitForFunction((n) => document.getElementById('show-name').value === n, name);
    await row.filter({ hasText: name }).waitFor();
    if (process.env.EIDOLARIUM_SHOTS) {
      await lead.locator('#settings-studio-links').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/studios-lead.png' });
      await backup.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/studios-backup.png' });
    }

    // A cue on the lead arrives, in the dark.
    await lead.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify({ type: 'cue', index: 2 }) }));
    await row.filter({ hasText: 'cue 3' }).waitFor();
    assert.ok((await light(backup)) < 4, 'the backup is dark');

    // The lead goes away: the backup shows the same cue.
    await lead.context().close();
    launchers[0].kill();
    await backup.locator('#standby-banner').waitFor({ state: 'hidden' });
    for (let i = 0; i < 60 && (await light(backup)) < 20; i++) await backup.waitForTimeout(250);
    assert.ok((await light(backup)) >= 20, 'the backup is lit');
    // The browser tells its launcher five times a second at most, so the news can come after the light.
    let state;
    for (let i = 0; i < 60; i++) {
      state = await (await fetch('http://127.0.0.1:' + (first + 1) + '/api/state')).json();
      if (state.standby === false && state.cueIndex === 2) break;
      await backup.waitForTimeout(250);
    }
    assert.equal(state.cueIndex, 2);
    assert.equal(state.standby, false);
    await backup.getByRole('button', { name: 'Stand by again' }).click();
    await backup.locator('#standby-banner').waitFor();
    assert.deepEqual(errors, []);
    console.log('linked studios smoke passed');
  } finally {
    await browser.close();
    launchers.forEach((l) => l.kill());
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
