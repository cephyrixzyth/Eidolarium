// What Play by hand costs on this computer's graphics card: every emitter and
// picture tool with six hands down and one moving, then a crowded picture.
// Start `python launch.py --no-browser` first, then: node tools/play-speed.cjs [folder for pictures]
// PLAY_SIZES=full,uhd  PLAY_SECONDS=2  PLAY_CAPPED=1 keeps the display's rate
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('../tests/readiness.cjs');
const fs = require('node:fs');
const path = require('node:path');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const folder = process.argv[2];
const seconds = Number(process.env.PLAY_SECONDS) || 2;
const sizes = (process.env.PLAY_SIZES || 'full,uhd').split(',');
const TURNS = 3;
const KEYS = ['KeyQ', 'KeyT', 'KeyP', 'KeyZ', 'KeyB'];

(async () => {
  const browser = await chromium.launch({
    headless: !!process.env.PLAY_HEADLESS,
    channel: process.env.PLAY_CHANNEL || undefined,
    args: ['--window-size=1500,1100', ...(process.env.PLAY_HEADLESS ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []), '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...(process.env.PLAY_CAPPED ? [] : ['--disable-frame-rate-limit', '--disable-gpu-vsync'])],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1460, height: 980 } });
    p.on('pageerror', (e) => console.log('ERROR', e.message));
    p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 300), m.location().url));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    console.log('graphics:', await p.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2'),
        info = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'no WebGL 2';
    }));
    const slide = (id, v) =>
      p.locator('#play-' + id).evaluate((i, value) => {
        i.value = value;
        i.dispatchEvent(new Event('input', { bubbles: true }));
      }, v);
    const pad = p.locator('#play-pad');
    // Gaps between frames for a while.
    const watch = (ms) => p.evaluate((ms) => new Promise((done) => {
      const gaps = [];
      let first = 0,
        last = 0;
      const frame = (now) => {
        if (last) gaps.push(now - last);
        else first = now;
        last = now;
        if (now - first < ms) return requestAnimationFrame(frame);
        done(gaps);
      };
      requestAnimationFrame(frame);
    }), ms);
    const at = (list, k) => [...list].sort((x, y) => x - y)[Math.min(list.length - 1, Math.floor(list.length * k))];
    const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
    // A mouse that is heard 250 times a second, also while the page is busy: as a real
    // one does, each event brings all the places since the last.
    const swing = (b, on) => p.evaluate(([b, on]) => {
      clearInterval(window.swinging);
      if (!on) return;
      const pad = document.querySelector('#play-pad'),
        from = performance.now(),
        event = (t) => new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', bubbles: true, clientX: b.x + b.width * (0.5 + 0.38 * Math.sin(t * 5)), clientY: b.y + b.height * (0.5 + 0.38 * Math.sin(t * 7.3)) });
      let heard = 0;
      window.swinging = setInterval(() => {
        const all = [];
        for (const now = performance.now() - from; heard < now; heard += 4) all.push(event(heard / 1000));
        if (!all.length) return;
        const e = all.at(-1);
        e.getCoalescedEvents = () => all;
        pad.dispatchEvent(e);
      }, 4);
    }, [b, on]);
    // The scene alone and with six hands, in quick turns, so that other work on the
    // computer weighs on both alike.
    async function measure(name) {
      const alone = [],
        played = [];
      await pad.scrollIntoViewIfNeeded();
      const b = await pad.boundingBox();
      for (let turn = 0; turn < TURNS; turn++) {
        await p.click('#play-clear');
        await p.waitForTimeout(150);
        alone.push(...(await watch((seconds * 1000) / TURNS)));
        await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await p.mouse.down();
        for (const k of KEYS) await p.keyboard.down(k);
        await p.waitForTimeout(200);
        await swing(b, true);
        const seen = watch((seconds * 1000) / TURNS);
        played.push(...(await seen));
        if (folder && !turn) {
          const data = await p.evaluate(() => document.querySelector('#program').toDataURL('image/jpeg', 0.9));
          fs.writeFileSync(path.join(folder, name.replace(/\W+/g, '-') + '.jpg'), Buffer.from(data.split(',')[1], 'base64'));
        }
        await swing(b, false);
        for (const k of KEYS) await p.keyboard.up(k);
        await p.mouse.up();
      }
      const [m0, m1] = [mean(alone), mean(played)];
      console.log(name.padEnd(24), 'alone', String(Math.round(1000 / m0)).padStart(4), 'fps, playing', String(Math.round(1000 / m1)).padStart(4), 'fps, costs', (m1 - m0).toFixed(1).padStart(5), 'ms (middle', (at(played, 0.5) - at(alone, 0.5)).toFixed(1) + '), 95%', at(alone, 0.95).toFixed(1), '/', at(played, 0.95).toFixed(1), 'ms');
    }
    for (const size of sizes) {
      await p.selectOption('#resolution', size);
      await p.waitForTimeout(1500);
      console.log('\n' + size, await p.evaluate(() => { const c = document.querySelector('#program'); return c.width + 'x' + c.height; }));
      await p.check('#play-on');
      await p.click('#play-keys');
      const looks = await p.locator('#play-look option').evaluateAll((o) => o.map((x) => x.value));
      await p.click('#play-instrument-1');
      for (const look of looks) {
        await p.selectOption('#play-look', look);
        await measure(look + ' ' + size);
      }
      const names = await p.locator('.play-instruments [id^=play-instrument-]').allTextContents();
      for (const [i, name] of names.entries()) {
        await p.click('#play-instrument-' + (i + 1));
        await measure(name + ' ' + size);
      }
      // The most anyone could ask for.
      await p.click('#play-instrument-3');
      for (const [id, v] of [['copies', 12], ['count', 1], ['length', 0.8]]) await slide(id, v);
      await p.locator('#play-mirror').evaluate((i) => i.checked || i.click());
      await measure('crowded ' + size);
      await p.click('#play-keys');
      await p.uncheck('#play-on');
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
