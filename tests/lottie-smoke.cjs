// Vector animations: a look on the clock, the beat and a slider, with other colours and
// words, copies, and the overlay. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const FILE = join(__dirname, 'fixtures/ball.lottie.json');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async (text) => {
      const { keepLottie, lottieLab } = await import('./lottie-lab.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [400, 200];
      const { file } = await keepLottie(new File([text], 'ball.json'));
      const show = async (more, times, audio = { beat: 0 }) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
          g = c.getContext('2d', { willReadFrequently: true }),
          s = lottieLab.validate({ file, response: 0, ...more }),
          player = lottieLab.createPlayer(c, s, await lottieLab.prepare(s), { offline: true });
        await player.seekOffline(0);
        for (const t of times) player.render(t, { ...DEFAULTS, scale: 0.5, motion: 0.5, intensity: 0.7 }, audio);
        // Where the ball is, by its colour, and how many of its points there are.
        const d = g.getImageData(0, 0, W, H).data;
        let [n, x, white] = [0, 0, 0];
        const want = more.colours?.['#ff0000'] === '#00ff00' ? 1 : 0;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + want] > 200 && d[i + 1 - want] < 60 && d[i + 2] < 60) (n++, (x += (i / 4) % W));
          if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) white++;
        }
        player.dispose();
        return { n, x: n ? Math.round(x / n) : null, white };
      };
      return {
        file,
        start: await show({ run: 'hand', at: 0.25 }, [0]),
        later: await show({ run: 'hand', at: 0.75 }, [0]),
        clock: await show({}, [0, 0.5, 1]),
        beat: await show({ run: 'beat', beats: 4 }, [0], { beat: 3 }),
        green: await show({ run: 'hand', at: 0.5, colours: { '#ff0000': '#00ff00' } }, [0]),
        words: await show({ run: 'hand', at: 0.5, words: { HELLO: 'HELLO HELLO' } }, [0]),
        half: await show({ run: 'hand', at: 0.5 }, [0]),
        ring: await show({ run: 'hand', at: 0.5, layout: 'ring', copies: 4 }, [0]),
        later2: await show({ layout: 'mirror', delay: 0.5 }, [0, 1]),
      };
    }, readFileSync(FILE, 'utf8'));
    console.log(JSON.stringify(seen));
    assert.deepEqual(seen.file.parts.length, 1);
    assert.ok(Math.abs(seen.start.x - 100) < 6 && Math.abs(seen.later.x - 300) < 6, 'the slider moves it');
    assert.ok(Math.abs(seen.clock.x - 200) < 8, 'one second is half way');
    assert.ok(Math.abs(seen.beat.x - 300) < 6, 'three beats of four');
    assert.ok(seen.green.n > 500, 'its colour changes');
    assert.ok(seen.words.white > seen.half.white * 1.5, 'its words change');
    assert.ok(seen.ring.n > 300 && Math.abs(seen.ring.x - 200) < 12);
    assert.ok(seen.later2.n > 0);

    // The editor and the overlay.
    await page.goto(base + '#stage');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await waitForStudio(page);
    await page.locator('#overlay-kind').selectOption('animation');
    await page.locator('#overlay-add').click();
    const edit = page.locator('.overlay-edit').filter({ hasText: 'Animation (.json, .lottie)' });
    await edit.getByLabel('Animation (.json, .lottie)').setInputFiles(FILE);
    await edit.getByLabel('Words 1').fill('GOODBYE');
    await edit.getByLabel('Words 1').blur();
    await page.locator('#overlay-list .seq-head').last().getByRole('button', { name: 'on screen' }).click();
    await page.waitForFunction(() => {
      const c = document.createElement('canvas'),
        g = c.getContext('2d');
      [c.width, c.height] = [320, 180];
      g.drawImage(document.getElementById('program'), 0, 0, 320, 180);
      const d = g.getImageData(0, 0, 320, 180).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) n += d[i] > 220 && d[i + 1] < 40 && d[i + 2] < 40;
      return n > 60;
    });
    if (process.env.SHOT) await page.locator('#program').screenshot({ path: process.env.SHOT });
    assert.deepEqual(errors, []);
    console.log('lottie smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
