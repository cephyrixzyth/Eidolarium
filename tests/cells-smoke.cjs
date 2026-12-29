// Games of cells: each world and every rule draws, moves and answers to a hit.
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
      const { cellLab, cellDefaults, WORLDS } = await import('./cell-lab.js');
      const { RULES } = await import('./cell-worlds.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [320, 180],
        controls = { ...DEFAULTS, scale: 0.8, intensity: 0.65, motion: 0.4, hue: 0 },
        out = { layer: (await newLayer('cells')).engine, kinds: {}, ms: {} },
        all = [...Object.keys(WORLDS).map((world) => [world, { world }]), ...Object.keys(RULES).slice(1).map((rule) => [rule, { world: 'life', rule, fill: RULES[rule][2] }]), ['words in sand', { world: 'sand', words: 'SAND' }], ['words of slime', { world: 'slime', words: 'SLIME' }], ['round words', { world: 'life', words: 'LIFE', shape: 'round' }], ['rule 110', { world: 'line', line: 110, fill: 0 }]],
        names = all.map(([name]) => name),
        sheet = Object.assign(document.createElement('canvas'), { width: W * 6, height: H * Math.ceil(names.length / 6) }),
        k = sheet.getContext('2d');
      k.fillRect(0, 0, sheet.width, sheet.height);
      names.forEach((kind, i) => {
        const run = (hit) => {
          const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
            g = c.getContext('2d', { willReadFrequently: true }),
            player = cellLab.createPlayer(c, cellLab.validate({ ...cellDefaults(all[i][1].world), ...all[i][1] }), null, { offline: true }),
            read = () => g.getImageData(0, 0, W, H).data.slice();
          let first;
          for (let f = 0; f <= 48; f++) {
            player.render(f / 12, controls, hit && f > 40 ? { hit: 1, level: 0.9 } : { level: 0 });
            if (f === 38) first = read();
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
        k.drawImage(quiet.c, (i % 6) * W, Math.floor(i / 6) * H);
      });
      out.sheet = sheet.toDataURL('image/png');
      const host = document.createElement('div');
      document.body.prepend(host);
      const edits = [];
      cellLab.mountEditor(host, cellLab.defaults(), (s) => edits.push(s));
      const pick = host.querySelector('[data-param=world]');
      pick.value = 'sand';
      pick.dispatchEvent(new Event('change'));
      out.snow = [edits.at(-1).world, edits.at(-1).palette.at(-1).color];
      return out;
    });
    if (process.env.SHOT) writeFileSync(process.env.SHOT + '.png', Buffer.from(seen.sheet.split(',')[1], 'base64'));
    delete seen.sheet;
    if (process.env.SHOT) console.log(seen);
    assert.equal(seen.layer, 'cells');
    for (const [name, [lit, moved, loud]] of Object.entries(seen.kinds)) {
      assert.ok(lit > 0.003, name + ' draws ' + lit);
      assert.ok(moved > 0.0005, name + ' moves ' + moved);
      assert.ok(loud > 0.0005, name + ' answers to the music ' + loud);
    }
    assert.deepEqual(seen.snow, ['sand', '#3f7cac']);
    assert.deepEqual(errors, []);
    console.log('cells smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
