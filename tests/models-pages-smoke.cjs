// Animated 3D models, Gaussian splats and web pages as Workshop layers. Starts its
// own launcher, a small site, and the browser that the launcher opens pages in.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const root = path.join(__dirname, '..');
const port = Number(process.env.EIDOLARIUM_PAGES_PORT || 4891);
const url = 'http://127.0.0.1:' + port + '/';

// Green on nothing; a click turns it blue, typing red, and music yellow.
const SITE = `<!doctype html><title>Site</title><body style="margin:0;height:4000px">
<a id="box" href="/second" target="_blank" style="position:fixed;left:0;top:0;width:50%;height:100%;background:#0c0"></a>
<input id="in" style="position:fixed;right:0;top:0;width:40%;height:50%;opacity:0">
<script>document.getElementById('in').oninput = (e) => { if (e.target.value === 'hi') box.style.background = '#c00'; };
addEventListener('scroll', () => { if (scrollY > 1500) box.style.background = '#c0c'; });
addEventListener('eidolarium', (e) => { if (e.detail.level >= 0) box.style.background = '#cc0'; });</script>`;
const SECOND = '<!doctype html><body style="margin:0;background:#00c"><script>alert("hello")</script>';

// A wall of splats: red on the left, blue on the right. y points down, as scanners have it.
function splats() {
  const names = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'],
    rows = [];
  for (let x = 0; x < 30; x++) for (let y = 0; y < 20; y++) rows.push([x / 10, y / 10, 0, x < 15 ? 1.7 : -1.7, -1.7, x < 15 ? -1.7 : 1.7, 6, -2.8, -2.8, -2.8, 1, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex ' + rows.length + '\n' + names.map((n) => 'property float ' + n + '\n').join('') + 'end_header\n'),
    Buffer.from(new Float32Array(rows.flat()).buffer),
  ]);
}

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-pages-'));
  const site = http.createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(req.url === '/second' ? SECOND : SITE));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const page = 'http://127.0.0.1:' + site.address().port + '/';
  // Containers and CI often cannot run the browser's own sandbox.
  const wrapped = path.join(data, 'browser');
  fs.writeFileSync(wrapped, '#!/bin/sh\nexec "' + chromium.executablePath() + '" --no-sandbox "$@"\n', { mode: 0o755 });
  const launcher = spawn(process.env.EIDOLARIUM_PYTHON || 'python3', ['launch.py', '--no-browser', '--port', String(port)], {
    cwd: root, env: { ...process.env, EIDOLARIUM_DATA: data, EIDOLARIUM_BROWSER: wrapped }, stdio: 'ignore',
  });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(url + 'api/info').then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => p.locator('[data-w="' + k + '"]'),
      body = w('engine-body'),
      param = (k) => body.locator('[data-param="' + k + '"]');
    const settled = () => p.waitForFunction(() => document.querySelector('[data-w="state"]').textContent === 'Preview ready' && !document.querySelector('[data-w="take"]').disabled);
    const share = (test) => p.evaluate((code) => {
      const c = document.querySelector('[data-w="canvas"]'),
        k = Object.assign(document.createElement('canvas'), { width: 160, height: 90 }).getContext('2d');
      k.drawImage(c, 0, 0, 160, 90);
      const d = k.getImageData(0, 0, 160, 90).data,
        is = new Function('r', 'g', 'b', 'x', 'return ' + code);
      let n = 0;
      for (let i = 0; i < d.length; i += 4) n += is(d[i], d[i + 1], d[i + 2], ((i / 4) % 160) / 160) ? 1 : 0;
      return n / 14400;
    }, test);
    const until = async (test, ok, what, wait = 10000) => {
      const end = Date.now() + wait;
      let v;
      while (!ok((v = await share(test)))) {
        if (Date.now() > end) {
          await shot('failed');
          assert.fail(what + ': ' + v + '. The layer says: ' + (await body.innerText()).replace(/\s+/g, ' '));
        }
        await p.waitForTimeout(80);
      }
    };
    const shot = (name) => process.env.EIDOLARIUM_SHOTS && p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/' + name + '.png' });
    const only = (name) => p.getByRole('checkbox', { name: 'Show ' + name }).uncheck();
    await settled();
    await p.getByRole('checkbox', { name: /^Show / }).first().uncheck();
    await settled().catch(() => {});

    // A skinned model with three animations and a morph target.
    await w('engine').selectOption('figure');
    await w('add').click();
    await body.locator('input[accept*=".glb"]').setInputFiles(path.join(__dirname, 'fixtures', 'bending-post.glb'));
    await until('r > 120 && r > g * 1.5', (v) => v > 0.01, 'the red post');
    const names = await param('move').locator('option').allTextContents();
    for (const n of ['left', 'right', 'walk']) assert.ok(names.includes(n), 'animation ' + n + ' in ' + names);
    // Its two cards have KTX2 textures: one of each kind, the second one also packed with Zstandard.
    await body.locator('input[accept*=".glb"]').setInputFiles(path.join(__dirname, 'fixtures', 'ktx2-cards.glb'));
    await until('g > 120 && r < 60 && b < 60 && x < 0.55', (v) => v > 0.02, 'the green KTX2 texture');
    await until('b > 120 && r < 60 && g < 60 && x > 0.45', (v) => v > 0.02, 'the blue KTX2 texture');
    await body.locator('input[accept*=".glb"]').setInputFiles(path.join(__dirname, 'fixtures', 'bending-post.glb'));
    await body.locator('input[accept*=".glb"]').setInputFiles({ name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('nothing here') });
    await body.getByText('That file is not a readable GLB or glTF model.').waitFor();
    await shot('figure');
    await only('Animated 3D model');

    await w('engine').selectOption('splat');
    await w('add').click();
    await body.locator('input[accept*=".splat"]').setInputFiles({ name: 'wall.ply', mimeType: 'application/octet-stream', buffer: splats() });
    await until('r > 120 && b < 60 && x < 0.55', (v) => v > 0.05, 'red splats on the left');
    await until('b > 120 && r < 60 && x > 0.45', (v) => v > 0.05, 'blue splats on the right');
    await body.getByText('600 splats').waitFor();
    await shot('splat');
    await only('Gaussian splats');

    // The page: seen, clicked, typed in, scrolled and told about the music.
    await w('engine').selectOption('web');
    await w('add').click();
    await param('url').fill('javascript://x');
    await param('url').press('Enter');
    await body.getByText('Use an address that starts with').waitFor();
    await param('url').fill(page);
    await param('url').press('Enter');
    // The launcher gives its browser 20 s to start, and a busy runner needs more than 10.
    await until('g > 198 && g < 210 && r < 12 && b < 12 && x < 0.5', (v) => v > 0.45, 'the green page in its own green', 60000);
    const pad = body.locator('.web-page-pad');
    const { width, height } = await pad.boundingBox();
    await pad.click({ position: { x: width * 0.8, y: height * 0.2 } });
    await p.keyboard.type('hi');
    await until('r > 150 && g < 60 && b < 60 && x < 0.5', (v) => v > 0.45, 'typed text');
    await param('scrolled').check();
    await param('scroll').fill('1');
    await until('r > 150 && b > 150 && g < 60 && x < 0.5', (v) => v > 0.45, 'scrolling');
    await param('scrolled').uncheck();
    await param('music').check();
    await until('r > 150 && g > 150 && b < 60 && x < 0.5', (v) => v > 0.45, 'the music');
    await param('music').uncheck();
    // Nothing behind the page: the backdrop shows on its right half.
    await until('r > 230 && g > 230 && b > 230 && x > 0.5', (v) => v > 0.45, 'white paper');
    await param('clear').check();
    await until('r > 230 && g > 230 && b > 230', (v) => v < 0.01, 'no paper');
    await until('g > 150 && r < 60 && x < 0.5', (v) => v > 0.45, 'the page opened again');
    await shot('page');
    // A link to a new window stays in the layer, and its message box holds nothing up.
    await pad.click({ position: { x: width * 0.2, y: height * 0.5 } });
    await until('b > 150 && r < 60 && g < 60', (v) => v > 0.9, 'the second page');
    await body.getByRole('button', { name: 'Load again' }).click();
    await until('g > 150 && r < 60 && x < 0.5', (v) => v > 0.45, 'the first page');
    await param('css').fill('#box { background: #0cc !important }');
    await param('css').blur();
    await until('g > 150 && b > 150 && r < 60 && x < 0.5', (v) => v > 0.45, 'the extra style');
    await param('url').fill('http://127.0.0.1:9/');
    await param('url').press('Enter');
    await body.getByText('That page could not be opened').waitFor();
    await param('url').fill(page);
    await param('url').press('Enter');

    await settled();
    await w('take').click();
    await p.waitForFunction(() => /is live/.test(document.querySelector('[data-w="state"]').textContent));
    await p.waitForTimeout(600);
    await p.evaluate(() => (location.hash = '#stage'));
    await p.reload();
    await waitForStudio(p);
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.workshop.v1')).model.layers.slice(-3).map((l) => [l.engine, l.settings.file?.name || l.settings.url]));
    assert.deepEqual(kept, [['figure', 'bending-post.glb'], ['splat', 'wall.ply'], ['web', page]]);
    assert.deepEqual(errors, []);
    console.log('Models and pages smoke passed');
  } finally {
    await browser.close();
    launcher.kill();
    await new Promise((r) => launcher.once('exit', r));
    site.close();
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
