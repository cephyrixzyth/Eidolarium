// AI pictures with a stand-in image server: a picture made by hand and by a
// cue-style prompt covers the program, clears, and the prompts stay with the show.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const http = require('node:http');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio, savedShow } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let picture = '';
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      asked.push({ path: req.url, ...JSON.parse(body) });
      res.end(JSON.stringify({ images: [picture] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    picture = await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
      const x = c.getContext('2d');
      x.fillStyle = '#00ff00';
      x.fillRect(0, 0, 64, 36);
      return c.toDataURL('image/png').split(',')[1];
    });
    const panel = p.locator('#ai-pictures-panel');
    await panel.getByLabel('Picture to make now').fill('a green field');
    await panel.getByRole('button', { name: 'Make', exact: true }).click();
    await p.getByText('Set the picture server under Settings').first().waitFor();
    await p.evaluate(async (address) => {
      const { SETTINGS_KEY } = await import('/settings.js');
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      const values = { 'aiPictures.url': address, 'aiPictures.size': '768x432', 'aiPictures.price': 0.02 };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s.values ? { ...s, values: { ...s.values, ...values } } : { ...s, ...values }));
    }, 'http://127.0.0.1:' + server.address().port);
    await p.reload();
    await waitForStudio(p);
    const middle = () =>
      p.evaluate(() => {
        const c = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
        const x = c.getContext('2d');
        x.drawImage(document.querySelector('#program'), 0, 0, 1, 1);
        return [...x.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      });
    const green = async (want) => {
      for (let i = 0; i < 100; i++) {
        const [r, g, b] = await middle();
        if ((g > 240 && r < 15 && b < 15) === want) return;
        await p.waitForTimeout(150);
      }
      assert.fail('the program ' + (want ? 'should show' : 'still shows') + ' the picture: ' + (await middle()));
    };
    await panel.getByLabel('Style for every picture').fill('oil paint');
    await panel.getByLabel('Fade, s').fill('0.2');
    await panel.getByLabel('Fade, s').press('Tab');
    await panel.getByLabel('Picture to make now').fill('a green field');
    await panel.getByRole('button', { name: 'Make', exact: true }).click();
    await panel.getByText('1 picture made since the page opened, about 0.02 spent').waitFor();
    assert.deepEqual([asked[0].path, asked[0].prompt, asked[0].width, asked[0].height], ['/sdapi/v1/txt2img', 'a green field, oil paint', 768, 432]);
    await green(true);
    if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/ai-pictures.png' });
    await panel.getByRole('button', { name: 'Clear picture' }).click();
    await green(false);

    // A prompt that starts from the picture on screen.
    await panel.getByRole('button', { name: 'Add prompt' }).click();
    await panel.getByLabel('Prompts, one per line').fill('fog\nrain');
    await panel.getByLabel('Start from').selectOption('program');
    await panel.getByRole('button', { name: 'Make Prompt 1' }).click();
    await panel.getByText('2 pictures made').waitFor();
    assert.equal(asked[1].path, '/sdapi/v1/img2img');
    assert.ok(asked[1].init_images[0].length > 1000);
    await green(true);
    const saved = await savedShow(p);
    assert.equal(saved.aiPictures.prompts[0].text, 'fog\nrain');
    assert.equal(saved.aiPictures.style, 'oil paint');
    assert.equal(await panel.getByRole('button', { name: 'Follow the music' }).getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
    console.log('AI pictures passed: made by hand and from the screen, shown, cleared, counted and saved.');
  } finally {
    server.close();
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
