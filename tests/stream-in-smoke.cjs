// A network camera entered in the settings: tested there, chosen on a Media layer, and its
// picture reaches the page without ffmpeg.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const http = require('node:http');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  let jpeg = null,
    silent = false;
  // A camera that sends JPEG pictures one after the other, as many do.
  const camera = http.createServer((req, res) => {
    if (req.url !== '/video') return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=b' });
    const timer = setInterval(() => silent || res.write(Buffer.concat([Buffer.from(`--b\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`), jpeg, Buffer.from('\r\n')])), 60);
    res.on('close', () => clearInterval(timer));
  });
  await new Promise((r) => camera.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${camera.address().port}/`;
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    p.setDefaultTimeout(20000);
    const issues = [];
    p.on('pageerror', (e) => issues.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const data = await p.evaluate(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }),
        g = c.getContext('2d');
      g.fillStyle = '#00c000';
      g.fillRect(0, 0, 320, 180);
      return c.toDataURL('image/jpeg', 0.95);
    });
    jpeg = Buffer.from(data.split(',')[1], 'base64');
    await p.evaluate(() => (location.hash = '#settings'));
    await p.click('#stream-add');
    const name = p.locator('#settings-network-video input').nth(0),
      address = p.locator('#settings-network-video input').nth(1);
    await name.fill('Front door');
    await name.press('Tab');
    const say = p.locator('#settings-network-video output'),
      test = p.locator('#settings-network-video').getByRole('button', { name: 'Test' });
    await address.fill('file:///etc/hosts');
    await address.press('Tab');
    await test.click();
    await say.filter({ hasText: 'begins with rtsp://' }).waitFor();
    await address.fill(base + 'video');
    await address.press('Tab');
    await test.click();
    const frame = p.waitForResponse((r) => r.url().includes('/api/stream-in/frame') && r.status() === 200);
    await say.filter({ hasText: 'A picture arrives' }).waitFor();
    assert.equal((await frame).headers()['x-frame-format'], 'JPEG', 'as the camera sent it');
    const colour = await p.evaluate(async () => {
      const v = document.querySelector('.stream-view');
      const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }),
        g = c.getContext('2d');
      // The first picture of the video element can still be the blank canvas.
      for (let i = 0; ; i++) {
        g.drawImage(v, 0, 0, 8, 8);
        const seen = [...g.getImageData(4, 4, 1, 1).data];
        if ((v.videoWidth === 320 && seen[1] > 100) || i > 100) return seen;
        await new Promise((r) => setTimeout(r, 50));
      }
    });
    assert.ok(colour[0] < 30 && Math.abs(colour[1] - 192) < 25 && colour[2] < 30, String(colour));
    if (process.env.SHOT) await p.locator('#settings-network-video').screenshot({ path: process.env.SHOT + '/streams.png' });
    // A camera that falls silent is said so, and comes back by itself.
    silent = true;
    await say.filter({ hasText: 'The pictures stopped' }).waitFor();
    silent = false;
    await say.filter({ hasText: 'A picture arrives' }).waitFor();
    assert.ok(p.workers().some((w) => w.url().includes('camera-worker')), 'away from the page');
    await p.locator('#settings-network-video').getByRole('button', { name: 'Stop' }).click();
    await p.waitForTimeout(1000);
    assert.ok(!p.workers().some((w) => w.url().includes('camera-worker')), 'its helper is gone');

    // The same camera by its name, as a layer asks for it. The address is not in the link.
    const asked = [];
    p.on('request', (r) => r.url().includes('/api/stream-in/') && asked.push(r.url()));
    const live = await p.evaluate(async () => {
      const m = await import('./media-camera.js');
      const free = m.keepCamera(() => {});
      await m.enableCamera('stream:Front door');
      const v = Object.assign(document.createElement('video'), { muted: true, srcObject: m.cameraStatus().stream });
      await v.play();
      for (let i = 0; v.videoWidth !== 320 && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
      const width = v.videoWidth;
      let wrong = '';
      m.stopCamera();
      await m.enableCamera('stream:Nobody').catch((e) => (wrong = e.message));
      free();
      return { width, wrong };
    });
    assert.equal(live.width, 320);
    assert.match(live.wrong, /no network camera called Nobody/);
    assert.ok(asked.length && asked.every((x) => !x.includes(String(camera.address().port))), asked[0]);
    assert.deepEqual(issues, []);
    console.log('PASS network cameras');
  } finally {
    await browser.close();
    camera.closeAllConnections();
    camera.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
