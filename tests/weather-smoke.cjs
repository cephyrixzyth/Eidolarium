// Weather and sky: every one draws, moves, answers to a hit, and starts with
// colours that suit it when it is chosen.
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
      const { weatherLab, weatherDefaults, WEATHERS } = await import('./weather-lab.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [480, 270],
        controls = { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 },
        out = { layer: (await newLayer('weather')).engine, kinds: {}, ms: {} },
        names = Object.keys(WEATHERS),
        sheet = Object.assign(document.createElement('canvas'), { width: W * 3, height: H * Math.ceil(names.length / 3) }),
        k = sheet.getContext('2d');
      k.fillRect(0, 0, sheet.width, sheet.height);
      names.forEach((kind, i) => {
        const run = (hit) => {
          const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
            g = c.getContext('2d', { willReadFrequently: true }),
            player = weatherLab.createPlayer(c, weatherLab.validate(weatherDefaults(kind)), null, { offline: true }),
            read = () => g.getImageData(0, 0, W, H).data.slice();
          let first;
          for (let f = 0; f <= 48; f++) {
            player.render(f / 12, controls, hit && f > 44 ? { hit: 1, level: 0.9 } : { level: 0 });
            if (f === 40) first = read();
          }
          return { c, first, last: read() };
        };
        const apart = (a, b) => a.reduce((n, v, j) => n + (Math.abs(v - b[j]) > 20), 0) / a.length;
        const from = performance.now(),
          quiet = run(false);
        out.ms[kind] = Math.round((performance.now() - from) / 49);
        const loud = run(true);
        let lit = 0;
        for (let j = 3; j < quiet.last.length; j += 4) lit += quiet.last[j] > 30;
        out.kinds[kind] = [lit / (W * H), apart(quiet.first, quiet.last), apart(quiet.last, loud.last)];
        k.drawImage((kind === 'lightning' || kind === 'fireworks' ? loud : quiet).c, (i % 3) * W, Math.floor(i / 3) * H);
      });
      out.sheet = sheet.toDataURL('image/png');
      const host = document.createElement('div');
      document.body.prepend(host);
      const edits = [];
      weatherLab.mountEditor(host, weatherLab.defaults(), (s) => edits.push(s));
      const pick = host.querySelector('[data-param=kind]');
      pick.value = 'snow';
      pick.dispatchEvent(new Event('change'));
      out.snow = [edits.at(-1).kind, edits.at(-1).palette.at(-1).color];
      return out;
    });
    if (process.env.SHOT) writeFileSync(process.env.SHOT + '.png', Buffer.from(seen.sheet.split(',')[1], 'base64'));
    delete seen.sheet;
    if (process.env.SHOT) console.log(seen);
    assert.equal(seen.layer, 'weather');
    for (const [name, [lit, moved, loud]] of Object.entries(seen.kinds)) {
      if (name !== 'lightning') assert.ok(lit > 0.004, name + ' draws ' + lit);
      assert.ok(moved > 0.0005 || name === 'lightning', name + ' moves ' + moved);
      assert.ok(loud > 0.0005, name + ' answers to the music ' + loud);
    }
    assert.deepEqual(seen.snow, ['snow', '#ffffff']);
    assert.deepEqual(errors, []);
    console.log('weather smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
