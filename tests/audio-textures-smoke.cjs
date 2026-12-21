// Shaders can read the log-frequency spectrum and its history without declaring them,
// and the live studio fills them from the audio input.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

const source = `/*{"ISFVSN":"2","INPUTS":[]}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  gl_FragColor = vec4(texture(eidolariumSpectrum, vec2(uv.x, 0.5)).r, texture(eidolariumSpectrumHistory, uv).r, 0.0, 1.0);
}`;

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const pg = await browser.newPage({ viewport: { width: 1000, height: 800 } });
    const errors = [];
    pg.on('pageerror', (e) => errors.push(e.message));
    await pg.goto(new URL('output.html', url).href);
    const seen = await pg.evaluate(async (src) => {
      const { shaderLab } = await import('./shader-lab.js');
      const output = document.createElement('canvas');
      output.width = output.height = 64;
      const player = shaderLab.createPlayer(output, shaderLab.validate({ source: src }));
      const logSpectrum = new Uint8Array(64);
      logSpectrum[10] = 255;
      const history = new Uint8Array(64 * 64);
      history[40] = 255; // newest frame, band 40
      history[32 * 64 + 20] = 255; // 32 frames ago, band 20
      const controls = { scale: 0.5, motion: 0.5, intensity: 0.5, hue: 0 };
      player.render(0, controls, { logSpectrum, history });
      const px = (x, y) => [...output.getContext('2d').getImageData(x, y, 1, 1).data];
      const result = {
        spectrumOn: px(10, 5)[0],
        spectrumOff: px(30, 5)[0],
        newest: px(40, 63)[1],
        newestAbove: px(40, 20)[1],
        older: px(20, 31)[1],
        olderElsewhere: px(20, 63)[1],
      };
      // Frames from an older studio without these fields stay silent, not broken.
      player.render(1 / 30, controls, {});
      result.silent = px(10, 5)[0];
      player.dispose();
      return result;
    }, source);
    assert.ok(seen.spectrumOn > 200 && seen.spectrumOff < 10, JSON.stringify(seen));
    assert.ok(seen.newest > 200 && seen.newestAbove < 10, 'the newest frame is at the bottom: ' + JSON.stringify(seen));
    assert.ok(seen.older > 100 && seen.olderElsewhere < 10, 'older frames sit higher up: ' + JSON.stringify(seen));
    assert.equal(seen.silent, 0);

    // In the studio the internal pulse fills the spectrum and its history over time.
    const studio = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    studio.on('pageerror', (e) => errors.push(e.message));
    await studio.goto(url + '#stage');
    await waitForStudio(studio);
    const live = await studio.evaluate(async () => {
      const { createInput } = await import('./audio.js');
      const input = createInput(new Audio(), () => {});
      input.set('pulse');
      let frame;
      for (let i = 0; i < 40; i++) frame = input.sample(i / 30);
      return {
        bands: frame.logSpectrum.filter((v) => v > 0).length,
        rows: new Set(Array.from({ length: 40 }, (_, r) => frame.history.slice(r * 64, r * 64 + 64).join(','))).size,
        sub: frame.sub,
        lowMid: frame.lowMid,
      };
    });
    assert.ok(live.bands > 0, JSON.stringify(live));
    assert.ok(live.rows > 3, 'history rows change as the pulse moves: ' + JSON.stringify(live));
    assert.ok(live.lowMid > 0, 'the pulse at about 300 Hz shows in the low mids: ' + JSON.stringify(live));
    assert.deepEqual(errors, []);
    console.log('audio-textures-smoke: ok');
  } finally {
    await browser.close();
  }
}

test().catch((e) => {
  console.error(e);
  process.exit(1);
});
