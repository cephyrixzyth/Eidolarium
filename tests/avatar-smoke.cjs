// The avatar: characters live by themselves and speak with the sound, own pictures are
// swapped by the mouth, the face model starts with a camera, and the camera is let go.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  // Chrome's own test picture stands in for the camera: nobody is in it.
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    const page = await (await browser.newContext({ permissions: ['camera'] })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { avatarLab } = await import('./avatar-lab.js');
      const { CHARACTERS } = await import('./avatar-draw.js');
      const { cameraStatus, enableCamera } = await import('./media-camera.js');
      const { watchPerson } = await import('./puppet-sight.js');
      const { DEFAULTS } = await import('./project.js');
      const { newLayer } = await import('./artwork.js');
      const W = 240, H = 180;
      const make = async (more) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
        const g = c.getContext('2d', { willReadFrequently: true }),
          s = avatarLab.validate(more),
          player = avatarLab.createPlayer(c, s, await avatarLab.prepare(s), {});
        return { c, g, player, pixels: () => g.getImageData(0, 0, W, H).data };
      };
      const covered = (d) => { let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 40; return n / (W * H); };
      const apart = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) n += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 3] - b[i + 3]) > 60; return n / (W * H); };
      const out = { engine: (await newLayer('avatar')).engine, covered: {}, speaks: {} };
      const quiet = { level: 0, bass: 0, mid: 0, treble: 0, hit: 0 }, loud = { ...quiet, level: 0.8, mid: 0.9 };
      for (const character of Object.keys(CHARACTERS)) {
        if (character === 'pictures') continue;
        for (const style of character === 'monster' ? ['solid', 'outline', 'glow'] : ['solid']) {
          const at = async (audio) => { const m = await make({ character, style, source: 'sound', bounce: 0 }); m.player.render(3, DEFAULTS, audio); const d = m.pixels(); m.player.dispose(); return d; };
          const still = await at(quiet);
          out.covered[character + ' ' + style] = covered(still);
          out.speaks[character + ' ' + style] = apart(still, await at(loud));
        }
      }
      const card = (fill) => { const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }), g = c.getContext('2d'); g.fillStyle = fill; g.fillRect(0, 0, 60, 60); return { name: fill, data: c.toDataURL('image/png'), width: 60, height: 60 }; };
      const own = await make({ character: 'pictures', source: 'sound', turning: 0, pictures: { shut: card('#ff0000'), open: card('#00ff00') } });
      const middle = () => [...own.g.getImageData(W / 2, H * 0.45, 1, 1).data].slice(0, 2);
      own.player.render(0.1, DEFAULTS, quiet);
      out.shut = middle();
      own.player.render(1, DEFAULTS, loud);
      for (let i = 1; i < 6; i++) own.player.render(1 + i / 20, DEFAULTS, loud);
      out.open = middle();
      own.player.dispose();
      // With the camera on, the models load and find nobody, and the character goes on by itself.
      const watch = watchPerson({ faces: 1, hands: true, body: true });
      const live = await make({ source: 'camera' });
      await enableCamera('');
      for (let i = 0; i < 600 && watch.status !== 'ready'; i++) {
        live.player.render(i / 10, DEFAULTS, quiet);
        watch.look();
        await new Promise((r) => setTimeout(r, 100));
      }
      out.status = watch.status;
      live.player.render(100, DEFAULTS, quiet);
      out.alone = covered(live.pixels());
      out.faces = watch.look().faces;
      watch.dispose();
      live.player.dispose();
      await new Promise((r) => setTimeout(r, 200));
      out.camera = cameraStatus().stream;
      return out;
    });
    assert.equal(seen.engine, 'avatar');
    for (const [name, n] of Object.entries(seen.covered)) assert.ok(n > 0.01, name + ' covers ' + n);
    for (const [name, n] of Object.entries(seen.speaks)) assert.ok(n > 0.0008, name + ' does not speak: ' + n);
    assert.deepEqual(seen.shut, [255, 0]);
    assert.deepEqual(seen.open, [0, 255]);
    assert.equal(seen.status, 'ready');
    assert.deepEqual(seen.faces, [null]);
    assert.ok(seen.alone > 0.02);
    assert.equal(seen.camera, null, 'the camera is let go');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(seen));
  } finally {
    await browser.close();
  }
})();
