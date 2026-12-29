// Shapes that grow from rules: every example draws, growth, wind and beats show,
// and the editor keeps the picture while the rules are half written.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { ruleLab } = await import('./rule-lab.js');
      const { EXAMPLES } = await import('./rule-shapes.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [640, 360],
        controls = { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 },
        out = { layer: (await newLayer('rules')).engine, examples: {}, ms: {} };
      const names = Object.keys(EXAMPLES),
        sheet = Object.assign(document.createElement('canvas'), { width: W * 3, height: H * Math.ceil(names.length / 3) }),
        k = sheet.getContext('2d');
      k.fillRect(0, 0, sheet.width, sheet.height);
      const make = (more) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
          g = c.getContext('2d', { willReadFrequently: true }),
          player = ruleLab.createPlayer(c, ruleLab.validate({ ...ruleLab.defaults(), grows: 'still', sway: 0, ...more }), null, { offline: true });
        const pixels = () => g.getImageData(0, 0, W, H).data;
        return {
          c,
          draw(t, audio = {}, animated) {
            player.render(t, controls, audio, animated);
            const d = pixels();
            let n = 0;
            for (let i = 3; i < d.length; i += 4) n += d[i] > 40;
            return (100 * n) / (d.length / 4);
          },
          copy: () => pixels().slice(),
        };
      };
      const apart = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 30), 0) / a.length;
      names.forEach((name, i) => {
        const p = make({ text: EXAMPLES[name] }),
          from = performance.now();
        out.examples[name] = p.draw(0);
        out.ms[name] = Math.round(performance.now() - from);
        k.drawImage(p.c, (i % 3) * W, Math.floor(i / 3) * H);
      });
      const oak = make({});
      out.young = oak.draw(0, {}, { grown: 0.4 });
      out.old = oak.draw(0, {}, { grown: 1 });
      const windy = make({ sway: 1 });
      windy.draw(0);
      const before = windy.copy();
      windy.draw(1);
      out.wind = apart(before, windy.copy());
      const still = make({});
      still.draw(0);
      const same = still.copy();
      still.draw(1);
      out.still = apart(same, still.copy());
      const beat = make({ grows: 'beat' });
      beat.draw(0);
      beat.draw(1);
      const first = beat.copy();
      beat.draw(2, { hit: 1 });
      beat.draw(4);
      out.beat = apart(first, beat.copy());
      const loud = make({ grows: 'music' });
      loud.draw(0);
      out.quiet = loud.draw(2);
      out.loud = loud.draw(4, { level: 1 });
      const once = make({ grows: 'once', seconds: 5 });
      out.once = [0, 2, 20].map((t) => once.draw(t));
      const paper = make({ text: 'background { b -0.5 } rule A { CIRCLE { hue 120 sat 1 b 1 } }', colouring: 'rules', paper: true });
      out.paper = paper.draw(0);
      const px = paper.copy(),
        dot = (x, y) => [...px.slice((y * W + x) * 4, (y * W + x) * 4 + 3)];
      out.dots = [dot(5, 5), dot(W / 2, H / 2)];
      out.sheet = sheet.toDataURL('image/png');
      return out;
    });
    if (process.env.SHOT) writeFileSync(process.env.SHOT + '-rules.png', Buffer.from(seen.sheet.split(',')[1], 'base64'));
    delete seen.sheet;
    if (process.env.SHOT) console.log(seen);
    assert.equal(seen.layer, 'rules');
    for (const [name, full] of Object.entries(seen.examples)) assert.ok(full > 1.5, name + ' covers ' + full + '%');
    assert.ok(seen.young > 0 && seen.young < seen.old * 0.9);
    assert.ok(seen.wind > 0.01 && seen.still === 0, 'wind ' + seen.wind);
    assert.ok(seen.beat > 0.01 && seen.loud > seen.quiet * 1.2);
    assert.ok(seen.once[0] < seen.once[1] && seen.once[1] < seen.once[2]);
    assert.ok(seen.paper > 99);
    assert.deepEqual(seen.dots[0], [128, 128, 128]);
    assert.ok(seen.dots[1][1] > 200 && seen.dots[1][0] < 20);

    // The editor.
    await page.evaluate(async () => {
      const { ruleLab } = await import('./rule-lab.js');
      const host = document.createElement('div');
      host.id = 'rules-test';
      document.body.prepend(host);
      window.edits = [];
      ruleLab.mountEditor(host, ruleLab.defaults(), (s) => window.edits.push(s));
    });
    const box = page.locator('#rules-test');
    await box.getByLabel('Example').selectOption('Snowflake');
    const area = box.locator('textarea');
    assert.match(await area.inputValue(), /angle 60/);
    await area.fill('rule A { SQUARE { ');
    await box.getByText(/Line 1/).waitFor();
    assert.equal(await page.evaluate(() => edits.length), 1);
    assert.equal(await area.inputValue(), 'rule A { SQUARE { ');
    await area.fill('rule A { SQUARE { } }');
    await page.waitForFunction(() => edits.at(-1).text === 'rule A { SQUARE { } }');
    assert.deepEqual(errors, []);
    console.log('rule shapes smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
