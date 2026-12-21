// Show safety: a scene that fails mid-show is skipped instead of pausing, every
// notice lands in the Recent messages list, and switching off the lights sends
// one dark frame so fixtures do not hold their last colours.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);

    // 1. A cue whose scene throws is skipped and the show keeps running.
    // The default show's third cue is Solar Fern; break that scene's palette.
    await p.evaluate(async () => {
      const { PRESETS } = await import('./synth.js');
      PRESETS.find((s) => s.id === 'solar-fern').colors = null;
    });
    await p.click('[data-page="cues"]');
    await p.click('#sequence');
    await p.click('[data-page="stage"]');
    await p.keyboard.press('ArrowRight');
    await p.keyboard.press('ArrowRight');
    await p.locator('#notice', { hasText: 'Solar Fern could not be drawn' }).waitFor({ timeout: 15000 });
    assert.match(await p.textContent('#notice'), /Skipped to the next cue/);
    await p.waitForFunction(() => document.getElementById('scene-name').textContent !== 'Solar Fern');
    assert.match(await p.textContent('#run-state'), /Running/, 'the show did not pause');
    assert.equal(await p.textContent('#sequence'), 'Stop sequence', 'the cue sequence is still running');

    // 2. The notice is in the Recent messages list, with an unread count until it is opened.
    await p.locator('#notice-log-count:not([hidden])').waitFor();
    await p.click('#notice-log-button');
    await p.locator('#notice-log-list li', { hasText: 'Solar Fern could not be drawn' }).waitFor();
    assert.equal(await p.isHidden('#notice-log-count'), true);
    await p.keyboard.press('Escape');
    assert.equal(await p.isHidden('#notice-log'), true);
    assert.equal(await p.isHidden('#notice-log-count'), true, 'read messages are no longer counted');
    await p.click('[data-page="cues"]');
    await p.click('#sequence');

    // 3. Lights: switching off Send to lights sends one dark frame to each lit universe.
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    const frames = [];
    await p.route('**/api/dmx', async (route) => {
      const body = route.request().postDataBuffer();
      const universes = [];
      let lit = false;
      for (let i = 0; i < body.length; ) {
        const length = body.readUInt16BE(i + 2);
        universes.push(body.readUInt16BE(i));
        lit ||= body.subarray(i + 4, i + 4 + length).some(Boolean);
        i += 4 + length;
      }
      frames.push({ universes, lit });
      await route.fulfill({ json: { ok: true, error: '', sent: universes } });
    });
    await p.click('#settings-fixtures button:has-text("Add light")');
    await p.check('#setting-dmx-enabled');
    await p.waitForFunction(() => document.querySelector('#settings-fixtures .cx-note')?.textContent.match(/^Sending \d/));
    assert.ok(frames.length > 0);
    const sentBefore = frames.length;
    await p.uncheck('#setting-dmx-enabled');
    await p.locator('#settings-fixtures', { hasText: 'The lights were blacked out.' }).waitFor();
    await p.waitForTimeout(300);
    // Frames already on their way may land first; the dark frame comes last and nothing follows it.
    const after = frames.slice(sentBefore);
    assert.equal(after.filter((f) => !f.lit).length, 1, 'one dark frame after switching off');
    assert.equal(after.at(-1).lit, false, 'nothing lights the fixtures again');
    assert.deepEqual(after.at(-1).universes, [0]);

    // With the setting off, lights hold their last look.
    await p.uncheck('#setting-dmx-releaseOnStop');
    await p.check('#setting-dmx-enabled');
    await p.waitForFunction(() => document.querySelector('#settings-fixtures .cx-note')?.textContent.match(/^Sending \d/));
    const held = frames.length;
    await p.uncheck('#setting-dmx-enabled');
    await p.waitForTimeout(500);
    assert.equal(frames.slice(held).filter((f) => !f.lit).length, 0, 'no dark frame when release is off');
    await p.check('#setting-dmx-releaseOnStop');
    await p.click('#settings-fixtures button:has-text("Remove")');
    await p.unrouteAll({ behavior: 'wait' });

    assert.deepEqual(errors, []);
    console.log('show-safety-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
