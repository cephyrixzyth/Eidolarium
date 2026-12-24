// The shader editor: edits that keep feedback running, live typing, clickable
// errors, helpers, shaders from other sites, edits sent to the program at once,
// and the code drawn over the output.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

// Adds a step of red every frame, so its level says how many frames it has kept.
const counting = (blue) => `/*{"ISFVSN":"2",
"INPUTS":[{"NAME":"green","TYPE":"float","DEFAULT":0.2}],
"PASSES":[{"TARGET":"trail","PERSISTENT":true,"FLOAT":true},{}]}*/
void main() {
  if (PASSINDEX == 0) gl_FragColor = IMG_THIS_NORM_PIXEL(trail) + vec4(0.02, 0.0, 0.0, 0.0);
  else gl_FragColor = vec4(IMG_THIS_NORM_PIXEL(trail).r, green, ${blue}, 1.0);
}`;
const SANDBOX = `#ifdef GL_ES
precision mediump float;
#endif
uniform float time;
uniform vec2 mouse;
uniform vec2 resolution;
uniform sampler2D backbuffer;
varying vec2 surfacePosition;
void main( void ) {
  vec2 p = gl_FragCoord.xy / resolution.xy;
  gl_FragColor = texture2D(backbuffer, p) * 0.5 + vec4(p, abs(sin(time)) * mouse.x, 1.0) + length(surfacePosition) * 0.0;
}`;
const BONZOMATIC = `#version 410 core
uniform float fGlobalTime; // in seconds
uniform vec2 v2Resolution; // viewport resolution (in pixels)
uniform float fFrameTime; // duration of the last frame, in seconds
uniform sampler1D texFFT; // towards 0.0 is bass / lower freq
uniform sampler1D texFFTSmoothed;
uniform sampler2D texPreviousFrame;
uniform sampler2D texNoise;
in vec2 out_texcoord;
layout(location = 0) out vec4 out_color; // out_color must be written in order to see anything
vec4 plas( vec2 v, float time ) {
  float c = 0.5 + sin( v.x * 10.0 ) + cos( sin( time + v.y ) * 20.0 );
  return vec4( sin(c * 0.2 + cos(time)), c * 0.15, cos( c * 0.1 + time / .4 ) * .25, 1.0 );
}
void main(void) {
  vec2 uv = vec2(gl_FragCoord.x / v2Resolution.x, gl_FragCoord.y / v2Resolution.y);
  float f = texture( texFFT, uv.x ).r * 100 + texelFetch( texFFTSmoothed, int(uv.x * 100.0), 0 ).x;
  out_color = plas(out_texcoord, fGlobalTime) + f + texture(texPreviousFrame, uv) * 0.5 + texture(texNoise, uv);
}`.replace('* 100 +', '* 100.0 +');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);

    // Every helper and both imports compile.
    const failed = await p.evaluate(async ([sandbox, bonzomatic]) => {
      const { testCompile } = await import('/shader-lab.js');
      const { SNIPPETS, snippetText } = await import('/shader-snippets.js');
      const { toIsf } = await import('/shader-import.js');
      const out = [];
      const attempt = (name, source) => {
        try {
          testCompile(source);
        } catch (e) {
          out.push(name + ': ' + e.message);
        }
      };
      for (const s of SNIPPETS) attempt(s.id, '/*{"ISFVSN":"2"}*/\n' + snippetText(s.id) + '\nvoid main() { gl_FragColor = vec4(1.0); }');
      const { CHAIN_STARTERS, chainHelp } = await import('/chain-code.js');
      for (const [id, { source }] of Object.entries(CHAIN_STARTERS)) attempt(id, source);
      for (const { kind, text } of chainHelp()) {
        const name = text.split('(')[0];
        attempt(name, kind === 'source' ? name + '()' : 'osc().' + name + (kind === 'mix' || kind === 'bend' ? '(noise(4))' : '()'));
      }
      attempt('sandbox', toIsf(sandbox));
      attempt('bonzomatic', toIsf(bonzomatic));
      return out;
    }, [SANDBOX, BONZOMATIC]);
    assert.deepEqual(failed, []);

    await p.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => p.locator('[data-w="' + k + '"]'),
      s = (k) => p.locator('[data-s="' + k + '"]');
    const settled = () => p.waitForFunction(() => /Preview ready|Edit is live|is live/.test(document.querySelector('[data-w="state"]').textContent));
    const middle = (sel) => p.evaluate((q) => {
      const c = document.querySelector(q),
        one = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      one.drawImage(c, c.width / 2, c.height / 2, 1, 1, 0, 0, 1, 1);
      return [...one.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, sel);
    await settled();
    await w('engine').selectOption('shader');
    await w('add').click();
    await s('source').waitFor();
    await s('source').fill(counting('0.0'));
    await s('apply').click();
    await settled();
    // The preview starts over every 12 seconds, and a trail with it. Begin again now,
    // so that it does not happen while the trail is being looked at.
    await w('scrub').evaluate((n) => {
      n.value = 0;
      n.dispatchEvent(new Event('input'));
    });
    await w('play').click();
    await p.waitForFunction(() => {
      const c = document.querySelector('[data-w="canvas"]');
      const one = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      one.drawImage(c, 2, 2, 1, 1, 0, 0, 1, 1);
      return one.getImageData(0, 0, 1, 1).data[0] > 200;
    });

    // Typing with "Apply while typing" swaps the shader and keeps the trail.
    await s('live').check();
    await s('source').fill(counting('0.8'));
    const kept = await p.evaluate(() => new Promise((done) => {
      const one = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      const look = () => {
        one.drawImage(document.querySelector('[data-w="canvas"]'), 2, 2, 1, 1, 0, 0, 1, 1);
        const rgb = [...one.getImageData(0, 0, 1, 1).data];
        if (rgb[2] > 180) done(rgb);
        else requestAnimationFrame(look);
      };
      look();
    }));
    assert.ok(kept[0] > 200 && kept[2] > 180, String(kept));

    // A mistake names its line, and leaves the last good shader running.
    await s('source').fill(counting('oops'));
    const wrong = p.locator('.sh-problems button').first();
    await wrong.waitFor();
    assert.match(await wrong.textContent(), /^Line 6: 'oops'/);
    await wrong.click();
    assert.equal(await s('source').evaluate((a) => a.value.slice(a.selectionStart, a.selectionEnd)), '  else gl_FragColor = vec4(IMG_THIS_NORM_PIXEL(trail).r, green, oops, 1.0);');
    assert.ok((await middle('[data-w="canvas"]'))[2] > 150);

    // Value and colour at the caret.
    await s('source').fill(counting('0.50'));
    await s('source').evaluate((a) => (a.focus(), a.setSelectionRange(a.value.indexOf('0.50') + 1, a.value.indexOf('0.50') + 1)));
    await p.keyboard.press('Alt+ArrowUp');
    assert.match(await s('source').inputValue(), /green, 0\.51,/);
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('.ws-inspector').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/shader-editor.png' });

    // Chained code plays from its own text, with its knob as a control.
    await s('source').fill('let glow = solid(0, knob("Glow", 0.2), 1)\nosc().mult(solid()).add(glow).out()');
    await s('inputs').getByLabel('Glow').waitFor();
    assert.match(await s('source').inputValue(), /^let glow/);
    const tint = async (test) => {
      const end = Date.now() + 10000;
      let rgb;
      while (!test((rgb = await middle('[data-w="canvas"]')))) {
        assert.ok(Date.now() < end, String(rgb));
        await p.waitForTimeout(100);
      }
    };
    await tint(([r, g, b]) => r < 20 && g > 35 && g < 80 && b > 200);
    await s('inputs').getByLabel('Glow').fill('0.9');
    await s('inputs').getByLabel('Glow').press('Tab');
    await tint(([, g]) => g > 180);
    await s('source').fill('osc()\n  .spin(2)');
    await p.locator('.sh-problems button', { hasText: 'Line 2: There is no step called spin.' }).waitFor();
    await s('source').fill(counting('0.51'));
    await s('apply').click();
    await tint(([r]) => r > 200);

    // Live, then an edit that goes straight to the program.
    await settled();
    await p.waitForFunction(() => !document.querySelector('[data-w="take"]').disabled);
    await w('take').click();
    await w('follow').check();
    await s('source').fill(counting('0.1').replace('0.02', '0.0').replace('trail).r', 'trail).r * 0.0'));
    await p.waitForFunction(() => document.querySelector('[data-w="state"]').textContent === 'Edit is live');
    await p.waitForFunction(() => {
      const c = document.querySelector('#program');
      const one = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
      one.drawImage(c, 2, 2, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = one.getImageData(0, 0, 1, 1).data;
      return r < 20 && g > 35 && b < 60;
    });

    // Code that types itself, over the picture.
    await s('snippet').selectOption('palette');
    await s('types').check();
    await s('insert').click();
    await p.waitForFunction(() => document.querySelector('[data-s="insert"]').textContent === 'Insert' && document.querySelector('[data-s="source"]').value.includes('vec3 palette(float t)'));
    await p.evaluate(() => (location.hash = '#stage'));
    const panel = p.locator('#overlays-host');
    await panel.locator('select').first().selectOption('code');
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    await panel.locator('[aria-pressed]').first().click();
    const bright = () => p.evaluate(() => {
      const c = document.querySelector('#program');
      const d = c.getContext('2d').getImageData(0, 0, c.width / 2, c.height / 2).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) n += d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200;
      return n;
    });
    const deadline = Date.now() + 10000;
    while ((await bright()) < 500 && Date.now() < deadline) await p.waitForTimeout(200);
    assert.ok((await bright()) >= 500, 'the code is drawn over the picture');
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#program').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/live-code.png' });
    assert.deepEqual(errors, []);
    console.log('Shader editor smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
