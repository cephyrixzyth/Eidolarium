const assert = require('node:assert/strict');
const { readFile, writeFile } = require('node:fs/promises');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const origin = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

function timingTone() {
  const rate = 16000, samples = rate * 5;
  const wav = Buffer.alloc(44 + 2 * samples);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = rate * 2; i < rate * 3; i++) {
    wav.writeInt16LE(Math.round(Math.sin(i * Math.PI * 2 * 440 / rate) * 8000), 44 + i * 2);
  }
  return wav;
}

async function test() {
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  if (process.env.EIDOLARIUM_TEST_SOFTWARE_2D === '1') args.push('--disable-accelerated-2d-canvas');
  const browser = await chromium.launch({ args });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    // EIDOLARIUM_TEST_CPU_THROTTLE=4 slows the page like a busy or software-rendered
    // machine, which is where encoder delay used to push video behind audio.
    const throttle = Number(process.env.EIDOLARIUM_TEST_CPU_THROTTLE || 0);
    if (throttle > 1) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    }
    await page.addInitScript((settings) => localStorage.setItem('eidolarium.settings.v1', JSON.stringify(settings)), {
      'capture.recordSize': process.env.EIDOLARIUM_TEST_RECORD_SIZE || 'program',
      'capture.recordFormat': process.env.EIDOLARIUM_TEST_RECORD_FORMAT || 'auto',
    });
    if (process.env.EIDOLARIUM_TRACE_AV_SYNC === '1') await page.addInitScript(() => {
      const start = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (...args) {
        window.recordStart = performance.now();
        return start.apply(this, args);
      };
      const capture = HTMLCanvasElement.prototype.captureStream;
      HTMLCanvasElement.prototype.captureStream = function (...args) {
        const stream = capture.apply(this, args);
        const capturedCanvas = this;
        const originalDraw = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function (...args) {
          const result = originalDraw.apply(this, args);
          if (this.canvas === capturedCanvas && window.markerSentAt && !window.captureDrawAt) {
            window.captureDrawAt = { wall: performance.now() - window.recordStart,
              red: this.getImageData(this.canvas.width / 2, this.canvas.height / 2, 1, 1).data[0] };
          }
          return result;
        };
        const diagnostic = stream.getVideoTracks()[0].clone();
        const reader = new MediaStreamTrackProcessor({ track: diagnostic }).readable.getReader();
        const pixel = document.createElement('canvas');
        pixel.width = pixel.height = 1;
        const ctx = pixel.getContext('2d', { willReadFrequently: true });
        (async () => {
          let first;
          while (true) {
            const { value: frame, done } = await reader.read();
            if (done) break;
            first ??= frame.timestamp;
            ctx.drawImage(frame, 0, 0, 1, 1);
            const red = ctx.getImageData(0, 0, 1, 1).data[0];
            const elapsed = (frame.timestamp - first) / 1e6;
            frame.close();
            if (red > 150) {
              window.captureMarker = { elapsed, playerTime: document.querySelector('#audio-player').currentTime };
              break;
            }
          }
          diagnostic.stop();
          await reader.cancel();
        })();
        return stream;
      };
    });
    await page.goto(new URL('#stage', origin).href, { waitUntil: 'commit' });
    await waitForStudio(page);
    await page.getByText('Show preflight', { exact: true }).click();
    await page.getByRole('button', { name: 'Run preflight' }).click();
    const report = page.locator('#show-preflight-result');
    await report.getByText(/0 of \d+ local output windows open/).waitFor();
    assert.match(await report.textContent(), /Using the internal pulse/);
    assert.match(await report.textContent(), /Tempo is tapped or typed \(\d/);
    assert.match(await report.textContent(), /run on their own|waits for Go/);
    const grid = page.getByRole('button', { name: 'Local output test grid' });
    await grid.click();
    assert.equal(await grid.getAttribute('aria-pressed'), 'true');
    await grid.click();
    assert.equal(await grid.getAttribute('aria-pressed'), 'false');

    const artwork = await page.evaluate(async () => {
      const { newArt, newLayer } = await import('./artwork.js');
      const layer = await newLayer('shader');
      layer.settings = {
        source: '/*{"ISFVSN":"2","INPUTS":[]}*/\nvoid main(){gl_FragColor=vec4(1.0,0.0,0.0,1.0);}',
        values: {},
      };
      layer.liveBindings = [{ target: 'opacity', macro: 1, lo: 0, hi: 1 }];
      return JSON.stringify({ format: 'eidolarium-artwork', version: 1, name: 'Live Binding Probe', model: {
        ...newArt(), background: '#000000', layers: [layer],
      } });
    });
    await page.locator('#preset-file').setInputFiles({
      name: 'live-binding-probe.eidolart.json', mimeType: 'application/json', buffer: Buffer.from(artwork),
    });
    await page.waitForFunction(() => document.querySelector('#scene-name').textContent.includes('Live Binding Probe'));
    async function redIs(expected) {
      await page.waitForFunction((redExpected) => {
        const canvas = document.querySelector('#program');
        const pixel = canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
        return redExpected ? pixel[0] > 155 : pixel[0] < 25;
      }, expected);
    }
    await page.locator('#macro-1').fill('1');
    await redIs(true);
    await page.locator('#macro-1').fill('0');
    await redIs(false);
    console.log('Stage preflight and live artwork opacity binding passed.');

    await page.locator('.capture-settings summary').filter({ hasText: 'Program recording' }).click();
    await page.locator('#record-audio').check();
    await page.locator('#audio-file').setInputFiles({
      name: 'timing-tone.wav', mimeType: 'audio/wav', buffer: timingTone(),
    });
    await page.waitForFunction(() => document.querySelector('#audio-source').value === 'track');
    await page.evaluate(() => {
      const player = document.querySelector('#audio-player');
      player.pause();
      player.currentTime = 0;
    });
    const button = page.locator('#record-program');
    await button.click();
    // Recording starts asynchronously; the take begins once the button offers to stop.
    await page.waitForFunction(() => document.querySelector('#record-program').getAttribute('aria-pressed') === 'true');
    console.log('Recording startup:', await button.getAttribute('data-startup-ms'));
    await page.evaluate(async () => {
      const player = document.querySelector('#audio-player');
      const macro = document.querySelector('#macro-1');
      function mark() {
        if (player.currentTime < 2) return requestAnimationFrame(mark);
        macro.value = 1;
        macro.dispatchEvent(new Event('input', { bubbles: true }));
        window.markerSentAt = player.currentTime;
        window.markerWallAt = performance.now() - window.recordStart;
      }
      requestAnimationFrame(mark);
      await player.play();
    });
    // Pixel readbacks during capture stall the renderer and alter the timing
    // under measurement. Observe frame pixels only in the downloaded file.
    await page.waitForFunction(() => document.querySelector('#audio-player').currentTime > 3.2);
    if (process.env.EIDOLARIUM_TRACE_AV_SYNC === '1') console.log('Capture stream marker:',
      await page.evaluate(() => ({ requested: window.markerSentAt,
        wallMs: window.markerWallAt, drawAt: window.captureDrawAt, capture: window.captureMarker })));
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const body = await readFile(await download.path());
    if (process.env.EIDOLARIUM_TIMING_ARTIFACT) await writeFile(process.env.EIDOLARIUM_TIMING_ARTIFACT, body);
    const playback = await browser.newPage();
    const extension = download.suggestedFilename().endsWith('.mp4') ? 'mp4' : 'webm';
    const url = new URL('/recording-timing-fixture.' + extension, origin).href;
    await playback.route(new URL('/recording-fixture', origin).href, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Recording timing fixture</title>' }));
    await playback.route(url, (route) => route.fulfill({ contentType: 'video/' + extension, body }));
    await page.close();
    await playback.goto(new URL('/recording-fixture', origin).href);
    const timestamps = await playback.evaluate(async (sample) => {
      const video = document.createElement('video');
      video.src = sample;
      document.body.append(video);
      const audio = new AudioContext(), analyser = audio.createAnalyser(), mute = audio.createGain();
      mute.gain.value = 0;
      audio.createMediaElementSource(video).connect(analyser).connect(mute).connect(audio.destination);
      const pcm = new Float32Array(analyser.fftSize);
      const frame = document.createElement('canvas');
      frame.width = frame.height = 1;
      const paint = frame.getContext('2d', { willReadFrequently: true });
      let audioAt, videoAt;
      function inspectFrame(_now, { mediaTime }) {
        paint.drawImage(video, 0, 0, 1, 1);
        if (paint.getImageData(0, 0, 1, 1).data[0] > 150) videoAt = mediaTime;
        else video.requestVideoFrameCallback(inspectFrame);
      }
      try {
        video.requestVideoFrameCallback(inspectFrame);
        await video.play();
        await audio.resume();
        const until = performance.now() + 7000;
        while (!video.ended && performance.now() < until) {
          analyser.getFloatTimeDomainData(pcm);
          if (audioAt == null && pcm.some((value) => Math.abs(value) > 0.05)) audioAt = video.currentTime;
          if (audioAt != null && videoAt != null) break;
          await new Promise((resolve) => setTimeout(resolve, 15));
        }
        return { audioAt, videoAt };
      } finally {
        video.pause();
        await audio.close();
      }
    }, url);
    assert.ok(timestamps.audioAt > 0.2 && timestamps.videoAt > 0.2, JSON.stringify(timestamps));
    const skew = Math.abs(timestamps.audioAt - timestamps.videoAt);
    console.log('Full Stage A/V markers:', { ...timestamps, skewMs: Math.round(skew * 1000) });
    if (process.env.EIDOLARIUM_STRICT_AV_SYNC === '1') {
      assert.ok(skew < 0.25, JSON.stringify(timestamps));
    }
  } finally {
    await browser.close();
  }
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
