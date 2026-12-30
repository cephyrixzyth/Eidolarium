// Live streaming and the phone camera. Go live sends the program over RTMP (to a
// real ffmpeg listener when ffmpeg is installed, else to a stand-in that keeps
// what it is given), then over WHIP to a small server here; a phone page sends
// its camera over HTTPS and WebRTC. Starts its own launcher.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const root = path.join(__dirname, '..');
const port = Number(process.env.EIDOLARIUM_STREAM_PORT || 4878);
const url = 'http://127.0.0.1:' + port + '/';
const python = process.env.EIDOLARIUM_PYTHON || 'python3';
const real = !process.env.EIDOLARIUM_FAKE_FFMPEG && spawnSync('ffmpeg', ['-version']).status === 0;

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-stream-'));
  const taken = path.join(data, real ? 'taken.mkv' : 'taken.webm');
  const env = { ...process.env, EIDOLARIUM_DATA: data };
  let listener = null;
  if (real) {
    listener = spawn('ffmpeg', ['-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19350/live/smoke-key', '-c', 'copy', taken], { stdio: ['pipe', 'inherit', 'inherit'] });
  } else {
    const fake = path.join(data, 'ffmpeg');
    fs.writeFileSync(fake, '#!/bin/sh\nexec cat > "' + taken + '"\n', { mode: 0o755 });
    env.EIDOLARIUM_FFMPEG = fake;
  }
  const launcher = spawn(python, ['launch.py', '--no-browser', '--port', String(port)], { cwd: root, env, stdio: 'ignore' });
  const browser = await chromium.launch({
    channel: process.env.EIDOLARIUM_CHANNEL || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  let whip = null;
  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(url + 'api/info').then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const errors = [];
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    p.setDefaultTimeout(30000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const go = async () => {
      await p.evaluate(() => {
        location.hash = '#stage';
        document.getElementById('stream-live').closest('details').open = true;
      });
      await p.click('#stream-live');
    };
    const set = async (values) => {
      await p.evaluate(() => (location.hash = '#settings'));
      for (const [key, value] of Object.entries(values)) {
        const field = p.locator('#setting-' + key.replace('.', '-'));
        if (typeof value === 'boolean') await field.setChecked(value);
        else if (await field.evaluate((n) => n.tagName === 'SELECT')) await field.selectOption(value);
        else {
          await field.fill(String(value));
          await field.press('Tab');
        }
      }
    };

    // Without an address it says what is missing and opens Settings.
    await go();
    await p.waitForFunction(() => location.hash === '#settings');
    // First as in a browser that cannot make H.264 and AAC itself: by way of ffmpeg.
    await p.evaluate(() => (window.VideoEncoder = undefined));
    await set({ 'stream.url': 'rtmp://127.0.0.1:19350/live', 'stream.key': 'smoke-key', 'stream.size': '854' });
    await go();
    const status = p.locator('#stream-status');
    await status.filter({ hasText: 'Live for' }).waitFor();
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('#stream-live').locator('xpath=ancestor::details').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/go-live.png' });
    await p.waitForTimeout(4000);
    await p.click('#stream-live');
    assert.equal(await p.textContent('#stream-live'), 'Go live');
    assert.equal(await status.textContent(), '');
    if (real) {
      await new Promise((resolve) => (listener.exitCode === null ? listener.once('exit', resolve) : resolve()));
      const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width', '-of', 'csv=p=0', taken], { encoding: 'utf8' }).stdout;
      assert.match(probe, /h264,854/);
      assert.match(probe, /aac/);
    } else {
      await p.waitForTimeout(500);
      const head = fs.readFileSync(taken);
      assert.equal(head.subarray(0, 4).toString('hex'), '1a45dfa3', 'a Matroska or WebM recording');
      assert.ok(head.length > 5000);
    }

    // A browser with H.264 and AAC sends through the launcher's own RTMP code. The
    // browser of this test may lack them, so its encoder hands out pictures made by ffmpeg.
    if (real) {
      const source = path.join(data, 'source.flv'),
        own = path.join(data, 'own.mkv');
      spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=854x480:r=30', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-bf', '0', '-g', '30', '-pix_fmt', 'yuv420p', source]);
      const flv = fs.readFileSync(source),
        pictures = [];
      for (let at = 13; at < flv.length; at += 15 + flv.readUIntBE(at + 1, 3))
        if (flv[at] === 9 && flv[at + 12] < 2) pictures.push({ key: flv[at + 11] === 0x17, setup: flv[at + 12] === 0, data: flv.subarray(at + 16, at + 11 + flv.readUIntBE(at + 1, 3)).toString('base64') });
      await p.evaluate((list) => {
        const bytes = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
        const setup = bytes(list.find((x) => x.setup).data),
          frames = list.filter((x) => !x.setup).map((x) => ({ key: x.key, data: bytes(x.data) }));
        window.VideoEncoder = class {
          static isConfigSupported = async (config) => ({ supported: config.codec.startsWith('avc1') });
          state = 'unconfigured';
          encodeQueueSize = 0;
          next = 0;
          constructor(init) {
            this.output = init.output;
          }
          configure() {
            this.state = 'configured';
          }
          encode(picture) {
            const { key, data } = frames[this.next % frames.length];
            this.output({ timestamp: picture.timestamp, type: key ? 'key' : 'delta', byteLength: data.length, copyTo: (b) => b.set(data) }, this.next++ ? {} : { decoderConfig: { description: setup } });
          }
          close() {
            this.state = 'closed';
          }
        };
      }, pictures);
      listener = spawn('ffmpeg', ['-loglevel', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19350/live/smoke-key', '-c', 'copy', own], { stdio: ['pipe', 'inherit', 'inherit'] });
      await p.waitForTimeout(500);
      const asked = p.waitForRequest((r) => r.url().endsWith('/api/stream-start'));
      await go();
      assert.equal((await asked).postDataJSON().flv, true);
      await status.filter({ hasText: 'Live for' }).waitFor();
      await p.waitForTimeout(3000);
      await p.click('#stream-live');
      await new Promise((resolve) => (listener.exitCode === null ? listener.once('exit', resolve) : resolve()));
      const probe = spawnSync('ffprobe', ['-v', 'error', '-count_packets', '-show_entries', 'stream=codec_name,width,nb_read_packets', '-of', 'csv=p=0', own], { encoding: 'utf8' }).stdout;
      const [, video] = probe.match(/h264,854,(\d+)/) || [];
      const [, sound] = probe.match(/aac,(\d+)/) || [];
      assert.ok(video > 5 && sound > 60, probe);
      const wrong = spawnSync('ffmpeg', ['-v', 'error', '-i', own, '-fps_mode', 'passthrough', '-enc_time_base:v', '1:1000', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      assert.equal(wrong, '', 'every picture and sound decodes');
    }

    // WHIP: another page plays the server's part.
    const server = await browser.newPage();
    await server.goto(url + 'control.html');
    const seen = [];
    whip = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', async () => {
        seen.push([req.method, req.url, req.headers.authorization]);
        if (req.method === 'DELETE') return res.end();
        const answer = await server.evaluate(async (sdp) => {
          const peer = (window.peer = new RTCPeerConnection());
          const video = (window.video = document.createElement('video'));
          video.muted = true;
          peer.ontrack = (e) => {
            video.srcObject = e.streams[0];
            video.play();
          };
          await peer.setRemoteDescription({ type: 'offer', sdp });
          await peer.setLocalDescription(await peer.createAnswer());
          while (peer.iceGatheringState !== 'complete') await new Promise((r) => setTimeout(r, 50));
          return peer.localDescription.sdp;
        }, body);
        res.writeHead(201, { 'Content-Type': 'application/sdp', Location: '/room/1' });
        res.end(answer);
      });
    });
    await new Promise((r) => whip.listen(0, '127.0.0.1', r));
    await set({ 'stream.kind': 'whip', 'stream.url': 'http://127.0.0.1:' + whip.address().port + '/room' });
    await go();
    await status.filter({ hasText: 'Live for' }).waitFor();
    await server.waitForFunction(() => window.video?.videoWidth > 0 && window.video.currentTime > 0.5, null, { timeout: 20000 });
    await p.click('#stream-live');
    for (let i = 0; i < 40 && seen.length < 2; i++) await p.waitForTimeout(100);
    assert.deepEqual(seen, [['POST', '/room', 'Bearer smoke-key'], ['DELETE', '/room/1', 'Bearer smoke-key']]);

    // Phone camera: over HTTPS, because phones share a camera with nothing less.
    const remotePort = 20000 + Math.floor(Math.random() * 11000);
    await set({ 'bridge.remotePort': remotePort, 'bridge.pin': '24680', 'bridge.remoteSecure': true, 'bridge.remoteEnabled': true });
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true });
    phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
    let opened = false;
    for (let i = 0; i < 60 && !opened; i++) opened = await phone.goto('https://127.0.0.1:' + remotePort + '/').then(() => true, () => phone.waitForTimeout(500).then(() => false));
    assert.ok(opened, 'the secure remote answers');
    await phone.fill('#pin', '24680');
    await phone.click('#login button');
    await phone.locator('#app').waitFor();
    await p.evaluate(async () => {
      const camera = await import('/media-camera.js');
      camera.setLiveVideoChoice('phone');
      window.live = null;
      camera.keepCamera((stream) => (window.live = stream));
    });
    await phone.click('#camera-start');
    await phone.locator('#camera-status', { hasText: 'Sending' }).waitFor();
    if (process.env.EIDOLARIUM_SHOTS) await phone.locator('section[aria-labelledby="camera-h"]').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/phone-camera.png' });
    // The waiting camera layer gets the phone without another click.
    await p.waitForFunction(() => window.live, null, { timeout: 15000 });
    const width = await p.evaluate(async () => {
      const v = document.createElement('video');
      v.muted = true;
      v.srcObject = window.live;
      await v.play();
      return v.videoWidth;
    });
    assert.ok(width > 0);
    const { choices } = await p.evaluate(async () => ({ choices: (await import('/phone-camera.js')).phoneChoices() }));
    assert.equal(choices.length, 1);
    await phone.click('#camera-start');
    await p.waitForFunction(() => window.live === null, null, { timeout: 15000 });
    assert.deepEqual(errors, []);
    console.log('streaming smoke passed (' + (real ? 'real RTMP' : 'stand-in ffmpeg') + ')');
  } finally {
    await browser.close();
    whip?.close();
    launcher.kill();
    listener?.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
