// Start the local studio first. 3D models on outputs: drawing, lining up by
// matching corners, opening a model file and the ring of dome projectors.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => /3D model/.test(m.text()) && errors.push(m.text()));
    await p.goto(new URL('guide.html', url).href);
    const drawn = await p.evaluate(async () => {
      const { layoutConfig, createMappedOutput, validateProjection } = await import('./projection.js');
      const { newModel, lookAt, seePoint, domeRing } = await import('./model3d.js');
      const out = document.createElement('canvas'), frame = document.createElement('canvas');
      document.body.append(out);
      frame.width = 400;
      frame.height = 200;
      const f = frame.getContext('2d');
      const halves = (a, b) => {
        f.fillStyle = a;
        f.fillRect(0, 0, 200, 200);
        f.fillStyle = b;
        f.fillRect(200, 0, 200, 200);
      };
      halves('#f00', '#00f');
      const r = createMappedOutput(out), conf = layoutConfig();
      const show = (model, beat = 0) => {
        conf.outputs[0].model = model;
        r.render(frame, validateProjection(conf).outputs[0], { width: 400, height: 200, beat });
      };
      const at = (x, y) => [...out.getContext('2d').getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3);
      const camera = lookAt([1.5, 2, 4], [0, 0.5, 0], { zoom: 1.4 });
      const spot = (q, c = camera) => {
        const [x, y] = seePoint(c, q, 2);
        return at(x * 400, y * 200);
      };
      const box = { ...newModel(), camera }, res = {};
      show(box);
      res.front = [spot([-0.3, 0.5, 0.5]), spot([0.3, 0.5, 0.5]), at(4, 4)];
      show({ ...box, map: 'faces' });
      // On the right side the picture starts again, left half at the front edge.
      res.side = [spot([0.5, 0.5, 0.3]), spot([0.5, 0.5, -0.3])];
      show({ ...box, map: 'flat' });
      res.flat = [at(195, 100), at(205, 100)];
      show({ ...box, look: 'wire', colour: '#00ff00', width: 0.1 });
      res.wire = [spot([0, 0.985, 0.5]), spot([0, 0.5, 0.5])];
      show({ ...box, look: 'tops' });
      res.tops = [spot([-0.3, 1, 0]), spot([-0.3, 0.5, 0.5])];
      // Projected from where the viewer stands, the picture lands undistorted.
      show({ ...box, map: 'viewer', eye: [...camera.pos] });
      const middle = seePoint(camera, [0, 0.5, 0], 2)[0] * 400;
      res.viewer = [at(middle - 12, 100), at(middle + 12, 100)];
      // Two dome projectors: where they overlap, their light adds up to white.
      halves('#fff', '#fff');
      const size = [10, 5, 10], ring = domeRing({ count: 2, diameter: 10, height: 5, ring: 10, low: 0, overlap: 40, throwRatio: 0.4, aspect: 2 });
      res.dome = [0, 60, 90, 110, 170].map((a) => {
        const dir = [Math.sin((a * Math.PI) / 180) * 5 * Math.cos(0.7), 5 * Math.sin(0.7), Math.cos((a * Math.PI) / 180) * 5 * Math.cos(0.7)];
        return ring.map((u) => {
          show({ ...newModel('dome'), size, ...u });
          const [x, y, z] = seePoint(u.camera, dir, 2);
          return z > 0 && x > 0 && x < 1 && y > 0 && y < 1 ? (at(x * 400, y * 200)[0] / 255) ** 2.2 : 0;
        });
      });
      // 360 and fisheye pictures: the shader agrees with the worked-out positions.
      const { sphereView, lookThrough, placeOn } = await import('./sphere-view.js');
      const ramp = document.createElement('canvas');
      ramp.width = ramp.height = 256;
      const g = ramp.getContext('2d'), px = g.createImageData(256, 256);
      for (let i = 0; i < 65536; i++) px.data.set([i % 256, i >> 8, 0, 255], i * 4);
      g.putImageData(px, 0, 0);
      const small = document.createElement('canvas').getContext('2d');
      res.sphere = [];
      for (const lens of ['equirect', 'fisheye', 'domemaster']) {
        const s = { lens, lookPan: 30, lookTilt: 25, lookRoll: 10, lookAngle: 70 };
        small.drawImage(sphereView(ramp, s, 200, 100), 0, 0);
        for (const [x, y] of [[40, 30], [150, 70]]) {
          const want = placeOn(lens, lookThrough([(x + 0.5) / 200, (y + 0.5) / 100], s, 2));
          const got = small.getImageData(x, y, 1, 1).data;
          res.sphere.push(want ? Math.hypot(want[0] * 256 - got[0], want[1] * 256 - got[1]) : got[3]);
        }
      }
      r.dispose();
      return res;
    });
    const close = (a, b, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= 12, what + ': ' + a + ' expected ' + b));
    const R = [255, 0, 0], B = [0, 0, 255], K = [0, 0, 0];
    [R, B, K].forEach((c, i) => close(drawn.front[i], c, 'front ' + i));
    [R, B].forEach((c, i) => close(drawn.side[i], c, 'side ' + i));
    [R, B].forEach((c, i) => close(drawn.flat[i], c, 'mask ' + i));
    assert.ok(drawn.wire[0][1] > 120 && drawn.wire[1][1] < 10, 'glowing edges ' + drawn.wire);
    [R, K].forEach((c, i) => close(drawn.tops[i], c, 'tops ' + i));
    [R, B].forEach((c, i) => close(drawn.viewer[i], c, 'viewer ' + i));
    for (const [i, pair] of drawn.dome.entries()) assert.ok(Math.abs(pair[0] + pair[1] - 1) < 0.05, 'dome light at step ' + i + ': ' + pair);
    assert.ok(drawn.dome[2].every((v) => v > 0.3 && v < 0.7), 'shared evenly in the middle of the overlap');

    assert.ok(drawn.sphere.every((v) => v < 3), 'all-round pictures ' + drawn.sphere);

    // Lining up in the editor.
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    await p.selectOption('[data-md="kind"]', 'box');
    assert.equal(await p.inputValue('[data-extra="tool"]'), 'model');
    const stored = async () => {
      return (await savedShow(p)).projection;
    };
    const centre = (sel) => p.locator(sel).evaluate((e) => {
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    });
    const corners = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5], [0.5, 1, -0.5], [0.5, 0, -0.5]];
    const truth = { pos: [1.2, 1.4, 3], turn: [-21, -14, 0], zoom: 1.6, shift: [0.5, 0.5] };
    for (const [i, m] of corners.entries()) {
      const v = await centre('[data-md="view"]');
      const click = await p.evaluate(async ({ m, a }) => {
        const { lookAt, seePoint } = await import('./model3d.js');
        const far = Math.sqrt(3) * 1.9, [q, t] = [(25 * Math.PI) / 180, (20 * Math.PI) / 180];
        return seePoint(lookAt([Math.sin(q) * Math.cos(t) * far, 0.5 + Math.sin(t) * far, Math.cos(q) * Math.cos(t) * far], [0, 0.5, 0], { zoom: 1.6 }), m, a);
      }, { m, a: v[2] / v[3] });
      await p.mouse.click(v[0] + click[0] * v[2], v[1] + click[1] * v[3]);
      const s = await centre('.mp-stage');
      const to = await p.evaluate(async ({ m, truth, a }) => (await import('./model3d.js')).seePoint(truth, m, a), { m, truth, a: s[2] / s[3] });
      const b = await p.locator('.mp-model-overlay button').nth(i).boundingBox();
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await p.mouse.down();
      await p.mouse.move(s[0] + to[0] * s[2], s[1] + to[1] * s[3], { steps: 2 });
      await p.mouse.up();
    }
    assert.match(await p.textContent('[data-md="fit"]'), /Lined up to within/);
    let show = await stored();
    const { camera, pairs } = show.outputs[0].model;
    assert.equal(pairs.length, 6);
    assert.ok(Math.hypot(...camera.pos.map((v, i) => v - truth.pos[i])) < 0.35, 'projector at ' + camera.pos);
    const stage = await centre('.mp-stage');
    await p.screenshot({ path: process.env.EIDOLARIUM_SHOT || '/tmp/model3d.png' });
    assert.ok(stage[2] > 100);

    // A model file replaces it, in the file's units.
    const obj = 'v 0 0 0\nv 300 0 0\nv 300 200 0\nv 0 200 0\nv 0 0 -100\nv 300 0 -100\nv 300 200 -100\nv 0 200 -100\nf 1 2 3 4\nf 2 6 7 3\nf 4 3 7 8\nf 5 1 4 8\n';
    await p.selectOption('[data-md="units"]', '0.01');
    await p.setInputFiles('[data-md="file"]', { name: 'plinth.obj', mimeType: 'text/plain', buffer: Buffer.from(obj) });
    await p.waitForFunction(() => document.querySelector('[data-md="state"]').textContent === 'plinth.obj');
    assert.equal(await p.inputValue('[data-md="w"]'), '3');
    await p.fill('[data-md="w"]', '6');
    await p.press('[data-md="w"]', 'Tab');
    assert.equal(await p.inputValue('[data-md="h"]'), '4');
    await p.setInputFiles('[data-md="file"]', { name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('nonsense') });
    await p.waitForTimeout(300);
    assert.equal(await p.textContent('[data-md="state"]'), 'plinth.obj', 'a broken file changes nothing');

    // The dome ring, and undo.
    await p.click('[data-md="dome"] summary');
    assert.match(await p.textContent('[data-md="ring-note"]'), /Lights about \d+% of the dome/);
    await p.click('[data-md="ring-make"]');
    show = await stored();
    assert.equal(show.outputs.length, 6);
    assert.ok(show.outputs.every((o) => o.model.kind === 'dome' && o.model.slice && o.crop[2] === 1));
    await p.click('#mapping-undo');
    show = await stored();
    assert.equal(show.outputs.length, 1);
    assert.equal(show.outputs[0].model.file.name, 'plinth.obj');

    // A scan of a wall with a step: opened as points, then a sheet on it.
    let xyz = '';
    for (let x = 0; x < 120; x++) for (let z = 0; z < 60; z++) xyz += x / 20 + ' ' + (x < 60 ? 0 : -1) + ' ' + z / 20 + '\n';
    await p.selectOption('[data-md="units"]', '1');
    await p.selectOption('[data-md="up"]', 'z');
    await p.setInputFiles('[data-md="file"]', { name: 'wall.xyz', mimeType: 'text/plain', buffer: Buffer.from(xyz) });
    await p.waitForFunction(() => document.querySelector('[data-md="state"]').textContent === 'wall.xyz');
    await p.fill('[data-md="wrap-detail"]', '40');
    await p.click('[data-md="wrap-make"]');
    show = await stored();
    assert.equal(show.outputs[0].model.file.name, 'wall.xyz (sheet)');
    assert.ok(show.outputs[0].model.file.faces && show.outputs[0].model.map === 'uv');
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('.mp-model').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/wrap.png' });

    // A dome through a mirror ball.
    await p.click('[data-md="mirror"] summary');
    await p.waitForFunction(() => /light about \d+% of the dome/.test(document.querySelector('[data-md="mir-note"]').textContent));
    await p.click('[data-md="mir-make"]');
    show = await stored();
    assert.equal(show.outputs[0].model.file.name, 'Mirror ball for a dome');
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/mirror.png' });
    assert.deepEqual(errors, []);
    console.log('3D model smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
