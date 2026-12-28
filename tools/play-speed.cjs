// How fast Play by hand runs on this computer's graphics card: every emitter and
// picture tool with six hands down and one moving, then a crowded picture.
// Start `python launch.py --no-browser` first, then: node tools/play-speed.cjs [folder for pictures]
// PLAY_SIZES=full,uhd  PLAY_SECONDS=2  PLAY_CAPPED=1 keeps the display's rate
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('../tests/readiness.cjs');
const path = require('node:path');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const folder = process.argv[2];
const seconds = Number(process.env.PLAY_SECONDS) || 2;
const sizes = (process.env.PLAY_SIZES || 'full,uhd').split(',');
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
    p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 300)));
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
    async function measure(name, playing = true) {
      if (playing) {
        await p.click('#play-clear');
        await pad.scrollIntoViewIfNeeded();
      }
      const b = playing && (await pad.boundingBox());
      const at = (t) => [b.x + b.width * (0.5 + 0.38 * Math.sin(t * 5)), b.y + b.height * (0.5 + 0.38 * Math.sin(t * 7.3))];
      if (playing) {
        await p.mouse.move(...at(0));
        await p.mouse.down();
        for (const k of KEYS) await p.keyboard.down(k);
      }
      await p.waitForTimeout(400);
      const result = p.evaluate((ms) => new Promise((done) => {
        const gaps = [];
        let first = 0,
          last = 0;
        const frame = (now) => {
          if (last) gaps.push(now - last);
          else first = now;
          last = now;
          if (now - first < ms) return requestAnimationFrame(frame);
          gaps.sort((x, y) => x - y);
          const q = (k) => +gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * k))].toFixed(1);
          done({ fps: Math.round((gaps.length * 1000) / (last - first)), middle: q(0.5), p95: q(0.95), worst: q(1), over25: gaps.filter((g) => g > 25).length });
        };
        requestAnimationFrame(frame);
      }), seconds * 1000);
      const from = Date.now();
      while (playing && Date.now() - from < seconds * 1000) {
        await p.mouse.move(...at((Date.now() - from) / 1000));
        await p.waitForTimeout(6);
      }
      const r = await result;
      console.log(name.padEnd(26), String(r.fps).padStart(5) + ' fps', ' frame', r.middle, 'ms, 95%', r.p95, 'ms, worst', r.worst, 'ms, over 25 ms:', r.over25);
      if (folder && playing)
        await p.screenshot({ path: path.join(folder, name.replace(/\W+/g, '-') + '.png'), clip: b });
      if (playing) {
        for (const k of KEYS) await p.keyboard.up(k);
        await p.mouse.up();
      }
    }
    for (const size of sizes) {
      await p.selectOption('#resolution', size);
      await p.waitForTimeout(1500);
      console.log('\n' + size, await p.evaluate(() => { const c = document.querySelector('#program'); return c.width + 'x' + c.height; }));
      await p.uncheck('#play-on');
      await measure('scene alone ' + size, false);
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
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
