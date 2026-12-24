// Sixteen custom waves and shapes and q1 to q64 in both MilkDrop players, and the
// second player (projectM): images, stage values, runaway loops, two at once, and
// taking over from the first. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', url).href);
    const seen = await page.evaluate(async () => {
      const { openMilk, createMilkPlayer } = await import('./milk.js');
      const { milkLab } = await import('./milk-lab.js');
      const { putCode, putParam } = await import('./milk-lab-format.js');
      const controls = { motion: 0.4, intensity: 0.65, scale: 0.5, hue: 0 };
      const audio = { waveform: new Uint8Array(1024).fill(128) };
      const base = 'MILKDROP_PRESET_VERSION=201\nPSVERSION=2\nPSVERSION_COMP=2\n[preset00]\nfDecay=0\nfWaveAlpha=0\nfGammaAdj=1\nfVideoEchoAlpha=0\nob_a=0\nib_a=0\nmv_a=0\n';
      const paint = (source) => putCode(source, 'comp_', 'shader_body { ret = tex2D(sampler_main, uv).xyz; }');
      const out = {};
      const canvasOf = () => Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
      const at = (canvas, x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)];
      async function draw(name, source, look, { engine = '', live = null, textures = null, frames = 4 } = {}) {
        const canvas = canvasOf();
        let player;
        try {
          player = createMilkPlayer(canvas, await openMilk(source, engine), null, textures);
          for (let i = 0; i < frames; i++) player.render(i / 30, controls, audio, 1, live);
          out[name] = { got: look.map(([x, y]) => at(canvas, x, y)), engine: player.engine || 'standard' };
        } catch (error) {
          out[name] = { error: error.message };
        } finally {
          player?.dispose();
        }
      }
      // A square in slot 10 on the left, and a thick wave in slot 16 across the right half.
      let slots = paint(base);
      const set = (prefix, values) => {
        for (const [key, value] of Object.entries(values)) slots = putParam(slots, prefix + key, value);
      };
      set('shapecode_9_', { enabled: 1, sides: 4, x: 0.25, y: 0.5, rad: 0.3, ang: 0, r: 1, g: 0, b: 0, a: 1, r2: 1, g2: 0, b2: 0, a2: 1, border_a: 0, num_inst: 1 });
      set('wavecode_15_', { enabled: 1, samples: 512, bUseDots: 0, bDrawThick: 1, scaling: 1, smoothing: 0, r: 0, g: 1, b: 0, a: 1 });
      slots = putCode(slots, 'shape_9_per_frame', 'r = q50; g = 0; b = 0;');
      slots = putCode(slots, 'wave_15_per_point', 'x = 0.75 + 0.2 * sin(sample * 700); y = sample; b = q64;');
      slots = putCode(slots, 'per_frame_init_', 'q64 = 1;');
      slots = putCode(slots, 'per_frame_', 'q50 = 1;');
      const byShader = putCode(putCode(base, 'per_frame_init_', 'q40 = 0.5;'), 'comp_', 'shader_body { ret = float3(q40, q63, 0); }');
      // A macro with an argument takes the converter's long way round.
      const longWay = putCode(putCode(base, 'per_frame_', 'q33 = 1;'), 'comp_', '#define SAME(a) (a)\nshader_body { ret = float3(0, SAME(q33), 0); }');
      const image = document.createElement('canvas');
      image.width = 8;
      image.height = 4;
      const ink = image.getContext('2d');
      ink.fillStyle = '#ff0000';
      ink.fillRect(0, 0, 8, 2);
      ink.fillStyle = '#0000ff';
      ink.fillRect(0, 2, 8, 2);
      const textures = new Map([['sheet', { image, asset: { width: 8, height: 4 } }]]);
      const textured = putCode(base, 'comp_', 'sampler sampler_Sheet;\nshader_body { ret = tex2D(sampler_Sheet, uv).xyz; }');
      for (const engine of ['', 'projectm']) {
        const tag = engine || 'standard';
        await draw(tag + ' slots', slots, [[16, 18], [48, 18]], { engine });
        await draw(tag + ' q', byShader, [[32, 18]], { engine });
        await draw(tag + ' live', byShader, [[32, 18]], { engine, live: { q40: 1 } });
        await draw(tag + ' long', longWay, [[32, 18]], { engine });
        await draw(tag + ' image', textured, [[32, 9], [32, 27]], { engine, textures });
        await draw(tag + ' no image', textured, [], { engine });
        await draw(tag + ' runaway', putCode(byShader, 'per_frame_', 'loop(100000, loop(100000, n = n + 1));'), [], { engine });
      }
      await draw('taken over', putCode(putCode(base, 'per_frame_', 'n = 0; loop(6000, n = n + 1); q1 = n / 6000;'), 'comp_', 'shader_body { ret = float3(0, 0, q1); }'), [[32, 18]]);

      // Two decks at once, one in each player, with a setting that survives the file check.
      const conf = { ...milkLab.defaults(), mode: 'crossfade', mix: 1 };
      conf.decks[0] = { name: 'A', source: byShader };
      conf.decks[1] = { name: 'B', source: byShader.replace('q40, q63, 0', '0, 0, q40'), engine: 'projectm' };
      const kept = milkLab.validate(conf);
      out.engines = kept.decks.map((d) => d.engine || '');
      const canvas = canvasOf();
      const mix = milkLab.createPlayer(canvas, kept, await milkLab.prepare(kept));
      const ends = [];
      for (const m of [0, 1]) {
        for (let i = 0; i < 3; i++) mix.render((i + m * 3) / 30, controls, audio, { mix: m });
        ends.push(at(canvas, 32, 18));
      }
      mix.dispose();
      out.mix = ends;
      return out;
    });
    const near = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= 12, what + ': ' + got + ' instead of ' + want));
    for (const tag of ['standard', 'projectm']) {
      near(seen[tag + ' slots'].got[0], [255, 0, 0], tag + ' draws shape 10');
      const wave = seen[tag + ' slots'].got[1];
      assert.ok(wave[1] > 100 && wave[2] > 100 && wave[0] < 30, tag + ' draws wave 16 with q64: ' + wave);
      near(seen[tag + ' q'].got[0], [128, 0, 0], tag + ' gives q40 to the shader');
      near(seen[tag + ' live'].got[0], [255, 0, 0], tag + ' takes q40 from the stage');
      near(seen[tag + ' long'].got[0], [0, 255, 0], tag + ' gives q33 to a converted shader');
      for (const part of [' slots', ' q', ' live', ' long', ' image']) assert.equal(seen[tag + part].engine, tag, tag + part);
      near(seen[tag + ' image'].got[0], [255, 0, 0], tag + ' top of the image');
      near(seen[tag + ' image'].got[1], [0, 0, 255], tag + ' bottom of the image');
      assert.match(seen[tag + ' no image'].error, /Relink named shader texture/);
      assert.match(seen[tag + ' runaway'].error, /loop|iterations/i);
    }
    near(seen['taken over'].got[0], [0, 0, 255], 'projectM opens what the standard player refuses');
    assert.equal(seen['taken over'].engine, 'projectm');
    assert.deepEqual(seen.engines, ['', 'projectm']);
    near(seen.mix[0], [128, 0, 0], 'deck A');
    near(seen.mix[1], [0, 0, 128], 'deck B');
    assert.deepEqual(errors, []);
    console.log('MilkDrop players: ok');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
