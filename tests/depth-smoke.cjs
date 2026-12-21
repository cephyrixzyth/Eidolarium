// Depth effects end to end in the browser: the depth worker loads ONNX Runtime
// Web (fetched by tools/fetch-depth.py) with a stand-in model whose "depth" is
// brightness, and the near key keeps the bright half of a frame.
// EIDOLARIUM_DEPTH_REAL=1 uses the bundled Depth Anything model instead and reports
// its speed (run tools/fetch-depth.py first).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const origin = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const real = Boolean(process.env.EIDOLARIUM_DEPTH_REAL);
  const model = real ? null : [...fs.readFileSync(path.join(__dirname, 'fixtures', 'fake-depth.onnx'))];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(new URL('guide.html', origin).href);
    const result = await page.evaluate(async (bytes) => {
      const { setDepthModel, createDepthMap, depthEffect } = await import('./depth.js');
      if (bytes) setDepthModel(new Uint8Array(bytes).buffer);
      const frame = document.createElement('canvas');
      frame.width = 320;
      frame.height = 180;
      const ctx = frame.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, 160, 180);
      ctx.fillStyle = '#fff';
      ctx.fillRect(160, 0, 160, 180);
      const depth = createDepthMap();
      const started = performance.now();
      while (!depth.values && !depth.error && performance.now() - started < 120000) {
        depth.update(frame, performance.now(), 0);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      if (!depth.values) return { error: depth.error || 'no depth map', status: depth.status };
      const values = depth.values;
      const loaded = performance.now() - started;
      // A few more frames for a steady timing.
      const times = [];
      for (let i = 0; i < 6; i++) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        depth.update(frame, performance.now(), 0);
        await new Promise((resolve) => setTimeout(resolve, 400));
        times.push(depth.ms);
      }
      const out = document.createElement('canvas');
      const settings = { depthEffect: 'near', depthCut: 0.5, depthSoftness: 0.1, fill: '#000000', stroke: '#ffffff' };
      depthEffect(out, frame, values, settings);
      const alpha = (x) => out.getContext('2d').getImageData(x, 90, 1, 1).data[3];
      const near = [alpha(40), alpha(280)];
      depthEffect(out, frame, values, { ...settings, depthEffect: 'far' });
      const far = [alpha(40), alpha(280)];
      depthEffect(out, frame, values, { ...settings, depthEffect: 'map', fill: '#0000ff', stroke: '#ff0000' });
      const map = [...out.getContext('2d').getImageData(280, 90, 1, 1).data];
      depth.dispose();
      return { size: [values.width, values.height], near, far, map, status: depth.status, provider: depth.provider,
        loaded: Math.round(loaded), ms: times.map(Math.round) };
    }, model);
    assert.equal(result.error, undefined, 'depth map: ' + result.error);
    if (real) {
      console.log('Real depth model ran on ' + result.provider + ', map ' + result.size.join('x') + ': first map after ' + result.loaded + ' ms, then ' +
        result.ms.join(', ') + ' ms per frame.');
      return;
    }
    assert.deepEqual(result.size, [280, 154], 'frames go in at a multiple of the 14 px patch');
    assert.ok(result.near[0] < 20 && result.near[1] > 235, 'near keeps the near (bright) half: ' + result.near);
    assert.ok(result.far[0] > 235 && result.far[1] < 20, 'far keeps the far half: ' + result.far);
    assert.ok(result.map[0] > 235 && result.map[2] < 20, 'the depth picture colours near in the outline colour: ' + result.map);
    console.log('Depth smoke test passed: the depth worker ran a model and near, far and map keyed a frame.');
  } finally {
    await browser.close();
  }
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
