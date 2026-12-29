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

    // Letters with an outline: its colour field comes with it, and the words turn.
    await add('text');
    const type = async (name, value) => {
      await field(name).fill(value);
      await field(name).press('Tab');
    };
    await type('Down %', '40');
    await type('Fade', '0');
    await type('Outline, %', '20');
    await field('Outline colour').fill('#ff00ff');
    await panel.getByRole('button', { name: 'Text on screen' }).click();
    // How wide and how high the outline reaches, in pixels.
    const reach = () =>
      p.evaluate(() => {
        const c = document.getElementById('program'),
          d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let [left, top, right, low] = [1e9, 1e9, 0, 0];
        for (let y = 0; y < c.height; y++)
          for (let x = 0; x < c.width; x++) {
            const i = (y * c.width + x) * 4;
            if (d[i] > 230 && d[i + 1] < 25 && d[i + 2] > 230) (left = Math.min(left, x)), (right = Math.max(right, x)), (top = Math.min(top, y)), (low = Math.max(low, y));
          }
        return [right - left, low - top];
      });
    await until(async () => { const [w, h] = await reach(); return w > h * 1.5; }, 'the outline shows around the words');
    await type('Turned', '90');
    await until(async () => { const [w, h] = await reach(); return h > w * 1.5; }, 'the words stand on end');
    await panel.getByRole('button', { name: 'Text on screen' }).click();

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

    // A MIDI file whose only note is a long C4: its key lights up on the keyboard.
    await add('notes');
    const bytes = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 13, 0, 0x90, 60, 127, 0x81, 0xfc, 0x00, 0x80, 60, 0, 0, 0xff, 0x2f];
    await panel.locator('.overlay-edit input[accept*=".mid"]').setInputFiles({ name: 'c4.mid', mimeType: 'audio/midi', buffer: Buffer.from(bytes) });
    await panel.getByText('Other MIDI file (now c4.mid)').waitFor();
    assert.equal(await field('Style').inputValue(), 'fall', 'a file falls');
    await field('Style').selectOption('keyboard');
    await field('Colours').selectOption('one');
    await field(/^Colour$/).fill('#ff00ff');
    await panel.getByRole('button', { name: 'Notes being played on screen' }).click();
    const [lit, dull] = await p.evaluate(async () => {
      const keys = (await import('./midi-notes.js')).keyPlaces(36, 96);
      return [60, 62].map((n) => keys.get(n).x + keys.get(n).w / 2);
    });
    await until(async () => { const [r, g, b] = await at(lit, 0.75); return r > 230 && g < 30 && b > 230; }, 'the key of the note is lit');
    assert.ok((await at(dull, 0.75)).every((v) => v > 200), 'the next one is white');
    await panel.getByRole('button', { name: 'Delete Notes being played' }).click();

    // A key pressed in the studio shows as a key cap, what is typed into a field does not.
    await add('keys');
    await field('Fade').fill('0');
    await field('Fade').press('Tab');
    await panel.getByRole('button', { name: 'Keys and controls being pressed on screen' }).click();
    await p.evaluate(() => document.activeElement.blur());
    // How much of its middle has the colour of a key cap.
    const cap = () => p.evaluate(() => {
      const c = document.getElementById('program'), w = Math.round(c.width * 0.1);
      const d = c.getContext('2d').getImageData(c.width / 2 - w / 2, c.height * 0.9 - 2, w, 4).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) n += d[i] === 16 && d[i + 1] === 20 && d[i + 2] === 24;
      return n;
    });
    await panel.locator('#overlay-kind').focus();
    await p.keyboard.press('KeyJ');
    await p.waitForTimeout(300);
    assert.ok((await cap()) < 40);
    await p.evaluate(() => document.activeElement.blur());
    await p.keyboard.press('Shift+KeyJ');
    await until(async () => (await cap()) > 40, 'the key cap shows');
    await until(async () => (await cap()) < 40, 'and goes away');
    await panel.getByRole('button', { name: 'Delete Keys and controls being pressed' }).click();

    // Commands and a cue.
    const red = async () => { const [r, g, b] = await at(0.88, 0.12); return r > 240 && g < 15 && b < 15; };
    await command({ type: 'overlay', index: 0, on: false });
    await until(async () => !(await red()), 'the logo goes away');
    // Thrown on with a key and over the API, it goes again by itself and stays off in the show.
    await panel.getByRole('button', { name: 'Edit Logo or flyers' }).click();
    await field('Comes in').selectOption('slam');
    await field('Goes out').selectOption('melt');
    await field('A hit shows it').fill('1.5');
    await field('A hit shows it').press('Tab');
    await p.evaluate(() => document.activeElement.blur());
    await p.keyboard.press('Shift+KeyO');
    await until(red, 'the key throws the logo');
    await until(async () => !(await red()), 'and it goes again');
    await command({ type: 'overlay', index: 0, hit: true });
    await until(red, 'a command throws it too');
    await until(async () => !(await red()), 'and it goes again');
    await command({ type: 'overlay', index: 1, field: 'awayScore', value: 7 });
    await panel.getByText('Away 7').waitFor();
    const show = await savedShow(p);
    assert.deepEqual(show.overlays.slice(0, 4).map((o) => [o.kind, o.on]), [['image', false], ['score', true], ['text', false], ['qr', true]]);
    assert.equal(show.overlays[1].homeScore, 1);
    await p.reload();
    await waitForStudio(p);
    await panel.getByText('Away 7').waitFor();
    // The breathing guide moves the controls that follow it.
    await add('breath');
    await field('Pace').selectOption('own');
    for (const name of ['In, s', 'Out, s']) await type(name, '1');
    for (const name of ['Hold, s', 'Hold after, s']) await type(name, '0');
    await panel.getByRole('button', { name: 'Breathing guide on screen' }).click();
    await p.evaluate(() => {
      const at = (id) => document.getElementById(id);
      const put = (n, v) => (n.type === 'checkbox' ? (n.checked = v) : (n.value = v), n.dispatchEvent(new Event('input', { bubbles: true })), n.dispatchEvent(new Event('change', { bubbles: true })));
      put(at('lfo-1-shape'), 'follow-breath');
      put(at('lfo-1-target'), 'look.dimmer');
      put(at('lfo-1-on'), true);
    });
    // The meter of the LFO shows what it does.
    const meters = new Set();
    for (let i = 0; i < 15; i++) {
      meters.add(await p.evaluate(() => document.querySelector('.perf-lfo-meter').toDataURL()));
      await p.waitForTimeout(100);
    }
    assert.ok(meters.size > 3, 'an LFO follows the breath: ' + meters.size);

    assert.deepEqual(errors, []);
    console.log('overlays smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
