// Start the launcher with the compiled tests/fixtures/fake-ndi.c runtime.
const { chromium } = require(process.env.PRISM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { waitForStudio } = require('./readiness.cjs');
const origin = process.env.PRISM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PRISM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const errors = [];
    const source = 'ndi:FAKE (Bars)';
    const studio = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    studio.on('pageerror', (e) => errors.push(e.message));
    await studio.addInitScript(() => {
      const waveform = AnalyserNode.prototype.getByteTimeDomainData;
      AnalyserNode.prototype.getByteTimeDomainData = function (data) {
        waveform.call(this, data);
        if (data.some((value) => Math.abs(value - 128) > 10)) window.ndiAudioHeard = true;
      };
      window.ndiAudioRequests = 0;
      const startRecording = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (...args) {
        window.ndiRecordingTrack = this.stream.getAudioTracks()[0];
        return startRecording.apply(this, args);
      };
      const request = window.fetch.bind(window);
      window.fetch = (resource, options) => {
        if (String(resource).startsWith('/api/audio-in/frame?')) window.ndiAudioRequests++;
        return request(resource, options);
      };
    });
    console.log('Opening the studio for NDI audio');
    await studio.goto(new URL('#stage', origin).href, { waitUntil: 'commit' });
    await waitForStudio(studio);
    await studio.locator('#audio-ndi-sources option').first().waitFor({ state: 'attached' });
    // A real pointer gesture unlocks Web Audio before Playwright selects the option.
    await studio.locator('label[for="audio-source"]').click();
    await studio.locator('#audio-source').selectOption(source);
    await studio.waitForFunction(() => window.ndiAudioHeard === true, null, { timeout: 15000 });
    console.log('NDI PCM reached the studio analyser');
    const video = await studio.evaluate(async () => {
      const url = '/api/video-in/frame?source=' + encodeURIComponent('FAKE (Bars)');
      const response = await fetch(url);
      return { status: response.status, bytes: (await response.arrayBuffer()).byteLength };
    });
    assert.deepEqual(video, { status: 200, bytes: 320 * 180 * 4 });
    const play = studio.locator('#play');
    if ((await play.getAttribute('aria-label')) === 'Resume animation') await play.click();
    await studio.locator('.capture-settings summary').filter({ hasText: 'Program recording' }).click();
    await studio.locator('#record-audio').check();
    const record = studio.locator('#record-program');
    await record.click();
    await studio.waitForFunction(() => window.ndiRecordingTrack?.readyState === 'live');
    await studio.waitForTimeout(3200);
    const [download] = await Promise.all([studio.waitForEvent('download', { timeout: 30000 }), record.click()]);
    assert.match(download.suggestedFilename(), / - program\.webm$/);
    const body = await readFile(await download.path());
    await studio.locator('#audio-source').selectOption('off');
    const stopped = await studio.evaluate(() => window.ndiAudioRequests);
    await studio.waitForTimeout(500);
    assert.equal(await studio.evaluate(() => window.ndiAudioRequests), stopped, 'switching to Silent stops the audio pull');
    const saved = new URL('/recording-smoke.webm', origin).href;
    await studio.route(saved, (route) => route.fulfill({ contentType: 'video/webm', body }));
    const decoded = await studio.evaluate(async (url) => {
      const response = await fetch(url);
      const blobUrl = URL.createObjectURL(await response.blob());
      const video = document.createElement('video');
      video.src = blobUrl;
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      const mutedOutput = audio.createGain();
      mutedOutput.gain.value = 0;
      audio.createMediaElementSource(video).connect(analyser).connect(mutedOutput).connect(audio.destination);
      const waveform = new Float32Array(analyser.fftSize);
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 36;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const capture = () => {
        ctx.drawImage(video, 0, 0, 64, 36);
        return ctx.getImageData(0, 0, 64, 36).data;
      };
      try {
        await audio.resume();
        await video.play();
        const first = capture();
        const timeout = performance.now() + 5000;
        let changed = 0;
        let peak = 0;
        while (!video.ended && performance.now() < timeout) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          const next = capture();
          changed = next.reduce((n, v, i) => n + (Math.abs(v - first[i]) > 12), 0);
          analyser.getFloatTimeDomainData(waveform);
          peak = waveform.reduce((max, value) => Math.max(max, Math.abs(value)), peak);
          if (changed > 60 && peak > 0.03 && video.currentTime > 0.4) break;
        }
        return { width: video.videoWidth, changed, peak, played: video.currentTime };
      } finally {
        video.pause();
        URL.revokeObjectURL(blobUrl);
        await audio.close();
      }
    }, saved);
    assert.ok(decoded.width > 0 && decoded.changed > 60, 'recorded video decodes and changes: ' + JSON.stringify(decoded));
    assert.ok(decoded.peak > 0.03 && decoded.played > 0.4, 'recorded audio decodes with a signal: ' + JSON.stringify(decoded));
    await studio.close();
    assert.deepEqual(errors, []);
    console.log('NDI audio and video passed. Full Stage recording decoded:', decoded);
  } finally {
    await browser.close();
  }
}

test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
