// Sounds from code, pictures and shaders: every instrument makes sound, the panel plays,
// the visuals can listen, and a cue starts a tune. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(new URL('guide.html', url).href);
    const heard = await p.evaluate(async () => {
      const { DRUMS, WAVES } = await import('./tone-synth.js');
      const { createTonePlayer } = await import('./sounds.js');
      const { EXAMPLES } = await import('./tone-code.js');
      const { createShaderSound, SHADER_SOUND } = await import('./shader-sound.js');
      const player = createTonePlayer({ out: null, sample: () => null });
      const loud = (planes) => {
        let [sum, top] = [0, 0];
        for (const plane of planes) for (const v of plane) (sum += v * v), (top = Math.max(top, Math.abs(v)));
        return { rms: Math.sqrt(sum / planes[0].length / 2), top: Number.isFinite(sum) ? top : NaN };
      };
      const out = {};
      for (const s of [...Object.keys(DRUMS), ...WAVES]) out[s] = loud(await player.render(`note("c4").sound("${s}")`, 1, 1));
      for (const [name, code] of EXAMPLES) out[name] = loud(await player.render(code, 2, 0.5));
      out.effects = loud(await player.render('note("c3*4").sound("square").fm(2).lpf(900).lpenv(3).hpf(80).shape(.4).crush(5).pan(saw).delay(.4).room(.5).vib(5).penv(12).noise(.2).detune(.1)', 1, 0.5));
      // The pitch, counted by the turns through zero.
      const turns = (plane, rate, from, seconds) => {
        let n = 0;
        for (let i = Math.round(from * rate) + 1; i < (from + seconds) * rate; i++) if (plane[i - 1] < 0 && plane[i] >= 0) n++;
        return n / seconds;
      };
      out.a4 = turns((await player.render('note("a4").sound("sine").clip(1)', 1, 0.5))[0], 44100, 0.2, 1);
      const shader = createShaderSound();
      shader.use('vec2 mainSound(int samp, float time) { return vec2(sin(6.2831853 * iNote * time), 0.5); }');
      const [l, r] = shader.render(32768, 32768, { note: 440 });
      out.shader = [turns(l, 32768, 0, 1), r[100]];
      let wrong = '';
      try {
        shader.use('vec2 mainSound(int samp, float time) {\n  return vec2(nothere);\n}');
      } catch (e) {
        wrong = e.message;
      }
      shader.use(SHADER_SOUND);
      shader.dispose();
      return { out, wrong };
    });
    for (const [name, v] of Object.entries(heard.out)) if (v.rms !== undefined) assert.ok(v.rms > 0.002 && v.top <= 2.5, name + ' ' + JSON.stringify(v));
    assert.ok(Math.abs(heard.out.a4 - 440) < 3, 'a4 is ' + heard.out.a4);
    assert.ok(Math.abs(heard.out.shader[0] - 440) < 3 && Math.abs(heard.out.shader[1] - 0.5) < 0.001, String(heard.out.shader));
    assert.match(heard.wrong, /^Line 2: .*nothere/);

    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#sounds-panel');
    await panel.locator('#sounds-music-part > summary').click();
    const code = panel.locator('#sounds-code');
    await code.fill('$: s("hh*8")\n$: note("c3 g3").sound("sawtooth")');
    await code.press('Control+Enter');
    await p.waitForFunction(() => document.querySelector('#sounds-says').textContent.includes('2 voices'));
    await code.fill('$: s("hh*8"\n');
    await code.press('Control+Enter');
    await p.waitForFunction(() => /^Line \d/.test(document.querySelector('#sounds-says').textContent));
    assert.equal(await panel.locator('#sounds-music').textContent(), 'Stop', 'a mistake leaves the music on');
    // The visuals hear it.
    await panel.locator('#sounds-hear').click();
    const level = () =>
      p.evaluate(() => {
        const c = document.getElementById('meter'),
          d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        return new Set(Array.from({ length: d.length / 4 }, (_, i) => d.slice(i * 4, i * 4 + 4).join())).size;
      });
    await p.waitForFunction(() => document.querySelector('#audio-source').value === 'system');
    await p.waitForTimeout(500);
    assert.ok((await level()) > 1, 'the meter moves');
    await code.press('Control+.');
    assert.equal(await panel.locator('#sounds-music').textContent(), 'Play');

    // The picture plays, with its line, and gives a file.
    await panel.locator('#sounds-picture-part > summary').click();
    await panel.locator('#sounds-p-line').check();
    await panel.locator('#sounds-p-sweep').selectOption('round');
    await panel.locator('#sounds-picture').click();
    await p.waitForFunction(() => {
      const d = document.querySelector('#sounds-view').getContext('2d').getImageData(0, 0, 256, 128).data;
      return d.some((v, i) => i % 4 < 3 && v > 60);
    });
    if (process.env.SHOT) await panel.screenshot({ path: process.env.SHOT + '.png' });
    const [file] = await Promise.all([p.waitForEvent('download'), panel.locator('#sounds-picture-save').click()]);
    assert.equal(file.suggestedFilename(), 'Picture.wav');
    await panel.locator('#sounds-picture').click();

    // A cue starts a tune by its name.
    await panel.locator('#sounds-tune-name').fill('Intro');
    await panel.locator('#sounds-tune-name').press('Tab');
    await code.fill('s("bd*4")');
    await p.evaluate(() => (location.hash = 'cues'));
    await p.waitForSelector('#cues-page:not([hidden])');
    await p.locator('#cue-list .cue-opts-toggle').first().click();
    const send = p.locator('#cue-list input[placeholder^="/osc"]').first();
    await send.fill('sounds music Intro');
    await send.press('Tab');
    await p.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify({ type: 'cue', index: 0 }) }));
    await p.waitForFunction(() => document.querySelector('#sounds-music').textContent === 'Stop');
    assert.deepEqual(errors, []);
    console.log('PASS: music as code, pictures and shaders sound, the visuals hear it, a cue starts a tune');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
