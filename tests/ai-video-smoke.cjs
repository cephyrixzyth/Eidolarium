// AI video with a stand-in ComfyUI: a clip from words, one from the picture on
// screen, a reload while it is made, and the finished clip in a clip slot.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const http = require('node:http');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const flow = (image) => Buffer.from(JSON.stringify({ 1: { class_type: 'CLIPTextEncode', inputs: { text: '{prompt}' } }, ...(image && { 2: { class_type: 'LoadImage', inputs: { image: '{start}' } } }) }));

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let clip = null,
    hold = false;
  const prompts = [],
    uploads = [];
  const server = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const body = Buffer.concat(parts),
        path = req.url.split('?')[0],
        json = (v) => res.end(JSON.stringify(v));
      if (path === '/upload/image') return uploads.push(body), json({ name: 'up.jpg', subfolder: '', type: 'input' });
      if (path === '/prompt') return prompts.push(JSON.parse(body).prompt), json({ prompt_id: 'P' + prompts.length, number: prompts.length });
      if (path === '/queue') return json({ queue_running: [], queue_pending: [] });
      if (path === '/view') return res.end(clip);
      const id = path.split('/')[2];
      json(hold ? {} : { [id]: { status: { status_str: 'success' }, outputs: { 9: { images: [{ filename: 'c.webm', subfolder: '', type: 'output' }] } } } });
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
    clip = Buffer.from(await p.evaluate(async () => {
      const { stillToVideo } = await import('/phone-media.js');
      const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
      c.getContext('2d').fillRect(0, 0, 64, 36);
      const v = await stillToVideo(await new Promise((r) => c.toBlob(r)), 1);
      return [...new Uint8Array(await v.arrayBuffer())];
    }));
    const panel = p.locator('#ai-video-panel'),
      job = (name) => panel.locator('.ai-video-job', { hasText: name });
    await panel.getByRole('button', { name: 'Make a clip' }).click();
    await p.getByText('Set the video model under Settings').first().waitFor();
    await p.evaluate(async (address) => {
      const { SETTINGS_KEY } = await import('/settings.js');
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      const values = { 'aiVideo.url': address, 'aiVideo.price': 0.5 };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s.values ? { ...s, values: { ...s.values, ...values } } : { ...s, ...values }));
    }, 'http://127.0.0.1:' + server.address().port);
    await p.reload();
    await waitForStudio(p);

    await panel.locator('input[type=file]').setInputFiles({ name: 'edit.json', mimeType: 'application/json', buffer: Buffer.from('{"nodes":[],"links":[]}') });
    await p.getByText('That is a workflow for editing').first().waitFor();
    await panel.locator('input[type=file]').setInputFiles({ name: 'words.json', mimeType: 'application/json', buffer: flow(false) });
    await panel.getByText('ComfyUI workflow: words.json').waitFor();
    await panel.getByLabel('What happens in it').fill('waves of light');
    await panel.getByLabel('Camera').selectOption('orbit');
    await panel.getByRole('button', { name: 'Make a clip' }).click();
    await job('waves of light').getByText('Ready').waitFor();
    assert.equal(prompts[0][1].inputs.text, 'waves of light, camera orbits around the subject');
    await panel.getByText('about 0.50 spent').waitFor();
    await job('waves of light').getByRole('button', { name: 'Show' }).click();
    await p.waitForFunction(() => document.querySelector('.ai-video-job video')?.videoWidth > 0);
    if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/ai-video.png' });

    // From the screen, and the page is reloaded while the clip is being made.
    hold = true;
    await panel.getByLabel('Make it from').selectOption('pictures');
    await panel.locator('input[accept*=json]').setInputFiles({ name: 'pictures.json', mimeType: 'application/json', buffer: flow(true) });
    await panel.getByRole('button', { name: 'Start picture: use the screen now' }).click();
    await panel.getByRole('img', { name: 'Start picture' }).waitFor();
    await panel.getByLabel('What happens in it').fill('it melts');
    await panel.getByRole('button', { name: 'Make a clip' }).click();
    await job('it melts').getByText('Being made').waitFor();
    assert.equal(prompts[1][2].inputs.image, 'up.jpg');
    assert.ok(uploads[0].includes(Buffer.from([0xff, 0xd8, 0xff])));
    await p.reload();
    await waitForStudio(p);
    await job('it melts').getByText('Being made').waitFor();
    assert.equal(await panel.getByLabel('What happens in it').inputValue(), 'it melts');
    hold = false;
    await job('it melts').getByRole('button', { name: 'To a clip slot' }).click();
    await p.waitForFunction(() => /it melts/.test(document.querySelector('#clip-grid-host').textContent));
    // That clip can be worked on again.
    await panel.getByLabel('Make it from').selectOption('clip');
    assert.match((await panel.getByLabel('Clip to work from').locator('option').allTextContents()).join(), /it melts/);
    await panel.locator('input[accept*=json]').setInputFiles({ name: 'larger.json', mimeType: 'application/json', buffer: Buffer.from('{"1":{"class_type":"LoadVideo","inputs":{"file":"{video}","text":"{prompt}"}}}') });
    await panel.getByLabel('How it should look').fill('larger');
    await panel.getByRole('button', { name: 'Make a clip' }).click();
    await job('larger').getByText('Ready').waitFor();
    assert.ok(uploads[1].includes(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])));
    for (const name of ['larger', 'it melts', 'waves of light']) await job(name).getByRole('button', { name: 'Remove' }).click();
    await p.waitForFunction(() => !document.querySelector('.ai-video-job'));
    assert.deepEqual(errors, []);
    console.log('AI video smoke passed');
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
