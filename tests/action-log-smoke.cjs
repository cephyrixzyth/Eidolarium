// Action log: presses and control changes are logged, exported as JSON lines,
// and a log replays them. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.click('#blackout');
    await p.click('#blackout');
    await p.fill('#show-name', 'Not logged');
    await p.evaluate(() => (location.hash = '#settings'));
    await p.waitForSelector('#action-log-view');
    // Arrow keys on a closed select change it with a trusted event, like a person
    // (selectOption's events are synthetic and, rightly, not logged).
    await p.focus('#setting-ui-contrast');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('ArrowDown');
    assert.equal(await p.inputValue('#setting-ui-contrast'), 'high');
    await p.waitForFunction(() => /Contrast = high/.test(document.getElementById('action-log-view').textContent));
    const text = await p.textContent('#action-log-view');
    assert.match(text, /press Black out/);
    assert.match(text, /set {3}Contrast = high/);
    assert.doesNotMatch(text, /Not logged/);
    // Export.
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#action-log-export')]);
    const lines = require('node:fs').readFileSync(await dl.path(), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.ok(lines.some((l) => l.do === 'set' && l.id === 'setting-ui-contrast' && l.value === 'high'));
    // Replay a log that sets the contrast back to normal, as fast as possible.
    await p.selectOption('#action-log-speed', '1000');
    const chooser = p.waitForEvent('filechooser');
    await p.click('#action-log-replay');
    const log = [
      { t: 0, do: 'set', id: 'setting-ui-contrast', value: 'normal' },
      { t: 100, do: 'click', id: 'no-such-button' },
    ].map((e) => JSON.stringify(e)).join('\n');
    await (await chooser).setFiles({ name: 'replay.jsonl', mimeType: 'application/x-ndjson', buffer: Buffer.from(log) });
    await p.waitForFunction(() => /Replay finished/.test(document.getElementById('action-log-status').textContent));
    assert.match(await p.textContent('#action-log-status'), /Not found here: no-such-button/);
    assert.equal(await p.inputValue('#setting-ui-contrast'), 'normal');
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('high-contrast')), false);
    // Replayed steps are not logged again.
    assert.doesNotMatch(await p.textContent('#action-log-view'), /Contrast = normal/);
    await p.click('#action-log-clear');
    assert.match(await p.textContent('#action-log-count'), /^[01] action/);
    assert.deepEqual(errors, []);
    console.log('action log ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
