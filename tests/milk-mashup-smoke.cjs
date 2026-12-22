// MilkDrop mash-ups draw, undo, and turn colours in the picture; recent looks
// bring a scene back with its controls. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const means = await p.evaluate(async () => {
      const { milkLab } = await import('/milk-lab.js');
      const { mashUp, turnColours } = await import('/milk-mashup.js');
      const { putCode } = await import('/milk-lab-format.js');
      const { setMilkMesh } = await import('/milk.js');
      const conf = { ...milkLab.defaults(), mode: 'crossfade', mix: 0 };
      const [a, b] = conf.decks.map((d) => d.source);
      const red = putCode(b, 'comp_', 'shader_body\n{\nret = float3(1,0,0);\n}');
      const mixed = mashUp({ motion: a, warp: a, comp: red, waves: b, shapes: b });
      const mean = async (source) => {
        conf.decks[0] = { name: 'Test', source };
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 90;
        const player = milkLab.createPlayer(canvas, milkLab.validate(conf), await milkLab.prepare(conf));
        for (let i = 0; i < 5; i++) player.render(i / 30, { intensity: 0.5, motion: 0.5, scale: 0.5, hue: 0 }, { bass: 0, mid: 0, treble: 0, level: 0, waveform: new Uint8Array(1024).fill(128) });
        const small = document.createElement('canvas');
        small.width = small.height = 1;
        const x = small.getContext('2d');
        x.drawImage(canvas, 0, 0, 1, 1);
        player.dispose();
        return [...x.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const out = { red: await mean(mixed), turned: await mean(turnColours(mixed, 1 / 3)) };
      setMilkMesh(64);
      out.fine = await mean(mixed);
      setMilkMesh(32);
      return out;
    });
    for (const c of [means.red, means.fine]) assert.ok(c[0] > 150 && c[1] < 30 && c[2] < 30, 'the shader of deck B: ' + c);
    assert.ok(means.turned[1] > 150 && means.turned[0] < 30, 'a third of a turn makes red green: ' + means.turned);

    // The editor's buttons put the mash-up on the deck and turn its colours.
    const edits = await p.evaluate(async () => {
      const { milkLab } = await import('/milk-lab.js');
      const host = document.createElement('div');
      document.body.append(host);
      const seen = [];
      const down = milkLab.mountEditor(host, milkLab.defaults(), (c) => seen.push(c));
      const press = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent === name).click();
      press('Surprise me');
      press('Turn the colours');
      const text = host.querySelector('.milk-status').textContent;
      down();
      host.remove();
      return { names: seen.map((c) => c.decks[0].name), changed: seen[0].decks[0].source !== seen[1].decks[0].source, text };
    });
    assert.equal(edits.names.length, 2);
    assert.match(edits.names[0], / × /);
    assert.ok(edits.changed);
    assert.match(edits.text, /mash-up is on deck A/);

    // Recent looks: leave a scene, then bring it back.
    const first = await p.locator('#scene-name').textContent();
    assert.equal(await p.locator('#recent-looks').isDisabled(), true);
    await p.locator('.scene-card').nth(3).click();
    await p.waitForFunction((n) => document.querySelector('#scene-name').textContent !== n, first);
    await p.locator('#recent-looks').selectOption({ label: first });
    await p.waitForFunction((n) => document.querySelector('#scene-name').textContent === n, first);
    assert.deepEqual(errors, []);
    console.log('MilkDrop mash-up, colour turn, mesh detail and recent looks passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
