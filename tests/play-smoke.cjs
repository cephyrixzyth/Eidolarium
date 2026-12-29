// Play by hand: the pad, the letter keys, MIDI notes, emitters, loops and a tablet
// all show in the program; the picture tools bend it; what was made is in the show.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 12000); // Below the ports Linux hands out by itself.
const shots = process.env.EIDOLARIUM_SHOTS;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(20000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      const port = Object.assign(new EventTarget(), { type: 'input', id: 'keys', name: 'Keys', state: 'connected', open: async () => {}, close: async () => {} });
      const access = Object.assign(new EventTarget(), { inputs: new Map([['keys', port]]), outputs: new Map() });
      navigator.requestMIDIAccess = async () => access;
      window.midi = (...data) => port.dispatchEvent(Object.assign(new Event('midimessage'), { data: new Uint8Array(data) }));
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const pad = p.locator('#play-pad');
    assert.ok(await pad.isHidden(), 'playing is off at first');
    await p.check('#play-on');
    const slide = (id, v) =>
      p.locator('#play-' + id).evaluate((i, value) => {
        i.value = value;
        i.dispatchEvent(new Event('input', { bubbles: true }));
      }, v);
    // One pure green, so that it can be told from the scene.
    const greenBrush = async () => {
      await p.click('#play-instrument-1');
      for (const [id, v] of [['hue', 0.33], ['hueSpread', 0], ['size', 0.9], ['length', 0.4], ['release', 0.1], ['throw', 0]]) await slide(id, v);
    };
    await greenBrush();
    const picture = () =>
      p.evaluate(() => {
        const t = Object.assign(document.createElement('canvas'), { width: 96, height: 54 }).getContext('2d', { willReadFrequently: true });
        t.drawImage(document.querySelector('#program'), 0, 0, 96, 54);
        return [...t.getImageData(0, 0, 96, 54).data];
      });
    const green = async () => {
      const d = await picture();
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 70 && d[i + 1] > d[i] * 1.6 && d[i + 1] > d[i + 2] * 1.6) n++;
      return n;
    };
    const until = async (check, what) => {
      let v;
      for (let i = 0; i < 100; i++) {
        if (check((v = await green()))) return v;
        await p.waitForTimeout(100);
      }
      throw Error(what + ': ' + v);
    };
    const shown = (what) => until((v) => v > 40, what),
      gone = (what) => until((v) => v < 5, what);
    const at = async (x, y) => {
      const b = await pad.boundingBox();
      return [b.x + b.width * x, b.y + b.height * y];
    };
    const wave = async (page = p, where = at) => {
      for (let i = 1; i <= 8; i++) await page.mouse.move(...(await where(0.2 + 0.07 * i, 0.5 + 0.25 * Math.sin(i))));
    };
    await gone('nothing is played yet');

    // The pad: it shows while it is held, and fades once let go.
    await pad.scrollIntoViewIfNeeded();
    await p.mouse.move(...(await at(0.2, 0.5)));
    await p.mouse.down();
    await wave();
    await shown('the stroke is in the program');
    await p.mouse.up();
    await gone('and fades');

    // The browser takes the graphics away for good when a page asks for too many.
    await p.evaluate(() => {
      window.crowd = Array.from({ length: 16 }, () => document.createElement('canvas').getContext('webgl2'));
      for (const gl of window.crowd) gl?.getExtension('WEBGL_lose_context').loseContext();
    });
    await p.waitForTimeout(700);
    await p.mouse.move(...(await at(0.2, 0.5)));
    await p.mouse.down();
    await wave();
    await shown('it plays again after its graphics were taken');
    await p.mouse.up();
    await gone('and fades again');

    // The letter keys, and Space to hold. The studio's own shortcuts wait.
    await p.click('#play-keys');
    const paused = await p.locator('#play').getAttribute('aria-label');
    await slide('size', 1);
    await p.selectOption('#play-look', 'petals');
    await p.keyboard.down('KeyG');
    await shown('a key plays');
    await p.keyboard.down('Space');
    await p.keyboard.up('KeyG');
    await p.waitForTimeout(700);
    await shown('Space holds it');
    await p.keyboard.up('Space');
    await gone('until it comes up');
    assert.equal(await p.locator('#play').getAttribute('aria-label'), paused, 'Space did not pause the show');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#play-keys').getAttribute('aria-pressed'), 'false');

    // MIDI notes.
    await p.selectOption('#play-midi', 'any');
    await p.waitForTimeout(500);
    await p.evaluate(() => window.midi(0x90, 60, 100));
    await shown('a note plays');
    await p.evaluate(() => window.midi(0x80, 60, 0));
    await gone('until the key comes up');

    // An LFO that is added, and starts again on each note.
    await p.click('#lfo-add');
    await p.locator('#lfo-5-on').waitFor();
    await p.selectOption('#lfo-5-target', 'fx.zoom');
    await p.locator('.perf-lfo-more summary').last().click();
    await p.selectOption('#lfo-5-run', 'once');

    // An emitter goes on by itself until it is tapped.
    await p.click('#play-pin');
    await pad.scrollIntoViewIfNeeded();
    await p.mouse.click(...(await at(0.5, 0.5)));
    await shown('an emitter plays');
    await p.waitForTimeout(800);
    await shown('and goes on');
    if (shots) await p.locator('#play-panel').screenshot({ path: shots + '/play-panel.png' });
    await p.mouse.click(...(await at(0.5, 0.5)));
    await gone('a tap takes it away');
    await p.mouse.click(...(await at(0.3, 0.4)));
    await p.click('#play-pin');

    // An instrument of one's own.
    await p.fill('#play-name', 'Green flower');
    await p.click('#play-save');
    await p.locator('#play-instrument-13', { hasText: 'Green flower' }).waitFor();
    await p.click('#play-instrument-2');
    assert.equal(await p.inputValue('#play-look'), 'bristles');
    await p.click('#play-instrument-13');
    assert.equal(await p.inputValue('#play-look'), 'petals');
    await p.click('#play-unpin');
    await gone('all emitters are gone');

    // A loop as long as it was played.
    await greenBrush();
    await p.click('#play-record');
    await pad.scrollIntoViewIfNeeded();
    await p.mouse.move(...(await at(0.2, 0.5)));
    await p.mouse.down();
    await wave();
    await p.mouse.up();
    await p.waitForTimeout(1500);
    await p.click('#play-record');
    await p.locator('.play-loop').waitFor();
    for (let i = 0; i < 2; i++) {
      await shown('the loop plays, turn ' + (i + 1));
      await gone('and rests, turn ' + (i + 1));
    }

    // All of it is in the show, and playing is off when it opens again.
    const saved = (await savedShow(p)).play;
    assert.equal(saved.instruments[0].name, 'Green flower');
    assert.equal(saved.loops.length, 1);
    assert.notEqual(saved.armed, true);
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.isChecked('#play-on'), false);
    assert.equal(await p.inputValue('#lfo-5-run'), 'once');
    await p.check('#play-on');
    await shown('the loop is back');
    await p.locator('.play-loops .icon-button').click();
    await gone('the loop is removed');

    // The picture tools bend a picture that stands still, and 0 leaves it bent.
    await p.click('#play');
    await p.waitForTimeout(600);
    await p.selectOption('#play-look', 'bulge');
    await slide('settle', 0);
    const before = await picture();
    await pad.scrollIntoViewIfNeeded();
    await p.mouse.move(...(await at(0.45, 0.5)));
    await p.mouse.down();
    await p.waitForTimeout(1200);
    await p.mouse.up();
    await p.waitForTimeout(400);
    const far = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
    const bent = await picture();
    assert.ok(far(before, bent) > 2, 'the picture is bent: ' + far(before, bent));
    if (shots) await p.locator('#monitor-screen').screenshot({ path: shots + '/play-bulge.png' });
    await p.click('#play-clear');
    await p.waitForTimeout(400);
    assert.ok(far(before, await picture()) < far(before, bent) / 4, 'and straight again after Clear');
    await p.click('#play');
    await greenBrush();
    await p.uncheck('#play-on');

    // The tablet.
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.fill('#setting-bridge-pin', '24680');
    await p.press('#setting-bridge-pin', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin strong', { hasText: '24680' }).waitFor();
    await p.goto(url + '#stage');
    const r = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true });
    r.setDefaultTimeout(20000);
    r.on('pageerror', (e) => errors.push('remote: ' + e.message));
    await r.goto('http://127.0.0.1:' + remotePort + '/');
    await r.fill('#pin', '24680');
    await r.click('#login button');
    await r.locator('#app').waitFor();
    assert.ok(await r.locator('#play-pad').isHidden());
    await r.check('#play-on');
    await r.locator('#play-pad').waitFor();
    await p.waitForFunction(() => document.querySelector('#play-on').checked);
    await r.click('#play-large');
    const b = await r.locator('#play-pad').boundingBox();
    assert.ok(b.width > 800, 'the large pad fills the tablet: ' + b.width);
    const there = (x, y) => [b.x + b.width * x, b.y + b.height * y];
    await r.mouse.move(...there(0.2, 0.5));
    await r.mouse.down();
    await wave(r, there);
    await shown('the tablet plays');
    // The program is under the player's hand.
    await r.waitForFunction(() => {
      const c = document.querySelector('#play-view');
      return c.width > 300 && [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].some((v, i) => i % 4 === 1 && v > 100);
    });
    if (shots) await r.screenshot({ path: shots + '/play-tablet.png' });
    // A finger that rests is still there after the three seconds that count as gone.
    await p.waitForTimeout(3600);
    await shown('a resting finger is still held');
    await r.mouse.up();
    await gone('until it is lifted');
    await r.selectOption('#play-instrument', { label: 'Ring tunnel' });
    await p.waitForFunction(() => document.querySelector('#play-look').value === 'rings');
    await r.click('#play-record');
    await r.locator('#play-record[aria-pressed="true"]').waitFor();
    await r.mouse.move(...there(0.5, 0.5));
    await r.mouse.down();
    await r.mouse.up();
    await r.click('#play-record');
    await p.locator('.play-loop').waitFor();
    assert.deepEqual(errors, []);
    console.log('play by hand smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
