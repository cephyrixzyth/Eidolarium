// Timed lyrics: found on LRCLIB (a stand-in here), following the computer's
// player and a stopwatch, shown on the stage display, and timed by hand. Start
// `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    let reading = { playing: false };
    const asked = [];
    await p.route('**/api/now-playing*', (r) => r.fulfill({ json: reading }));
    await p.route('https://lrclib.net/**', (r) => {
      asked.push(r.request().url());
      return r.fulfill({
        headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        json: [{ trackName: 'Halcyon', artistName: 'Orbital', duration: 100, plainLyrics: 'x', syncedLyrics: '[00:01.00]First words here\n[00:40.00]Second words here\n[01:20.00]Third words here' }],
      });
    });
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const status = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('.to-status').textContent), re, { timeout: 15000 });
    const note = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('.text-overlay [data-t=note]').textContent), re, { timeout: 15000 });
    await p.locator('.text-overlay > summary').click();
    await p.selectOption('#lyrics-clock', 'player');
    await p.check('#lyrics-words');
    await p.check('#lyrics-auto');

    // A new track in the computer's player is looked up and followed.
    reading = { playing: true, title: 'Halcyon', artist: 'Orbital', position: 45, duration: 101, age: 0 };
    await p.selectOption('#now-playing-source', 'system');
    await status('line 2 of 3');
    assert.equal(asked.length, 1);
    assert.match(asked[0], /track_name=Halcyon&artist_name=Orbital$/);
    // A jump in the player moves the line. Hide holds until the next line.
    reading = { ...reading, position: 85 };
    await status('line 3 of 3');
    await p.click('#text-clear');
    await p.waitForTimeout(1500);
    assert.match(await p.locator('.to-status').textContent(), /Hidden/);
    reading = { ...reading, position: 10 };
    await status('line 1 of 3');

    // Another track without lyrics clears them; the first comes back from this
    // computer without a second look-up.
    await p.uncheck('#lyrics-auto');
    reading = { playing: true, title: 'Other', artist: 'Someone', position: 45, duration: 90, age: 0 };
    await status('^Hidden$');
    assert.equal(await p.inputValue('.to-lyrics textarea'), '');
    reading = { playing: true, title: 'Halcyon', artist: 'Orbital', position: 45, duration: 101, age: 0 };
    await status('line 2 of 3');
    await note('from this computer');
    assert.equal(asked.length, 1);

    // Own words, timed by hand against the stopwatch.
    await p.selectOption('#now-playing-source', 'off');
    await p.selectOption('#lyrics-clock', 'watch');
    await p.fill('.to-lyrics textarea', 'one\ntwo');
    await p.click('#lyrics-time');
    await p.click('#lyrics-watch');
    await p.click('#text-next');
    await p.waitForTimeout(700);
    await p.click('#text-next');
    await p.click('#lyrics-time');
    await note('has its time');
    assert.match(await p.inputValue('.to-lyrics textarea'), /\[00:0\d\.\d\d\]one\n\[00:0\d\.\d\d\]two$/);
    await status('line 2 of 2');
    // Started again, it begins with the first line.
    await p.click('#lyrics-watch');
    await p.click('#lyrics-watch');
    await status('line 1 of 2');
    // Words that move: the newest one in its own colour, alone on the picture.
    const accents = () => p.locator('#program').evaluate((c) => {
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 245 && d[i + 1] < 12 && d[i + 2] > 245) n++;
      return n;
    });
    await p.selectOption('#lyrics-clock', 'off');
    await p.goto(url + '#settings');
    await p.locator('#setting-text-moves').selectOption('single');
    await p.locator('#setting-text-accent').fill('#ff00ff');
    await p.goto(url + '#stage');
    await p.fill('[data-t=line]', 'Hold the light');
    await p.press('[data-t=line]', 'Enter');
    await p.waitForTimeout(2500);
    assert.ok((await accents()) > 300, 'the last word is on the picture');
    if (process.env.SHOT) await p.locator('#program').screenshot({ path: process.env.SHOT });
    await p.click('#text-clear');
    await p.waitForTimeout(800);
    assert.ok((await accents()) < 20, 'the word is gone');
    assert.deepEqual(errors, []);
    console.log('lyrics smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
