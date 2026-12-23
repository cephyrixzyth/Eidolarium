// Start the local studio first. Maps from a photo and from a camera that sees
// the output window, then attaches a surface to a printed marker and moves it.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    const status = () => p.textContent('[data-cm="status"]');
    const surfaces = async () => {
      return (await savedShow(p)).projection.outputs[0].surfaces || [];
    };
    const near = (a, b, e, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, what + ': ' + a + ' expected ' + b));
    await p.evaluate(() => {
      for (let n = document.querySelector('.mp-camera-map'); n; n = n.parentElement) if (n.tagName === 'DETAILS') n.open = true;
    });
    await p.click('[data-cm="camera"]');
    assert.match(await status(), /window on the projector first/);

    // A photo with a red window: the dots sit at a quarter in from each edge.
    const photo = await p.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 400;
      const x = c.getContext('2d');
      x.fillStyle = '#345';
      x.fillRect(0, 0, 800, 400);
      x.fillStyle = '#d22';
      x.fillRect(400, 200, 100, 50);
      return c.toDataURL('image/png').split(',')[1];
    });
    await p.setInputFiles('[data-cm="file"]', { name: 'wall.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
    await p.waitForSelector('[data-cm="view"]', { state: 'visible' });
    const view = p.locator('[data-cm="view"]');
    const point = async (x, y) => {
      // In the middle of the window, clear of the notices at the bottom.
      await view.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const b = await view.boundingBox();
      return [b.x + x * b.width, b.y + y * b.height];
    };
    for (const [from, to] of [[[0.1, 0.1], [0.25, 0.25]], [[0.9, 0.1], [0.75, 0.25]], [[0.9, 0.9], [0.75, 0.75]], [[0.1, 0.9], [0.25, 0.75]]]) {
      await p.mouse.move(...(await point(...from)));
      await p.mouse.down();
      await p.mouse.move(...(await point(...to)), { steps: 3 });
      await p.mouse.up();
    }
    await p.click('[data-cm="lined"]');
    assert.match(await status(), /Lined up/);

    // A language model that sees the photo suggests a surface (a stand-in answers).
    await p.click('[data-cm="ask"]');
    assert.match(await status(), /Settings › AI assistants/);
    await p.evaluate(async () => {
      const { setModelService } = await import('./ai-shader.js');
      const values = { 'ai.model': 'eyes', 'ai.url': 'http://127.0.0.1:9/v1', 'ai.key': '' };
      setModelService({
        settings: { get: (k) => values[k] },
        available: () => true,
        post: async (path, body) => {
          window.asked = { path, ...JSON.parse(body) };
          return { ok: true, json: async () => ({ ok: true, text: '{"surfaces":[{"name":"Red window","points":[[500,500],[625,500],[625,625],[500,625]]}]}' }) };
        },
      });
    });
    await p.click('[data-cm="ask"]');
    await p.waitForFunction(() => /1 suggested: Red window/.test(document.querySelector('[data-cm="status"]').textContent));
    assert.match(await p.evaluate(() => window.asked.messages[1].content[1].image_url.url), /^data:image\/jpeg;base64,/);
    await p.click('[data-cm="make"]');
    const asked = await surfaces();
    assert.equal(asked[0].name, 'Red window');
    near(asked[0].corners.flat(), [0.5, 0.5, 0.7, 0.5, 0.7, 0.7, 0.5, 0.7], 0.02, 'the suggested window');
    await p.click('#mapping-undo');
    await p.evaluate(() => document.querySelector('.mp-camera-map').scrollIntoView());
    await p.mouse.click(...(await point(0.55, 0.55)));
    await p.click('[data-cm="make"]');
    assert.match(await status(), /Made 1 surface/);
    let list = await surfaces();
    assert.equal(list.length, 1);
    near(list[0].corners[0], [0.5, 0.5], 0.02, 'top left of the found shape');
    near(list[0].corners[2], [0.7, 0.7], 0.02, 'bottom right of the found shape');

    // The "camera" sees the output window, then a printed marker.
    const [popup] = await Promise.all([ctx.waitForEvent('page'), p.click('[data-act="open"]')]);
    await popup.waitForLoadState();
    await popup.evaluate(() => (window.opener.outputCanvas = document.getElementById('mapped-frame')));
    await p.evaluate(async () => {
      const { markerSvg } = await import('./shape-finder.js');
      const img = new Image();
      img.src = 'data:image/svg+xml,' + encodeURIComponent(markerSvg(7));
      await img.decode();
      const c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = 960;
      c.height = 540;
      window.marker = null;
      setInterval(() => {
        x.fillStyle = '#888';
        x.fillRect(0, 0, 960, 540);
        if (window.marker) x.drawImage(img, ...window.marker, 160, 160);
        else x.drawImage(window.outputCanvas, 0, 0, 960, 540);
      }, 30);
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => c.captureStream(30), enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } });
    });
    await p.click('[data-cm="camera"]');
    await p.waitForFunction(() => /Lined up|not all seen|camera is off/.test(document.querySelector('[data-cm="status"]').textContent) && !document.querySelector('[data-cm="camera"]').disabled, null, { timeout: 20000 });
    assert.match(await status(), /Lined up/);
    await surfaces();
    const dots = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).projection.outputs[0].cameraDots);
    [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]].forEach((d, i) => near(dots[i], d, 0.01, 'dot ' + (i + 1)));

    // Attach the surface to the marker, move the marker, and the surface follows.
    await p.evaluate(() => {
      window.marker = [100, 100];
      document.querySelector('[data-sf="follow"]').closest('details').open = true;
    });
    await p.selectOption('[data-sf="follow"]', 'marker');
    await p.fill('[data-sf="marker"]', '7');
    await p.press('[data-sf="marker"]', 'Tab');
    await p.selectOption('[data-sf="source"]', 'colour').catch(() => {});
    await p.waitForTimeout(300);
    await p.click('[data-sf="attach"]');
    await p.waitForFunction(() => document.querySelector('[data-sf="follow-state"]').textContent === 'Attached', null, { timeout: 15000 });
    const lit = () =>
      popup.evaluate(() => {
        const c = document.getElementById('mapped-frame'), s = document.createElement('canvas');
        s.width = 96;
        s.height = 54;
        const x = s.getContext('2d');
        x.drawImage(c, 0, 0, 96, 54);
        const d = x.getImageData(0, 0, 96, 54).data;
        let n = 0, sx = 0, sy = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++, (sx += (i / 4) % 96), (sy += Math.floor(i / 4 / 96));
        return n ? [sx / n / 96, sy / n / 54] : null;
      });
    await p.waitForTimeout(500);
    const before = await lit();
    assert.ok(before, 'the surface is lit');
    await p.evaluate(() => (window.marker = [100, 208]));
    await p.waitForTimeout(1500);
    const after = await lit();
    near([after[0] - before[0], after[1] - before[1]], [0, 0.2], 0.04, 'moved with the marker');
    // Out of sight: it stays where it was last seen.
    await p.evaluate(() => (window.marker = [-900, 0]));
    await p.waitForTimeout(1500);
    near(await lit(), after, 0.03, 'held when the marker is lost');
    assert.deepEqual(errors, []);
    console.log('camera map smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
