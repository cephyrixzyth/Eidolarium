// The audience joins in: a phone votes, sends a photo and a message and cheers; the
// studio lets things through, draws them and takes the cue that won. Start
// `EIDOLARIUM_DATA=<an empty folder> python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium, devices } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const PORT = 4877;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate((port) => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'guests.enabled': true, 'guests.port': port, 'guests.title': 'Night at the Dome', 'guests.cheer': true, 'guests.songs': true, 'guests.lights': true }));
    }, PORT);
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#guests-panel');
    await panel.locator('#guests-status', { hasText: 'Guests open http' }).waitFor({ timeout: 15000 });
    // What an earlier run left behind.
    await p.evaluate(() => fetch('/api/guests', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: '{"do":"clear"}' }));
    const phone = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
    phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
    phone.on('console', (m) => m.type() === 'error' && errors.push('phone: ' + m.text()));
    await phone.goto('http://127.0.0.1:' + PORT + '/');
    await phone.getByRole('heading', { name: 'Night at the Dome' }).waitFor();
    assert.equal(await phone.locator('#vote').isVisible(), false);

    // The overlays, on from the start.
    for (const kind of ['vote', 'wall', 'qr']) {
      await p.locator('#overlay-kind').selectOption(kind);
      await p.locator('#overlay-add').click();
      if (kind !== 'qr') await p.locator('#overlay-list .seq-head').last().getByRole('button', { name: 'on screen' }).click();
    }
    assert.match(await p.locator('.overlay-edit').getByLabel('Link or text').inputValue(), /:4877\/$/, 'a new QR code leads to the guest page');

    // A vote between two choices; the phone's wins and takes the second cue.
    await panel.locator('#guests-question').fill('What comes next?');
    for (const [name, does] of [['Sea', 'cue 1'], ['Fire', 'cue 2']]) {
      await panel.locator('#guests-add').click();
      const row = panel.locator('.guest-choice').last();
      await row.locator('input').first().fill(name);
      await row.locator('input').last().fill(does);
      await row.locator('input').last().blur();
    }
    await panel.locator('#guests-start').click();
    await phone.getByRole('button', { name: 'Fire' }).click();
    await phone.locator('#vote-note', { hasText: 'Thank you' }).waitFor();
    assert.equal(await phone.getByRole('button', { name: 'Fire' }).getAttribute('aria-pressed'), 'true');
    await panel.locator('#guests-result', { hasText: 'Fire: 1 (100 %)' }).waitFor();
    if (process.env.SHOT) await p.waitForTimeout(800), await p.locator('#program').screenshot({ path: process.env.SHOT + '-vote.png' });
    await panel.locator('#guests-start', { hasText: 'End the vote' }).click();
    await p.getByText('The audience chose Fire.').first().waitFor();
    await p.waitForFunction(() => document.querySelector('#cue-list .active, #cue-list [aria-current]')?.textContent.includes('2') ?? true);
    await phone.getByText('This vote is over.').waitFor();
    await panel.locator('#guests-forget').click();
    await phone.locator('#vote').waitFor({ state: 'hidden' });

    // The phone becomes a light: a colour, then a flash, then dark with the blackout.
    await panel.locator('#guests-lights summary').click();
    await panel.locator('#guests-lights-look').selectOption('steady');
    await panel.locator('#guests-lights input[type=color]').first().fill('#0000ff');
    await panel.getByRole('button', { name: 'Remove the last' }).click();
    await panel.locator('#guests-lights-blocks').fill('Left, Right');
    await panel.locator('#guests-lights-blocks').blur();
    await panel.locator('#guests-lights-on').check();
    await phone.locator('#glow').waitFor();
    await phone.waitForFunction(() => document.querySelectorAll('#block option').length === 2);
    await phone.locator('#block').selectOption('Right');
    await phone.locator('#glow-start').click();
    const light = (want) => phone.waitForFunction((c) => getComputedStyle(document.getElementById('light')).backgroundColor === c, want);
    await light('rgb(0, 0, 255)');
    await panel.locator('#guests-lit', { hasText: '1 phone lights up.' }).waitFor();
    if (process.env.SHOT) await phone.screenshot({ path: process.env.SHOT + '-light.png' });
    await panel.locator('#guests-lights-hit').click();
    await phone.waitForFunction(() => getComputedStyle(document.getElementById('light')).backgroundColor.match(/\d+/g)[0] > 100);
    await p.locator('#blackout').click();
    await light('rgb(0, 0, 0)');
    await p.locator('#blackout').click();
    await light('rgb(0, 0, 255)');
    await phone.locator('#light').click();
    await panel.locator('#guests-lights-on').uncheck();
    await phone.locator('#glow').waitFor({ state: 'hidden' });

    // A photo and a message wait until they are let through.
    const photo = await phone.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 2400;
      c.height = 1800;
      const x = c.getContext('2d');
      x.fillStyle = '#00ff40';
      x.fillRect(0, 0, 2400, 1800);
      return c.toDataURL('image/png').split(',')[1];
    });
    await phone.locator('#photo').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
    await phone.locator('#shown').waitFor();
    await phone.locator('#text').fill('Best night ever');
    await phone.locator('#name').fill('Ann');
    if (process.env.SHOT) await phone.screenshot({ path: process.env.SHOT + '-phone.png' });
    await phone.getByRole('button', { name: 'Send' }).click();
    await phone.getByText('Sent. Thank you!').waitFor();
    const waiting = panel.locator('#guests-waiting .guest-item');
    await waiting.waitFor();
    const green = () =>
      p.evaluate(() => {
        const c = document.getElementById('program');
        const [r, g, b] = c.getContext('2d').getImageData(c.width / 2, c.height * 0.4, 1, 1).data;
        return g > 180 && r < 60 && b < 110;
      });
    await p.waitForTimeout(500);
    assert.equal(await green(), false, 'nothing shows by itself');
    await waiting.getByRole('button', { name: 'Show' }).click();
    await panel.locator('#guests-shown .guest-item').waitFor();
    for (let i = 0; i < 50 && !(await green()); i++) await p.waitForTimeout(100);
    assert.equal(await green(), true, 'the photo is on the wall');
    assert.deepEqual(await panel.locator('#guests-shown img').evaluate(async (i) => (await i.decode(), [i.naturalWidth, i.naturalHeight])), [1600, 1200], 'made smaller on the phone');
    await phone.getByRole('radio', { name: 'Message' }).click();
    await phone.locator('#text').fill('Hello <b>everyone</b>');
    await phone.waitForTimeout(8200);
    await phone.getByRole('button', { name: 'Send' }).click();
    await waiting.getByText('Hello <b>everyone</b>').waitFor();
    await waiting.getByRole('button', { name: 'Show' }).click();
    await panel.locator('#guests-shown .guest-item').nth(1).waitFor();
    if (process.env.SHOT) await p.waitForTimeout(800), await p.locator('#program').screenshot({ path: process.env.SHOT + '-wall.png' }), await panel.screenshot({ path: process.env.SHOT + '-panel.png' });

    // Cheering arrives as live data.
    await p.locator('#data-host select').first().selectOption('cheer');
    await p.locator('#data-host').getByRole('button', { name: 'Add' }).click();
    const cheered = p.waitForFunction(() => /\b[1-9]\d?\b/.test(document.querySelector('#data-host .data-row [title]')?.title || ''), null, { timeout: 10000 });
    for (let i = 0; i < 6; i++) await phone.locator('#cheer').click();
    await cheered;

    // The vote is saved with the show; deleting takes two presses.
    await panel.locator('#guests-clear').click();
    assert.equal(await panel.locator('#guests-shown .guest-item').count(), 2);
    await panel.locator('#guests-clear').click();
    await panel.locator('#guests-shown .guest-item').first().waitFor({ state: 'detached' });
    await p.waitForTimeout(800);
    await p.reload();
    await waitForStudio(p);
    assert.equal(await panel.locator('#guests-question').inputValue(), 'What comes next?');
    assert.equal(await panel.locator('.guest-choice').count(), 2);
    assert.deepEqual(errors, []);
    console.log('guests-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
