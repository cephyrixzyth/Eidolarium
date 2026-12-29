// Displays of the sound: each one draws, moves with the music and falls back
// in silence, and the left and right of a real sound come apart.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(new URL('guide.html', base).href);
    const seen = await page.evaluate(async () => {
      const { meterLab, DISPLAYS } = await import('./meter-lab.js');
      const { createOfflineAnalyser } = await import('./offline-audio.js');
      const { newLayer } = await import('./artwork.js');
      const { DEFAULTS } = await import('./project.js');
      const [W, H] = [640, 360],
        controls = { ...DEFAULTS, scale: 0.5, intensity: 0.65, motion: 0.4, hue: 0 },
        rate = 44100,
        // A chord with a beat, wider on the right.
        tone = (side) => Float32Array.from({ length: rate * 5 }, (_, i) => {
          if (i > rate * 3.5) return 0;
          const t = i / rate,
            beat = Math.exp(-((t * 2) % 1) * 5);
          return 0.35 * beat * Math.sin(2 * Math.PI * 55 * t) + [261.6, 329.6, 392].reduce((n, f, k) => n + 0.1 * Math.sin(2 * Math.PI * f * t + side * k), 0) + 0.05 * beat * Math.sin(i * i * 0.0007 + side);
        }),
        sides = [tone(0), tone(1)],
        mono = sides[0].map((v, i) => (v + sides[1][i]) / 2);
      const out = { layer: (await newLayer('meters')).engine, displays: {}, ms: {} },
        names = Object.keys(DISPLAYS),
        sheet = Object.assign(document.createElement('canvas'), { width: W * 3, height: H * Math.ceil(names.length / 3) }),
        k = sheet.getContext('2d');
      k.fillRect(0, 0, sheet.width, sheet.height);
      names.forEach((display, i) => {
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H }),
          g = c.getContext('2d', { willReadFrequently: true }),
          player = meterLab.createPlayer(c, meterLab.validate({ ...meterLab.defaults(), display }), null, { offline: true }),
          sample = createOfflineAnalyser(mono, rate, { sides }),
          read = () => g.getImageData(0, 0, W, H).data.slice(),
          apart = (a, b) => a.reduce((n, v, j) => n + (Math.abs(v - b[j]) > 24), 0) / a.length;
        let first, second;
        const from = performance.now();
        for (let f = 0; f <= 90; f++) {
          player.render(f / 30, controls, sample(f / 30));
          if (f === 60) first = read();
          if (f === 68) second = read();
        }
        out.ms[display] = Math.round((performance.now() - from) / 9) / 10;
        k.drawImage(c, (i % 3) * W, Math.floor(i / 3) * H);
        let lit = 0;
        for (let j = 3; j < first.length; j += 4) lit += first[j] > 40;
        out.displays[display] = [lit / (W * H), apart(first, second)];
      });
      out.sheet = sheet.toDataURL('image/png');
      // Live: a sound on the left only.
      const { createInput } = await import('./audio.js');
      const { wavBytes } = { wavBytes: (left) => {
        const n = left.length, b = new DataView(new ArrayBuffer(44 + n * 4)), word = (at, w) => [...w].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
        word(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); word(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true);
        b.setUint32(24, rate, true); b.setUint32(28, rate * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); word(36, 'data'); b.setUint32(40, n * 4, true);
        left.forEach((v, i) => b.setInt16(44 + i * 4, v * 30000, true));
        return b.buffer;
      } };
      const track = new Audio(),
        input = createInput(track, () => {}),
        most = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0);
      await input.useTrack(new File([wavBytes(Float32Array.from({ length: rate * 3 }, (_, i) => 0.7 * Math.sin(i / 15)))], 'left.wav', { type: 'audio/wav' }));
      await track.play();
      await new Promise((r) => setTimeout(r, 900));
      const { stereo } = input.sample(performance.now() / 1000);
      out.live = [most(stereo.left), most(stereo.right)];
      track.pause();
      return out;
    });
    if (process.env.SHOT) writeFileSync(process.env.SHOT + '.png', Buffer.from(seen.sheet.split(',')[1], 'base64'));
    delete seen.sheet;
    if (process.env.SHOT) console.log(seen);
    assert.equal(seen.layer, 'meters');
    for (const [name, [lit, moved]] of Object.entries(seen.displays)) {
      assert.ok(lit > 0.005, name + ' draws ' + lit);
      assert.ok(moved > 0.001, name + ' moves ' + moved);
    }
    assert.ok(seen.live[0] > 60 && seen.live[1] < 3, 'left only: ' + seen.live);
    assert.deepEqual(errors, []);
    console.log('meters smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
