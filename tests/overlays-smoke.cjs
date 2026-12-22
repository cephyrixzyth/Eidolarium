// Overlays on the finished picture: a scoreboard, a logo from an SVG, a QR code
// read back from the picture, a cue and OSC-style commands that switch them.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#overlays-panel');
    const add = async (kind) => {
      await panel.locator('#overlay-kind').selectOption(kind);
      await panel.locator('#overlay-add').click();
    };
    const field = (name) => panel.locator('.overlay-edit label').filter({ hasText: name }).locator('input,textarea,select').first();
    // The colour in the middle of a spot on the picture (fractions).
    const at = (x, y) =>
      p.evaluate(([u, v]) => {
        const c = document.getElementById('program');
        return [...c.getContext('2d').getImageData(Math.round(u * c.width), Math.round(v * c.height), 1, 1).data].slice(0, 3);
      }, [x, y]);
    const until = async (check, what) => {
      for (let i = 0; i < 80; i++) {
        if (await check()) return;
        await p.waitForTimeout(100);
      }
      assert.fail(what);
    };
    const command = (cmd) =>
      p.evaluate((c) => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify(c) }), cmd);

    // An SVG logo, scaled up sharply and kept in the show.
    await add('image');
    await panel.locator('.overlay-edit input[type=file]').setInputFiles({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#ff0000"/></svg>') });
    await panel.locator('.overlay-images img').waitFor();
    await panel.getByRole('button', { name: 'Logo or flyers on screen' }).click();
    await until(async () => { const [r, g, b] = await at(0.88, 0.12); return r > 240 && g < 15 && b < 15; }, 'the red logo shows');

    // A scoreboard: the score changes from the list.
    await add('score');
    await panel.getByRole('button', { name: 'Scoreboard on screen' }).click();
    await panel.getByRole('button', { name: 'Home one more' }).click();
    await until(async () => (await at(0.499, 0.062)).every((v) => v > 240), 'the score cell shows');

    // A QR code, taken from the picture and compared with what was asked for.
    await add('qr');
    await field('Link or text').fill('https://example.com/show');
    await field('Fade').fill('0');
    await field('Fade').press('Tab');
    await panel.getByRole('button', { name: 'QR code on screen' }).click();
    await until(
      () =>
        p.evaluate(async () => {
          const { qrCode } = await import('./qr.js');
          const m = qrCode('https://example.com/show');
          const c = document.getElementById('program'),
            g = c.getContext('2d');
          const size = 0.2 * c.height,
            cell = Math.floor(size / (m.length + 8)),
            full = cell * (m.length + 8);
          const left = Math.round(Math.min(c.width - full, 0.9 * c.width - full / 2)),
            top = Math.round(Math.min(c.height - full, 0.82 * c.height - full / 2));
          const d = g.getImageData(left, top, full, full).data;
          return m.every((row, r) => row.every((dark, k) => d[(((r + 4) * cell + (cell >> 1)) * full + (k + 4) * cell + (cell >> 1)) * 4] < 128 === dark));
        }),
      'every module of the QR code is on the picture',
    );
    if (process.env.EIDOLARIUM_SHOTS) {
      await p.evaluate(() => { const s = document.createElement('a'); s.id = 'shot'; document.body.append(s); });
      await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/overlays-panel.png' });
      await add('lower');
      await field('Title').fill('Nina Example');
      await field('Subtitle').fill('Vocals');
      await panel.getByRole('button', { name: 'Lower third on screen' }).click();
      await add('text');
      await field('Text, one').fill('Doors 19:00\nShow 20:00');
      await field('Run as').check();
      await panel.getByRole('button', { name: 'Text on screen' }).click();
      await p.waitForTimeout(900);
      const png = await p.evaluate(() => document.getElementById('program').toDataURL('image/png').split(',')[1]);
      require('node:fs').writeFileSync(process.env.EIDOLARIUM_SHOTS + '/overlays.png', Buffer.from(png, 'base64'));
    }

    // Commands and a cue.
    await command({ type: 'overlay', index: 0, on: false });
    await until(async () => { const [r, g, b] = await at(0.88, 0.12); return !(r > 240 && g < 15 && b < 15); }, 'the logo goes away');
    await command({ type: 'overlay', index: 1, field: 'awayScore', value: 7 });
    await panel.getByText('Away 7').waitFor();
    const show = await savedShow(p);
    assert.deepEqual(show.overlays.slice(0, 3).map((o) => [o.kind, o.on]), [['image', false], ['score', true], ['qr', true]]);
    assert.equal(show.overlays[1].homeScore, 1);
    await p.reload();
    await waitForStudio(p);
    await panel.getByText('Away 7').waitFor();
    assert.deepEqual(errors, []);
    console.log('overlays smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
