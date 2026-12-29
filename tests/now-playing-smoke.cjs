// Now playing: a track sent over the REST API goes on screen and, once armed,
// takes the cue its rule names; a paused player keeps the track. Start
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
    await p.route('**/api/now-playing*', (r) => r.fulfill({ json: reading }));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const track = p.locator('#now-playing-track');
    const live = p.locator('.cue-row[aria-current]');
    const send = (title, artist) =>
      p.evaluate(
        (body) => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify(body) }).then((r) => r.status),
        { type: 'track', title, artist },
      );
    await p.locator('#now-playing-panel').scrollIntoViewIfNeeded();
    await p.check('#now-playing-show');
    await p.fill('#now-playing-seconds', '0');
    await p.dispatchEvent('#now-playing-seconds', 'change');

    // Sent over REST: named in the panel and put on screen; no cue while disarmed.
    assert.equal(await send('Halcyon', 'Orbital'), 200);
    await p.waitForFunction(() => document.getElementById('now-playing-track').textContent === 'Orbital - Halcyon');
    await p.waitForFunction(() => /Orbital - Halcyon/.test(document.getElementById('now-playing-track').textContent));
    assert.equal(await live.count(), 0);

    // A rule made from the present track takes cue 2 when that track comes round again.
    await p.click('#now-playing-add');
    const row = p.locator('#now-playing-rules .trigger-row').first();
    assert.equal(await row.locator('input[type=text]').inputValue(), 'Orbital - Halcyon');
    await row.locator('select').nth(1).selectOption('1');
    await p.check('#now-playing-armed');
    await send('Belfast', 'Orbital');
    await p.waitForFunction(() => /Belfast/.test(document.getElementById('now-playing-track').textContent));
    assert.equal(await live.count(), 0, 'no rule for this track');
    await send('Halcyon', 'Orbital');
    await p.waitForFunction(() => [...document.querySelectorAll('.cue-row')].findIndex((r) => r.hasAttribute('aria-current')) === 1);

    // The computer's own player: read, then paused.
    reading = { playing: true, title: 'Roygbiv', artist: 'Boards of Canada' };
    await p.selectOption('#now-playing-source', 'system');
    await p.waitForFunction(() => /Roygbiv/.test(document.getElementById('now-playing-track').textContent), null, { timeout: 10000 });
    // One typed since then stays, although the player still reports its own.
    await p.fill('#now-playing-typed', 'Plaid - Eyen');
    await p.press('#now-playing-typed', 'Enter');
    await p.waitForTimeout(4000);
    assert.equal(await track.textContent(), 'Plaid - Eyen');
    reading = { playing: false, title: 'Roygbiv' };
    await p.waitForFunction(() => document.getElementById('now-playing-status').textContent === 'The player is paused.');

    // The next track brings its cover: beside the title, as an overlay and as the colour theme.
    const red = await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }),
        g = c.getContext('2d');
      g.fillStyle = '#c81e28';
      g.fillRect(0, 0, 60, 60);
      return c.toDataURL('image/png').split(',')[1];
    });
    await p.route('**/api/now-playing/cover/*', (r) => r.fulfill({ contentType: 'image/png', body: Buffer.from(red, 'base64') }));
    reading = { playing: true, title: 'Rubycon', artist: 'Tangerine Dream', cover: 'aaaabbbbccccdddd' };
    await p.locator('#now-playing-cover canvas').waitFor();
    assert.equal(await p.locator('#now-playing-cover canvas').getAttribute('width'), '60');
    await p.uncheck('#now-playing-show');
    await p.selectOption('#overlay-kind', 'cover');
    await p.click('#overlay-add');
    await p.getByRole('button', { name: 'Cover art of the track on screen' }).click();
    const seen = await p.waitForFunction(() => {
      const c = document.getElementById('program');
      const [r, g, b] = c.getContext('2d').getImageData(Math.round(0.12 * c.width), Math.round(0.78 * c.height), 1, 1).data;
      return r > 170 && g < 60 && b < 70;
    });
    assert.ok(seen);
    // A track without one takes the cover away.
    reading = { playing: true, title: 'Stratosfear', artist: 'Tangerine Dream' };
    await p.waitForFunction(() => document.getElementById('now-playing-cover').hidden);
    await p.waitForTimeout(500);
    await p.check('#now-playing-show');

    // Reopened, the rule is there and disarmed.
    await p.waitForTimeout(500);
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.locator('#now-playing-rules .trigger-row').count(), 1);
    assert.equal(await p.isChecked('#now-playing-armed'), false);
    assert.equal(await p.isChecked('#now-playing-show'), true);
    if (process.env.SHOT) await p.locator('#now-playing-panel').screenshot({ path: process.env.SHOT });
    assert.deepEqual(errors, []);
    console.log('now playing smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
