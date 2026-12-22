// Line art and 3D objects as Workshop layers: text, an SVG, a picture and an STL
// model, plus the shader starters.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>window.svgRan = 1</script>
<g fill="#00ff00"><path fill-rule="evenodd" d="M0 0h100v100h-100zM30 30h40v40h-40z"/></g><text x="5" y="5">no</text></svg>`;
// A tetrahedron as ASCII STL.
const V = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]];
const STL = 'solid t\n' + [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]].map((f) => 'facet normal 0 0 0\nouter loop\n' + f.map((i) => 'vertex ' + V[i].join(' ')).join('\n') + '\nendloop\nendfacet').join('\n') + '\nendsolid t\n';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const failed = await p.evaluate(async () => {
      const { testCompile } = await import('/shader-lab.js');
      const { STARTERS } = await import('/shader-starters.js');
      const out = [];
      for (const [id, s] of Object.entries(STARTERS)) {
        try {
          testCompile(s.source);
        } catch (e) {
          out.push(id + ': ' + e.message);
        }
      }
      return out;
    });
    assert.deepEqual(failed, []);

    await p.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => p.locator('[data-w="' + k + '"]'),
      body = w('engine-body'),
      param = (k) => body.locator('[data-param="' + k + '"]');
    const settled = () => p.waitForFunction(() => document.querySelector('[data-w="state"]').textContent === 'Preview ready' && !document.querySelector('[data-w="take"]').disabled);
    // Pixels of a sort on the preview, as a share of it.
    const share = (test) => p.evaluate((code) => {
      const c = document.querySelector('[data-w="canvas"]'),
        k = Object.assign(document.createElement('canvas'), { width: 160, height: 90 }).getContext('2d');
      k.drawImage(c, 0, 0, 160, 90);
      const d = k.getImageData(0, 0, 160, 90).data,
        is = new Function('r', 'g', 'b', 'return ' + code);
      let n = 0;
      for (let i = 0; i < d.length; i += 4) n += is(d[i], d[i + 1], d[i + 2]) ? 1 : 0;
      return n / 14400;
    }, test);
    const until = async (test, ok, what) => {
      const end = Date.now() + 8000;
      let v;
      while (!ok((v = await share(test)))) {
        if (Date.now() > end) assert.fail(what + ': ' + v);
        await p.waitForTimeout(80);
      }
    };
    await settled();
    // Only the new layer shows.
    await p.getByRole('checkbox', { name: /^Show / }).first().uncheck();
    await settled().catch(() => {});

    await w('engine').selectOption('vector');
    await w('add').click();
    await param('look').selectOption('filled');
    await param('drawing').selectOption('whole');
    await param('colorB').fill('#ff0000');
    await param('text').fill('HI');
    await until('r > 180 && g < 60', (v) => v > 0.05 && v < 0.6, 'red text');
    await body.locator('input[type=file]').setInputFiles({ name: 'frame.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
    await until('g > 180 && r < 60', (v) => v > 0.1, 'the SVG in its own green');
    // The square hole in its middle stays open.
    const middle = await p.evaluate(() => {
      const c = document.querySelector('[data-w="canvas"]');
      const k = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      k.drawImage(c, c.width / 2, c.height / 2, 1, 1, 0, 0, 1, 1);
      return k.getImageData(0, 0, 1, 1).data[1];
    });
    assert.ok(middle < 60, 'hole ' + middle);
    assert.equal(await p.evaluate(() => window.svgRan), undefined);
    await body.locator('input[type=file]').setInputFiles({ name: 'notes.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<p>hello</p>') });
    await body.getByText('That file is not an SVG drawing.').waitFor();
    // A picture becomes outlines.
    const png = await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 200, height: 200 }),
        k = c.getContext('2d');
      k.fillStyle = '#000';
      k.fillRect(0, 0, 200, 200);
      k.fillStyle = '#fff';
      k.arc(100, 100, 60, 0, 7);
      k.fill();
      return c.toDataURL('image/png').split(',')[1];
    });
    await body.locator('input[type=file]').setInputFiles({ name: 'disc.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await param('look').selectOption('lines');
    await until('r + g + b > 250', (v) => v > 0.004 && v < 0.12, 'a thin ring of outlines');

    await p.getByRole('checkbox', { name: 'Show Line art' }).uncheck();
    await w('engine').selectOption('solid');
    await w('add').click();
    await until('r + g + b > 120', (v) => v > 0.03, '3D text');
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/solid.png' });
    await body.locator('input[type=file]').setInputFiles({ name: 'tetra.stl', mimeType: 'model/stl', buffer: Buffer.from(STL) });
    await param('look').selectOption('clay');
    await param('colorA').fill('#0000ff');
    await param('colorB').fill('#0000ff');
    await until('b > 60 && b > r * 2', (v) => v > 0.02, 'the model in blue');
    await settled();
    await w('take').click();
    await p.waitForFunction(() => /is live/.test(document.querySelector('[data-w="state"]').textContent));
    // It comes back from storage with the model and the drawing.
    await p.waitForTimeout(600);
    await p.evaluate(() => (location.hash = '#stage'));
    await p.reload();
    await waitForStudio(p);
    const kinds = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.workshop.v1')).model.layers.map((l) => [l.engine, !!(l.settings.model || l.settings.art)]));
    assert.deepEqual(kinds.slice(-2), [['vector', true], ['solid', true]]);
    assert.deepEqual(errors, []);
    console.log('Shapes smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
