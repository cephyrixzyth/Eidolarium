// Trips: every form of the seven collections compiles, draws and moves, on a
// 16:9 output and a wide LED strip. Start `python3 launch.py --no-browser` first.
// EIDOLARIUM_TRIP_SHEET=path also saves a contact sheet of the frames.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(new URL('guide.html', base).href);
    const { results, sheet } = await page.evaluate(async () => {
      const { BANKS } = await import('./preset-catalog.js');
      const { buildPresetModel } = await import('./preset-recipe.js');
      const { prepareArtwork, createArtworkPlayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const banks = BANKS.filter((b) => b.section === 'trips');
      const sizes = [
        [192, 108],
        [320, 108],
      ];
      const sheet = document.createElement('canvas');
      sheet.width = 4 * 324;
      sheet.height = banks.length * 2 * 112;
      const out = [];
      for (const [b, bank] of banks.entries()) {
        for (const index of [0, 8, 16, 24]) {
          const model = await buildPresetModel(bank, index);
          for (const [s, [w, h]] of sizes.entries()) {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            const player = createArtworkPlayer(c, await prepareArtwork(model, new Map()));
            const audio = { bass: 0.6, mid: 0.4, treble: 0.3, level: 0.5 };
            player.renderAt(2, DEFAULTS, audio);
            const a = ctx.getImageData(0, 0, w, h).data;
            player.renderAt(3.2, DEFAULTS, audio);
            const d = ctx.getImageData(0, 0, w, h).data;
            let moving = 0,
              lit = 0;
            for (let i = 0; i < a.length; i += 4) {
              if (Math.abs(a[i] - d[i]) + Math.abs(a[i + 1] - d[i + 1]) + Math.abs(a[i + 2] - d[i + 2]) > 12) moving++;
              if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
            }
            sheet.getContext('2d').drawImage(c, (index / 8) * 324, (b * 2 + s) * 112);
            player.dispose?.();
            out.push({ bank: bank.slug, form: model.layers[0].settings.values.form, size: w + 'x' + h, moving, lit, pixels: w * h });
          }
        }
      }
      return { results: out, sheet: sheet.toDataURL('image/png') };
    });
    if (process.env.EIDOLARIUM_TRIP_SHEET)
      fs.writeFileSync(process.env.EIDOLARIUM_TRIP_SHEET, Buffer.from(sheet.split(',')[1], 'base64'));
    console.log(JSON.stringify(results));
    assert.equal(results.length, 56);
    for (const r of results) {
      assert.ok(r.lit > r.pixels * 0.02, r.bank + ' form ' + r.form + ' ' + r.size + ' is nearly black (' + r.lit + ' lit)');
      assert.ok(r.moving > r.pixels * 0.005, r.bank + ' form ' + r.form + ' ' + r.size + ' barely moves (' + r.moving + ')');
    }
    // Turning a SPEED input changes the pace, never the place, and seeking stays exact.
    const speed = await page.evaluate(async () => {
      const { shaderLab } = await import('./shader-lab.js');
      const { DEFAULTS } = await import('./project.js');
      const source = '/*{"ISFVSN":"2","INPUTS":[{"NAME":"go","TYPE":"float","MIN":-2,"MAX":2,"DEFAULT":1,"SPEED":true}]}*/\nvoid main(){gl_FragColor=vec4(goTime/10.0,0.0,0.0,1.0);}';
      const c = document.createElement('canvas');
      c.width = c.height = 8;
      const player = shaderLab.createPlayer(c, { source, values: { go: 1 } });
      const at = (t, go) => {
        player.render(t, DEFAULTS, {}, { go });
        return Math.round(c.getContext('2d').getImageData(4, 4, 1, 1).data[0] / 2.55) / 10;
      };
      const seen = [at(4, 1), at(5, 1), at(6, 2), at(7, 0), at(8, -1), at(3, 1)];
      player.dispose();
      return seen;
    });
    assert.deepEqual(speed, [4, 5, 7, 7, 6, 3]);
    // A SPLIT input has a program for each value. Live, the picture before it stays
    // until the new one is ready; an export never shows the wrong one.
    const split = await page.evaluate(async () => {
      const { shaderLab } = await import('./shader-lab.js');
      const { DEFAULTS } = await import('./project.js');
      const source = '/*{"ISFVSN":"2","INPUTS":[{"NAME":"kind","TYPE":"long","MIN":0,"MAX":4,"DEFAULT":0,"SPLIT":true}]}*/\n#if kind==2\nvec4 paint(){return vec4(1.0,0.0,0.0,1.0);}\n#else\nvec4 paint(){return vec4(float(kind)/5.0,1.0,0.0,1.0);}\n#endif\nvoid main(){gl_FragColor=paint();}';
      const see = async (offline) => {
        const c = document.createElement('canvas');
        c.width = c.height = 8;
        const player = shaderLab.createPlayer(c, { source, values: { kind: 1 } }, undefined, { offline });
        const at = (kind) => {
          player.render(1, DEFAULTS, {}, { kind });
          return [...c.getContext('2d').getImageData(4, 4, 1, 1).data].slice(0, 2).join();
        };
        const seen = [];
        for (const [kind, want] of [[1, '51,255'], [2, '255,0'], [4, '204,255'], [1, '51,255']]) {
          let now = at(kind);
          for (let i = 0; !offline && now !== want && i < 200; i++) {
            await new Promise((done) => setTimeout(done, 20));
            now = at(kind);
          }
          seen.push(now);
        }
        player.dispose();
        return seen;
      };
      return { live: await see(false), offline: await see(true) };
    });
    assert.deepEqual(split, { live: ['51,255', '255,0', '204,255', '51,255'], offline: ['51,255', '255,0', '204,255', '51,255'] });
    assert.deepEqual(errors, []);
    console.log('trip-presets smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
