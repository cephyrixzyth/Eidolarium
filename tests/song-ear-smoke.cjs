// Naming songs by ear: files are learned, a song that reaches the microphone is
// named, a rule takes its cue, and a song is learned from what is playing.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const { inRoom, madeSong, wav } = await import('./fixtures/made-song.mjs');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ear-'));
  const songs = ['Ana - First Light', 'Bo - Second Wind', 'Cy - Third Rail'].map((name, i) => {
    const file = path.join(folder, name + '.wav');
    fs.writeFileSync(file, wav(madeSong(i + 1, 40)));
    return file;
  });
  const mic = path.join(folder, 'mic.wav');
  fs.writeFileSync(mic, wav(inRoom(madeSong(2, 40), 2)));
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + mic],
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['microphone'] });
    const p = await context.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const status = (words) => p.waitForFunction((w) => [...document.querySelectorAll('#now-playing-status, #ear-status')].some((e) => e.textContent.includes(w)), words, { timeout: 30000 });
    await p.selectOption('#now-playing-source', 'listen');
    await status('It knows no songs yet');
    await p.setInputFiles('#ear-files', songs);
    await status('Learned 3 songs.');
    assert.equal(await p.locator('#ear-songs li').count(), 3);
    await status('live audio input');
    await p.click('#now-playing-add');
    const row = p.locator('#now-playing-rules .trigger-row').first();
    await row.locator('input[type=text]').fill('second wind');
    await row.locator('select').nth(1).selectOption('1');
    await p.check('#now-playing-armed');
    await p.selectOption('#audio-source', 'mic');
    await p.waitForFunction(() => document.getElementById('now-playing-track').textContent === 'Bo - Second Wind', null, { timeout: 40000 });
    await p.waitForFunction(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.hasAttribute('aria-current')) === 1);
    if (process.env.EIDOLARIUM_SHOT) await p.locator('#now-playing-panel').screenshot({ path: process.env.EIDOLARIUM_SHOT });

    // The songs are still known after a reload. One can be forgotten, and learned from the input.
    await p.reload();
    await waitForStudio(p);
    await p.locator('#ear-songs li', { hasText: 'Second Wind' }).locator('button').click();
    await p.waitForFunction(() => document.querySelectorAll('#ear-songs li').length === 2);
    await p.selectOption('#audio-source', 'mic');
    await p.fill('#ear-learn-name', 'Dee - From the Room');
    await p.click('#ear-learn');
    await status(': 20 s.');
    await p.click('#ear-learn');
    await status('Learned “Dee - From the Room”.');
    await p.waitForFunction(() => document.getElementById('now-playing-track').textContent === 'Dee - From the Room', null, { timeout: 60000 });
    assert.deepEqual(errors, []);
    console.log('song ear smoke passed');
  } finally {
    await browser.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
