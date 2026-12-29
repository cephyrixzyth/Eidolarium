// Drop effects: each one changes the picture and leaves it as it was, the key
// throws one in the studio, and the drop of the music does too.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => /unavailable/.test(m.text()) && errors.push(m.text()));
    await p.goto(new URL('guide.html', url).href);
    const seen = await p.evaluate(async () => {
      const { createMasterFx } = await import('./master-fx.js');
      const { DROPS } = await import('./drops.js');
      const { DEFAULTS } = await import('./settings.js').then((m) => ({ DEFAULTS: Object.fromEntries([...m.ITEMS.values()].map((i) => [i.key, i.default])) }));
      const [W, H] = [480, 270],
        program = Object.assign(document.createElement('canvas'), { width: W, height: H }),
        g = program.getContext('2d', { willReadFrequently: true }),
        sheet = Object.assign(document.createElement('canvas'), { width: W * 4, height: H * DROPS.length }),
        s = sheet.getContext('2d');
      const v = { ...DEFAULTS };
      const paint = () => {
        const sky = g.createLinearGradient(0, 0, W, H);
        sky.addColorStop(0, '#102a60');
        sky.addColorStop(1, '#c04070');
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#ffd060';
        for (let i = 0; i < 6; i++) g.fillRect(30 + i * 75, 40 + (i % 3) * 60, 45, 45);
      };
      const read = () => g.getImageData(0, 0, W, H).data.slice();
      const apart = (a, b) => a.reduce((n, x, i) => n + (Math.abs(x - b[i]) > 16), 0) / a.length;
      paint();
      const plain = read(),
        out = {};
      DROPS.forEach(([kind, , seconds], row) => {
        v['drops.kind'] = kind;
        const fx = createMasterFx({ program, values: () => v, invalidate() {} });
        fx.drop();
        const from = performance.now();
        out[kind] = [0.02, 0.15, 0.4, 0.75, 1.2].map((k, i) => {
          paint();
          fx.apply(false, 0, null, from + k * seconds * 1000);
          if (i < 4) s.drawImage(program, i * W, row * H);
          return apart(plain, read());
        });
      });
      // The drop of the music, on the way in.
      v['drops.when'] = 'drop';
      v['drops.kind'] = 'negative';
      const fx = createMasterFx({ program, values: () => v, invalidate() {} });
      paint();
      fx.apply(false, 0, { drop: 0 }, 1000);
      const quiet = apart(plain, read());
      paint();
      fx.apply(false, 0, { drop: 1 }, 1100);
      out.music = [quiet, apart(plain, read())];
      return { out, sheet: sheet.toDataURL('image/png') };
    });
    if (process.env.SHOT) writeFileSync(process.env.SHOT + '.png', Buffer.from(seen.sheet.split(',')[1], 'base64'));
    if (process.env.SHOT) console.log(seen.out);
    const { music, ...kinds } = seen.out;
    for (const [kind, all] of Object.entries(kinds)) {
      assert.ok(Math.max(...all) > 0.03, kind + ' shows: ' + all);
      assert.equal(all.at(-1), 0, kind + ' is gone at the end');
    }
    assert.ok(music[0] === 0 && music[1] > 0.5, 'the drop of the music: ' + music);

    // In the studio, with the key.
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const fired = await p.evaluate(async () => {
      const c = document.getElementById('program'),
        g = c.getContext('2d'),
        mean = () => { const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 40) n += d[i]; return n / (d.length / 40); };
      const { settings } = await import('./settings.js').catch(() => ({}));
      settings?.set?.('drops.kind', 'blinder');
      const before = mean();
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true }));
      let most = 0;
      for (let i = 0; i < 40; i++) {
        await new Promise(requestAnimationFrame);
        most = Math.max(most, Math.abs(mean() - before));
      }
      return most;
    });
    // A cue throws one and says a sentence.
    await p.goto(url + '#cues');
    await p.locator('#cue-sounds summary').click();
    await p.locator('#cue-voice').getByRole('button', { name: 'Try the voice' }).click();
    assert.match(await p.locator('#cue-voice [role=status]').textContent(), /^$|no voices/);
    console.log(fired > 0 ? 'Drop effects passed: ten effects, the key, and the drop of the music.' : assert.fail('nothing happened'));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
