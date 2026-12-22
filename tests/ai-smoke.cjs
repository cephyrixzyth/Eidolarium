// AI assistants: a change that is asked first, a shader tried out of sight, and a
// shader written by a stand-in language model that gets it wrong the first time.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const http = require('node:http');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

const shader = (body) => '/*{"ISFVSN":"2",\n"INPUTS":[{"NAME":"warmth","TYPE":"float","DEFAULT":0.9}]}*/\nvoid main() {\n' + body + '\n}';
const good = shader('  gl_FragColor = vec4(warmth, 0.2, 0.1, 1.0);');
const bad = shader('  gl_FragColor = vec4(missing, 0.0, 0.0, 1.0);');

const send = (path, body) =>
  fetch(url + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1', 'X-Eidolarium-Client': 'mcp' },
    body: JSON.stringify(body),
  }).then((r) => r.json());

(async () => {
  const asked = [];
  const model = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      asked.push(JSON.parse(text));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: '```glsl\n' + (asked.length === 1 ? bad : good) + '\n```' } }] }));
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#settings'));
    const setting = (label) => p.locator('#settings-ai').getByLabel(label, { exact: true });
    await p.waitForFunction(async () => (await (await fetch('/api/info')).json()).studioConnected);

    // Straight through, then asked first.
    assert.equal((await send('api/command', { type: 'macro', index: 0, value: 0.5 })).ok, true);
    assert.match((await send('api/command', { type: 'cue', index: 500 })).error, /no cue 501/);
    await setting('An assistant may change the show').selectOption('ask');
    const refused = send('api/command', { type: 'action', id: 'blackout' });
    await p.getByRole('alertdialog', { name: 'An assistant asks' }).waitFor();
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/ai-ask.png' });
    await p.getByRole('button', { name: 'No', exact: true }).click();
    assert.match((await refused).error, /said no/);
    const added = send('api/ask', { kind: 'add_shader', name: 'Warm plate', source: good });
    await p.getByRole('button', { name: 'Allow', exact: true }).click();
    const { sceneId, error } = await added;
    assert.match(sceneId || error, /^user-/);

    // Out of sight: a picture, or the compiler's error with the file's own line number.
    const live = (await (await fetch(url + 'api/state')).json()).sceneId;
    const { image } = await send('api/ask', { kind: 'preview', sceneId });
    const pixel = await p.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, 1, 1);
      return [...x.getImageData(0, 0, 1, 1).data];
    }, image);
    assert.ok(Math.abs(pixel[0] - 230) < 8 && pixel[1] < 70, String(pixel));
    assert.match((await send('api/ask', { kind: 'preview', source: bad })).error, /0:4: 'missing'/);
    assert.equal((await (await fetch(url + 'api/state')).json()).sceneId, live);
    const { notices } = await send('api/ask', { kind: 'diagnostics' });
    assert.ok(notices.some((n) => n.message === '[AI] Not done: press "Blackout".'), JSON.stringify(notices));

    // The Workshop writes one with the model.
    await setting('Language model server').fill('http://127.0.0.1:' + model.address().port + '/v1');
    await setting('Model name').fill('test-model');
    await setting('Model name').press('Tab');
    await p.evaluate(() => (location.hash = '#workshop'));
    await p.locator('[data-w="start"]').click();
    await p.locator('[data-w="engine"]').selectOption('shader');
    await p.locator('[data-w="add"]').click();
    const lab = p.locator('details[data-s="ai"]').first();
    await lab.locator('summary').click();
    await lab.locator('[data-s="wish"]').fill('a warm plate');
    await lab.locator('[data-s="write"]').click();
    await p.waitForFunction(() => /Done after 2 tries/.test(document.querySelector('[data-s="ai-status"]').textContent));
    assert.equal(await p.locator('[data-s="source"]').first().inputValue(), good);
    assert.match(asked[1].messages.at(-1).content, /missing/);
    assert.equal(asked[0].model, 'test-model');
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/ai-shader.png' });
    assert.deepEqual(errors, []);
    console.log('AI smoke passed');
  } finally {
    await browser.close();
    model.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
