// Spotlight patterns: every pattern lets light through, turning, focus, iris,
// prism, second wheel and beats show, and a pattern can be drawn by hand.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { goboLab } = await import('./gobo-lab.js');
      const { PATTERNS, drawGobo } = await import('./gobo-patterns.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [640, 360],
        controls = { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 },
        out = { layer: (await newLayer('gobo')).engine, patterns: {} },
        canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
      const names = Object.keys(PATTERNS),
        sheet = canvas(200 * 8, 200 * Math.ceil(names.length / 8)),
        k = sheet.getContext('2d');
      k.fillRect(0, 0, sheet.width, sheet.height);
      const one = canvas(200, 200).getContext('2d', { willReadFrequently: true });
      names.forEach((name, i) => {
        drawGobo(one, 200, { pattern: name, count: PATTERNS[name][1], seed: 3 });
        const d = one.getImageData(0, 0, 200, 200).data;
        let n = 0;
        for (let j = 3; j < d.length; j += 4) n += d[j] > 128;
        out.patterns[name] = n / 31416;
        k.drawImage(one.canvas, (i % 8) * 200, Math.floor(i / 8) * 200);
      });
      const make = (more) => {
        const c = canvas(W, H),
          g = c.getContext('2d', { willReadFrequently: true }),
          player = goboLab.createPlayer(c, goboLab.validate({ ...goboLab.defaults(), lights: 1, move: 'still', spin: 0, flow: 0, fringe: 0, blur: 0, edge: 0, ...more }), null, { offline: true });
        return {
          c,
          draw(t, audio = {}, animated) {
            player.render(t, controls, audio, animated);
            return g.getImageData(0, 0, W, H).data.slice();
          },
        };
      };
      const lit = (d) => d.reduce((n, v, i) => n + (i % 4 === 3 && v > 60), 0) / (W * H),
        apart = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 30), 0) / a.length;
      const open = make({ pattern: 'open' });
      out.open = lit(open.draw(0));
      out.iris = lit(open.draw(0, {}, { iris: 0.5 }));
      out.prism = lit(make({ pattern: 'open', facets: 5, prism: 1.2, size: 0.4 }).draw(0)) / lit(make({ pattern: 'open', size: 0.4 }).draw(0));
      const still = make({}), turning = make({ spin: 0.3 });
      out.still = apart(still.draw(0), still.draw(1));
      out.turning = apart(turning.draw(0), turning.draw(1));
      const grey = (d) => d.reduce((n, v, i) => n + (i % 4 === 3 && v > 40 && v < 200), 0);
      out.blur = [grey(still.draw(1)), grey(still.draw(1, {}, { blur: 0.6 }))];
      out.second = [lit(make({ pattern: 'open' }).draw(0)), lit(make({ pattern: 'open', second: 'prison' }).draw(0))];
      const beat = make({ wheel: 'beat', pattern: 'star' });
      const before = beat.draw(0);
      beat.draw(1);
      out.beat = [apart(before, beat.draw(1)), apart(before, beat.draw(2, { hit: 1 }))];
      const half = make({ pattern: 'open', colouring: 'half', palette: [{ color: '#ff0000', at: 0 }, { color: '#0000ff', at: 1 }] }).draw(0),
        dot = (x, y) => [...half.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
      out.half = [dot(320, 140), dot(320, 220)];
      const fringe = make({ pattern: 'blinds', fringe: 1, palette: [{ color: '#ffffff', at: 0 }, { color: '#ffffff', at: 1 }] }).draw(0);
      out.fringe = fringe.reduce((n, v, i) => n + (i % 4 === 0 && Math.abs(v - fringe[i + 2]) > 80), 0);
      const looks = [{ lights: 3, blur: 0.06, edge: 0.12, fringe: 0.25 }, { pattern: 'star', facets: 6, prism: 1, size: 0.6, colouring: 'split', edge: 0.2 }, { pattern: 'caustics', second: 'water', lights: 1, size: 2.4, stretch: 1.6, blur2: 0.4, edge: 0.4 }, { pattern: 'church', lights: 1, size: 1.4, stretch: 1.7, lean: 40, colouring: 'ring', fringe: 0.6 }];
      const show = canvas(W * 2, H * 2), q = show.getContext('2d');
      q.fillRect(0, 0, W * 2, H * 2);
      out.ms = looks.map((l, i) => {
        const p = make(l), from = performance.now();
        p.draw(1);
        q.drawImage(p.c, (i % 2) * W, Math.floor(i / 2) * H);
        return Math.round(performance.now() - from);
      });
      out.pictures = [sheet.toDataURL('image/png'), show.toDataURL('image/png')];
      return out;
    });
    if (process.env.SHOT) seen.pictures.forEach((d, i) => writeFileSync(process.env.SHOT + '-' + i + '.png', Buffer.from(d.split(',')[1], 'base64')));
    delete seen.pictures;
    if (process.env.SHOT) console.log(seen);
    assert.equal(seen.layer, 'gobo');
    for (const [name, part] of Object.entries(seen.patterns)) assert.ok(name === 'open' ? part > 0.97 : part > 0.02 && part < 0.92, name + ' lets ' + part + ' through');
    assert.ok(Math.abs(seen.iris / seen.open - 0.25) < 0.04, 'half the iris, a quarter of the light');
    assert.ok(seen.prism > 4, 'prism ' + seen.prism);
    assert.ok(seen.still === 0 && seen.turning > 0.02);
    assert.ok(seen.blur[1] > seen.blur[0] * 1.5, 'focus ' + seen.blur);
    assert.ok(seen.second[1] < seen.second[0] * 0.9);
    assert.ok(seen.beat[0] === 0 && seen.beat[1] > 0.02, 'beat ' + seen.beat);
    assert.deepEqual(seen.half, [[0, 0, 255], [255, 0, 0]]);
    assert.ok(seen.fringe > 200, 'fringe ' + seen.fringe);

    // The editor: draw a line, copies of it stand around the middle.
    await page.evaluate(async () => {
      const { goboLab } = await import('./gobo-lab.js');
      const host = document.createElement('div');
      host.id = 'gobo-test';
      document.body.prepend(host);
      window.edits = [];
      goboLab.mountEditor(host, goboLab.defaults(), (s) => window.edits.push(s));
    });
    const box = page.locator('#gobo-test');
    const pad = box.locator('canvas');
    await pad.scrollIntoViewIfNeeded();
    const b = await pad.boundingBox();
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.55, b.y + b.height * 0.1, { steps: 5 });
    await page.mouse.up();
    const drawn = await page.evaluate(() => edits.at(-1));
    assert.equal(drawn.pattern, 'draw');
    assert.equal(drawn.strokes.length, 1);
    assert.ok(drawn.strokes[0].at.length >= 6);
    // Its copy, half a turn round.
    const below = await pad.evaluate((c) => c.getContext('2d').getImageData(256, Math.round(512 * 0.7), 1, 1).data[3]);
    assert.ok(below > 200, 'the copy on the other side');
    const [file] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Save as a picture' }).click()]);
    assert.equal(file.suggestedFilename(), 'gobo-draw.png');
    await box.getByRole('button', { name: 'Take back the last line' }).click();
    assert.equal(await page.evaluate(() => edits.at(-1).strokes.length), 0);
    await box.getByLabel('Words', { exact: true }).fill('LOVE');
    assert.equal(await page.evaluate(() => edits.at(-1).pattern), 'text');
    await box.locator('[data-param=pattern]').selectOption('blinds');
    assert.equal(await page.evaluate(() => edits.at(-1).count), 9);
    assert.deepEqual(errors, []);
    console.log('gobo smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
