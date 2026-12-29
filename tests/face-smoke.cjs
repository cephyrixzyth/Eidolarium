// A face that sings: every look opens its mouth, own pictures work, and on the
// stage the mouth follows a line of the lyrics.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { faceLab, FACES } = await import('./face-lab.js');
      const { sayLine } = await import('./singing.js');
      const { DEFAULTS } = await import('./project.js');
      const S = 240,
        controls = { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 },
        words = ['', 'mmm', 'aaa', 'eee', 'ooo', 'fff', 'lll'],
        names = Object.keys(FACES).filter((k) => k !== 'picture'),
        sheet = Object.assign(document.createElement('canvas'), { width: S * words.length, height: S * (names.length + 1) }),
        k = sheet.getContext('2d', { willReadFrequently: true }),
        out = {};
      k.fillStyle = '#10141c';
      k.fillRect(0, 0, sheet.width, sheet.height);
      const quiet = { level: 0, bass: 0, mid: 0, treble: 0, hit: 0 };
      const draw = async (more, audio, t = 1.6) => {
        const c = Object.assign(document.createElement('canvas'), { width: S, height: S }),
          s = faceLab.validate({ ...faceLab.defaults(), life: 0, ...more }),
          p = faceLab.createPlayer(c, s, await faceLab.prepare(s), {});
        p.render(t, controls, { ...quiet, ...audio });
        p.dispose();
        return { c, d: c.getContext('2d').getImageData(0, 0, S, S).data };
      };
      const apart = (a, b) => a.d.reduce((n, v, i) => n + (Math.abs(v - b.d[i]) > 40), 0) / a.d.length;
      const say = (word) => ({ sung: [{ lines: [sayLine(word, 0, 2)], t: 1 }] });
      const card = (paint) => {
        const c = Object.assign(document.createElement('canvas'), { width: 100, height: 100 });
        paint(c.getContext('2d'));
        return { name: 'card', data: c.toDataURL('image/png'), width: 100, height: 100 };
      };
      const plain = card((g) => {
        g.fillStyle = '#c96';
        g.fillRect(10, 5, 80, 90);
        g.fillStyle = '#222';
        g.fillRect(25, 30, 12, 10);
        g.fillRect(63, 30, 12, 10);
      });
      const rows = [...names.map((face) => ({ face, ...faceLab.looks[face] })), { face: 'picture', pictures: { rest: plain } }];
      for (const [y, look] of rows.entries()) {
        const shots = [];
        for (const [x, word] of words.entries()) {
          shots.push(await draw(look, word ? say(word) : {}));
          k.drawImage(shots.at(-1).c, x * S, y * S);
        }
        out[look.face] = { ah: apart(shots[0], shots[2]), mm: apart(shots[0], shots[1]), oh: apart(shots[2], shots[4]) };
      }
      const colour = (fill) => card((g) => ((g.fillStyle = fill), g.fillRect(0, 0, 100, 100)));
      const own = { face: 'picture', pictures: { rest: colour('#f00'), AI: colour('#0f0'), U: colour('#00f') } };
      const middle = ({ d }) => [...d.slice((120 * S + 120) * 4, (120 * S + 120) * 4 + 3)].join();
      out.own = [middle(await draw(own, {})), middle(await draw(own, say('aaa'))), middle(await draw(own, say('ooo')))];
      const second = { sung: [{ lines: [sayLine('mmm', 0, 2)], t: 1 }, { lines: [sayLine('aaa', 0, 2)], t: 1 }] };
      out.duet = [middle(await draw(own, second)), middle(await draw({ ...own, who: 'voice2' }, second))];
      out.turns = [middle(await draw({ ...own, who: 'odd' }, say('aaa'))), middle(await draw({ ...own, who: 'even' }, say('aaa')))];
      out.alone = [middle(await draw({ ...own, from: 'own', lines: '[00:00.00]aaaaaaaaa\n[00:09.00]' }, {}, 0.3)), middle(await draw({ ...own, from: 'sound' }, { mid: 0.9, level: 0.7 }))];
      out.sheet = sheet.toDataURL('image/png');
      return out;
    });
    if (process.env.SHOT) writeFileSync(process.env.SHOT + '-faces.png', Buffer.from(seen.sheet.split(',')[1], 'base64'));
    delete seen.sheet;
    if (process.env.SHOT) console.log(JSON.stringify(seen));
    const [red, green, blue] = ['255,0,0', '0,255,0', '0,0,255'];
    for (const [name, v] of Object.entries(seen)) if (v.ah !== undefined) assert.ok(v.ah > 0.002 && v.ah > v.mm * 1.5, name + ' opens its mouth: ' + JSON.stringify(v));
    assert.deepEqual(seen.own, [red, green, blue]);
    assert.deepEqual(seen.duet, [red, green]);
    assert.deepEqual(seen.turns, [green, red]);
    assert.deepEqual(seen.alone, [green, green]);

    // On the stage.
    await page.goto(base + '#stage');
    await waitForStudio(page);
    const art = await page.evaluate(async () => {
      const { newArt, newLayer } = await import('./artwork.js');
      const c = (fill) => {
        const k = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }),
          g = k.getContext('2d');
        g.fillStyle = fill;
        g.fillRect(0, 0, 40, 40);
        return { name: fill, data: k.toDataURL('image/png'), width: 40, height: 40 };
      };
      const layer = await newLayer('face');
      Object.assign(layer.settings, { face: 'picture', size: 4, life: 0, pictures: { rest: c('#ff0000'), AI: c('#00ff00') } });
      return JSON.stringify({ format: 'eidolarium-artwork', version: 1, name: 'Singing wall', model: { ...newArt(), layers: [layer] } });
    });
    await page.locator('#preset-file').setInputFiles({ name: 'wall.eidolart.json', mimeType: 'application/json', buffer: Buffer.from(art) });
    await page.waitForFunction(() => document.querySelector('#scene-name').textContent.includes('Singing wall'));
    const middle = () => page.evaluate(() => { const c = document.querySelector('#program'), k = Object.assign(document.createElement('canvas'), { width: 9, height: 9 }).getContext('2d'); k.drawImage(c, 0, 0, 9, 9); return [...k.getImageData(4, 4, 1, 1).data.slice(0, 2)]; });
    const until = async (ok, what) => {
      for (let i = 0; i < 100; i++) {
        const [r, g] = await middle();
        if (ok(r, g)) return;
        await page.waitForTimeout(60);
      }
      assert.fail(what + ': ' + (await middle()));
    };
    await until((r, g) => r > g + 60, 'the mouth is closed');
    await page.evaluate(() => {
      const box = document.querySelector('[data-t="lyrics"]');
      box.value = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      box.dispatchEvent(new Event('input'));
      document.querySelector('[data-t="list"] button').click();
    });
    await until((r, g) => g > r + 60, 'the mouth opens for the line');
    await until((r, g) => r > g + 60, 'and closes after it');
    assert.deepEqual(errors, []);
    console.log('PASS: a face that sings');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
