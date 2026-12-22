// Start the local studio first. Output options on the Projection page: rotation,
// black level, LUT, dense smooth mesh, painted mask, warp brush and warp files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EIDOLARIUM_CHROME || undefined });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));

    // The renderer on its own, against known pictures.
    await p.goto(new URL('guide.html', url).href);
    const drawn = await p.evaluate(async () => {
      const { layoutConfig, createMappedOutput } = await import('./projection.js');
      const { regularMesh, maskPicture } = await import('./projection-advanced.js');
      const { parseCube } = await import('./output-depth.js');
      const out = document.createElement('canvas');
      document.body.append(out);
      const frame = document.createElement('canvas');
      frame.width = 400;
      frame.height = 200;
      const f = frame.getContext('2d');
      f.fillStyle = '#f00';
      f.fillRect(0, 0, 200, 200);
      f.fillStyle = '#00f';
      f.fillRect(200, 0, 200, 200);
      const r = createMappedOutput(out);
      const at = (x, y) => [...out.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3);
      const show = (o, size = {}) => r.render(frame, o, { width: 400, height: 200, ...size });
      const fresh = () => layoutConfig().outputs[0];
      const result = {};
      let o = fresh();
      const n = 17;
      o.mesh = regularMesh(n, n).map(([x, y]) => [Math.min(1, x + 0.2 * Math.sin(Math.PI * x)), y]);
      o.meshSize = [n, n];
      show(o);
      result.dense = [at(250, 100), at(300, 100)];
      o = fresh();
      o.mesh = regularMesh();
      o.mesh[4] = [0.6, 0.5];
      o.smooth = true;
      show(o);
      result.smooth = [at(225, 100), at(255, 100)];
      o = fresh();
      const rows = [];
      for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let c = 0; c < 2; c++) rows.push(g + ' ' + c + ' ' + b);
      o.lut = parseCube('LUT_3D_SIZE 2\n' + rows.join('\n'), 'swap.cube');
      show(o);
      result.lut = at(50, 100);
      o.lut.amount = 0.5;
      show(o);
      result.half = at(50, 100);
      o = fresh();
      o.rotate = 90;
      show(o, { width: 200, height: 400 });
      result.turned = [out.width, out.height, out.style.transform];
      o = fresh();
      f.fillStyle = '#000';
      f.fillRect(0, 0, 400, 200);
      o.feather.right = 0.25;
      o.blend = { gamma: 2.2, curve: 1, lift: 0.1 };
      show(o);
      result.lift = [at(100, 100), at(350, 100)];
      f.fillStyle = '#fff';
      f.fillRect(0, 0, 400, 200);
      const mask = document.createElement('canvas');
      mask.width = 64;
      mask.height = 36;
      const m = mask.getContext('2d');
      m.fillStyle = '#fff';
      m.fillRect(0, 0, 64, 36);
      m.fillStyle = '#000';
      m.fillRect(0, 0, 32, 36);
      o = fresh();
      o.maskPicture = mask.toDataURL('image/png');
      await new Promise((done) => maskPicture(o.maskPicture, done));
      show(o);
      result.mask = [at(80, 100), at(320, 100)];
      // Two frames of delay: the first picture shows again on the third draw.
      o = fresh();
      o.delay = 2;
      for (const colour of ['#f00', '#0f0', '#00f', '#fff']) {
        f.fillStyle = colour;
        f.fillRect(0, 0, 400, 200);
        show(o);
      }
      result.delay = at(100, 100);
      r.dispose();
      return result;
    });
    const close = (a, b, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= 6, what + ': ' + a + ' expected ' + b));
    close(drawn.dense[0], [255, 0, 0], 'dense mesh, left');
    close(drawn.dense[1], [0, 0, 255], 'dense mesh, right');
    close(drawn.smooth[0], [255, 0, 0], 'smooth mesh, left');
    close(drawn.smooth[1], [0, 0, 255], 'smooth mesh, right');
    close(drawn.lut, [0, 255, 0], 'LUT');
    close(drawn.half, [128, 128, 0], 'half LUT');
    assert.deepEqual(drawn.turned.slice(0, 2), [400, 200]);
    close(drawn.lift[0], [26, 26, 26], 'black level outside the overlap');
    close(drawn.lift[1], [0, 0, 0], 'black level inside the overlap');
    close(drawn.mask[0], [0, 0, 0], 'painted mask');
    close(drawn.mask[1], [255, 255, 255], 'painted mask, open side');
    close(drawn.delay, [0, 255, 0], 'frame delay');

    // The panel in the studio.
    await p.goto(url);
    await waitForStudio(p);
    await p.locator('[data-page=mapping]').click();
    const opt = (k) => p.locator('[data-opt="' + k + '"]');
    const extra = (k) => p.locator('[data-extra="' + k + '"]');
    const file = async (button, name, text) => {
      const [chooser] = await Promise.all([p.waitForEvent('filechooser'), opt(button).click()]);
      await chooser.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) });
    };
    await opt('rotate').selectOption('180');
    await opt('fps').fill('500');
    await opt('fps').press('Enter');
    assert.equal(await opt('fps').inputValue(), '120', 'held to the largest cap');
    await file('lut', 'warm.cube', 'TITLE "Warm"\nLUT_1D_SIZE 2\n0 0 0\n1 .9 .8\n');
    await p.waitForFunction(() => document.querySelector('[data-opt="lut-name"]').textContent === 'Warm');
    await p.click('#mapping-undo');
    assert.equal(await opt('lut-name').textContent(), '', 'undo removes the LUT');
    await p.click('#mapping-redo');
    await opt('guides').selectOption('safe');
    assert.equal(await p.locator('.mp-guides').isVisible(), true);

    // The warp brush makes a fine mesh and pushes it.
    await extra('tool').selectOption('push');
    assert.equal(await extra('mesh-columns').inputValue(), '17');
    const stageBox = async () => {
      await p.locator('.mp-stage').scrollIntoViewIfNeeded();
      return p.locator('.mp-stage').boundingBox();
    };
    const save = async () => {
      const [d] = await Promise.all([p.waitForEvent('download'), opt('save').click()]);
      return d;
    };
    await opt('format').selectOption('data');
    const before = fs.readFileSync(await (await save()).path(), 'utf8');
    let stage = await stageBox();
    await p.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await p.mouse.down();
    await p.mouse.move(stage.x + stage.width / 2 + 40, stage.y + stage.height / 2, { steps: 6 });
    await p.mouse.up();
    const after = fs.readFileSync(await (await save()).path(), 'utf8');
    assert.notEqual(after, before, 'the brush moved the mesh');
    // Resetting and opening the saved file brings the push back.
    await extra('tool').selectOption('mesh');
    await extra('reset-mesh').click();
    await opt('rotate').selectOption('0');
    await file('open', 'warp.data', after);
    await p.waitForFunction(() => /Opened the warp mesh/.test(document.querySelector('#notice').textContent));
    for (const format of ['mpcdi', 'alpha', 'csv']) {
      await opt('format').selectOption(format);
      assert.ok(fs.statSync(await (await save()).path()).size > 100, format + ' saved');
    }
    // Painting a mask stores it with the output.
    await extra('tool').selectOption('paint');
    stage = await stageBox();
    await p.mouse.move(stage.x + 60, stage.y + 60);
    await p.mouse.down();
    await p.mouse.move(stage.x + 160, stage.y + 90, { steps: 4 });
    await p.mouse.up();
    await p.waitForFunction(() => !document.querySelector('[data-paint="clear"]').disabled);
    // Shift-click selects several mesh points.
    await extra('tool').selectOption('mesh');
    await extra('select-row').click();
    assert.equal(await p.locator('[data-vertex][aria-pressed="true"]').count(), 17);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT, fullPage: true });
    assert.deepEqual(errors, []);
    console.log('Output options smoke test passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
