// HDR and EXR pictures, a surrounding that lights a 3D model, EXR stills, and
// highlights beyond white in a projector window. No HDR screen is needed: the
// page is told that it has one, and the numbers sent to it are read back.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
// Software graphics cannot show a WebGPU canvas, so the frame is drawn into a
// texture that can be read instead.
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4873/';

// 64 × 32: green light above, blue below, both beyond white.
function radiance() {
  const rows = [Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 32 +X 64\n')];
  for (let y = 0; y < 32; y++) {
    const [r, g, b, e] = y < 16 ? [0, 128, 0, 131] : [0, 0, 128, 131];
    rows.push(Buffer.from([2, 2, 0, 64, ...[r, g, b, e].flatMap((v) => [128 + 64, v])]));
  }
  return { name: 'field.hdr', mimeType: '', buffer: Buffer.concat(rows) };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1340, height: 1000 }, acceptDownloads: true });
    await context.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (q === '(dynamic-range: high)' ? { matches: !window.top.noHdr && !window.opener?.noHdr } : real(q));
    });
    const p = await context.newPage();
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const shot = (name, page = p) => process.env.EIDOLARIUM_SHOTS && page.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/' + name + '.png' });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => p.locator('[data-w="' + k + '"]'),
      body = w('engine-body');
    const ready = () => p.waitForFunction(() => document.querySelector('[data-w="state"]').textContent === 'Preview ready' && !document.querySelector('[data-w="take"]').disabled);
    // The colours at a place of the preview.
    const at = (x, y) => p.evaluate(([x, y]) => {
      const c = document.querySelector('[data-w="canvas"]'),
        k = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }).getContext('2d');
      k.drawImage(c, 0, 0, 64, 36);
      return [...k.getImageData(x * 64, y * 36, 1, 1).data.slice(0, 3)];
    }, [x, y]);
    const until = async (read, ok, what) => {
      const end = Date.now() + 15000;
      for (;;) {
        const v = await read();
        if (ok(v)) return v;
        if (Date.now() > end) {
          await shot('failed');
          assert.fail(what + ': ' + v);
        }
        await p.waitForTimeout(80);
      }
    };
    await ready();
    await p.getByRole('checkbox', { name: /^Show / }).first().uncheck();

    // As a picture: light far beyond white is brought down, green stays green.
    await w('engine').selectOption('media');
    await w('add').click();
    await body.locator('select[data-param="source"]').selectOption('image');
    await body.locator('input[accept*=".hdr"]').setInputFiles(radiance());
    await body.getByText('field.hdr · 64 × 32 · embedded').waitFor();
    await until(() => at(0.5, 0.3), ([r, g, b]) => g > 90 && g > r * 2 && g > b * 2, 'green above');
    await until(() => at(0.5, 0.7), ([r, g, b]) => b > 90 && b > r * 2 && b > g * 2, 'blue below');
    await shot('hdr-picture');
    await p.getByRole('checkbox', { name: 'Show Media and sprites' }).uncheck();

    // As the light round a model, and behind it.
    await w('engine').selectOption('figure');
    await w('add').click();
    await body.locator('input[accept*=".glb"]').setInputFiles(path.join(__dirname, 'fixtures', 'bending-post.glb'));
    await body.locator('input[accept=".hdr,.exr"]').setInputFiles({ name: 'broken.hdr', mimeType: '', buffer: Buffer.from('nothing') });
    await body.getByText('Choose an .hdr or .exr picture.').waitFor();
    await body.locator('input[accept=".hdr,.exr"]').setInputFiles(radiance());
    await body.getByText('Lit by field.hdr.').waitFor();
    await body.locator('[data-param="skyShown"]').check();
    await until(() => at(0.08, 0.15), ([r, g, b]) => g > 120 && b < g / 2, 'the green sky');
    await until(() => at(0.08, 0.85), ([r, g, b]) => b > 120 && g < b / 2, 'the blue ground');
    await shot('hdr-sky');

    // An EXR still of the same picture.
    await ready();
    await w('size').selectOption('1280');
    await w('fine').selectOption('exr');
    const [still] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), w('still').click()]);
    assert.match(still.suggestedFilename(), /\.exr$/);
    const exr = fs.readFileSync(await still.path());
    if (process.env.EIDOLARIUM_SHOTS) fs.writeFileSync(process.env.EIDOLARIUM_SHOTS + '/still.exr', exr);
    const read = await p.evaluate(async (b64) => {
      const { readHdr } = await import('/hdr-image.js');
      const image = await readHdr(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]));
      const px = (x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
      return { size: [image.width, image.height], top: px(100, 100), low: px(100, 620) };
    }, exr.toString('base64'));
    assert.deepEqual(read.size, [1280, 720]);
    assert.ok(read.top[1] > 0.2 && read.top[2] < read.top[1] / 2 && read.top[3] === 1, 'green light above: ' + read.top);
    assert.ok(read.low[2] > 0.2 && read.low[1] < read.low[2] / 2, 'blue light below: ' + read.low);

    // A projector window: white goes out as three times white, grey as it was.
    const seen = await p.evaluate(async () => {
      const { createMappedOutput, layoutConfig } = await import('/projection.js');
      const { setHdr, hdrShown } = await import('/hdr-output.js');
      const notes = [];
      const frame = Object.assign(document.createElement('canvas'), { width: 64, height: 32 }),
        g = frame.getContext('2d');
      g.fillStyle = '#808080';
      g.fillRect(0, 0, 64, 32);
      g.fillStyle = '#fff';
      g.fillRect(32, 0, 32, 32);
      const host = document.body.appendChild(document.createElement('div'));
      host.style.cssText = 'position:fixed;left:0;top:0;width:64px;height:32px;z-index:9';
      const canvas = host.appendChild(document.createElement('canvas'));
      const output = createMappedOutput(canvas),
        config = layoutConfig('solo').outputs[0];
      const draw = (change = {}) => output.render(frame, { ...config, ...change }, { width: 64, height: 32 });
      let device, texture;
      const configure = GPUCanvasContext.prototype.configure;
      GPUCanvasContext.prototype.configure = function (how) {
        device = how.device;
        configure.call(this, how);
      };
      GPUCanvasContext.prototype.getCurrentTexture = () => (texture = device.createTexture({ size: [64, 32], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }));
      const pixels = async (change, wait = 10000) => {
        setHdr({ on: false });
        setHdr({ on: true, boost: 3, from: 0.7 }, (text) => notes.push(text));
        const end = performance.now() + wait;
        for (draw(change); !hdrShown(canvas); draw(change)) {
          if (performance.now() > end) return null;
          await new Promise((r) => setTimeout(r, 30));
        }
        const buffer = device.createBuffer({ size: 512 * 32, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
          encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: 512 }, [64, 32]);
        device.queue.submit([encoder.finish()]);
        await buffer.mapAsync(GPUMapMode.READ);
        const { fromHalf } = await import('/splat-file.js'),
          half = new Uint16Array(buffer.getMappedRange());
        return [10, 50].map((x) => fromHalf(half[(16 * 64 + x) * 4]));
      };
      const out = {};
      draw();
      out.off = host.children.length;
      out.on = await pixels();
      out.dim = await pixels({ tone: { ...config.tone, brightness: 0.5 } });
      window.noHdr = true;
      out.plain = await pixels({}, 500);
      window.noHdr = false;
      setHdr({ on: false });
      out.left = host.children.length;
      output.dispose();
      host.remove();
      return { ...out, notes, tone: config.tone };
    });
    console.log(JSON.stringify(seen));
    assert.equal(seen.off, 1);
    assert.ok(Math.abs(seen.on[0] - 0.502) < 0.01 && Math.abs(seen.on[1] - 1.613) < 0.02, 'grey stays, white is lifted: ' + seen.on);
    assert.ok(seen.dim[1] < 1, 'colour correction comes first: ' + seen.dim);
    assert.equal(seen.plain, null);
    assert.equal(seen.left, 1);
    assert.ok(seen.notes.includes('HDR highlights are on.') && seen.notes.some((n) => n.startsWith('This screen is not showing HDR')), seen.notes.join());

    // The same through Settings and a real window.
    await p.evaluate(() => (location.hash = '#stage'));
    await p.evaluate(() => (location.hash = '#settings'));
    await p.locator('#setting-output-hdr').check();
    await p.evaluate(() => (location.hash = '#stage'));
    await p.evaluate(async () => (await import('/hdr-output.js')).setHdr({}, (text) => (window.hdrNote ||= text)));
    const [popup] = await Promise.all([p.waitForEvent('popup'), p.locator('#open-output').click()]);
    await p.waitForFunction(() => window.hdrNote === 'HDR highlights are on.');
    await shot('hdr-window', popup);
    await popup.close();

    // Finer colour: the picture reaches the end of the line in half floats.
    await p.evaluate(() => (location.hash = '#settings'));
    await p.locator('#setting-quality-fine').check();
    await p.goto('about:blank');
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const fine = () => p.evaluate(async () => {
      const { isFine } = await import('/fine-colour.js'),
        c = document.getElementById('program'),
        { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height, { pixelFormat: 'rgba-float16' });
      // Values that lie between two of the 256 levels.
      let between = 0;
      for (let i = 0; i < data.length; i += 4) between += Math.abs(data[i] * 255 - Math.round(data[i] * 255)) > 0.1;
      return [isFine(c), between];
    });
    await p.locator('body').press('Period'); // fades to the next scene
    await until(fine, ([is, between]) => is && between > 100, 'finer colour');
    await shot('fine-colour');
    assert.deepEqual(errors, []);
    console.log('HDR smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
