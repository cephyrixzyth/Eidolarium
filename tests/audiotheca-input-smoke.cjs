// Start Eidolarium and the Audiotheca UI development server first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const eidolarium = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const sender = process.env.EIDOLARIUM_AUDIOTHECA_URL || 'http://127.0.0.1:5173/';

async function test() {
  const browser = await chromium.launch({
    ignoreDefaultArgs: ['--mute-audio'],
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const context = await browser.newContext();
    const from = await context.newPage(), to = await context.newPage();
    const fixture = new URL('/eidolarium-feed-test', sender).href;
    await from.route(fixture, (route) => route.fulfill({
      contentType: 'text/html', body: '<button>Generate Studio offer</button><button>Generate DJ offer</button>',
    }));
    await from.goto(fixture);
    await from.evaluate(async () => {
      const { createEidolariumSend } = await import('/src/studio/eidolariumSend.ts');
      const { StudioOutputRouter } = await import('/src/studio/studioOutput.ts');
      const { DjEngine } = await import('/src/studio/dj/engine.ts');
      function generate(djMode) {
        const dj = djMode ? new DjEngine() : null;
        const audio = dj?.context || new AudioContext();
        const router = dj ? null : new StudioOutputRouter(audio, () => false);
        const master = dj?.eidolariumMaster().node || router.master;
        const input = dj?.master || router.master;
        const cue = dj?.cueMix || router.monitor;
        const mutedMonitor = audio.createGain();
        mutedMonitor.gain.value = 0;
        mutedMonitor.connect(audio.destination);
        if (router) {
          router.master.disconnect(audio.destination);
          router.monitor.disconnect(audio.destination);
          router.master.connect(mutedMonitor);
          router.monitor.connect(mutedMonitor);
        }
        for (const [frequency, bus] of [[440, input], [1400, cue], [2200, mutedMonitor]]) {
          const source = audio.createOscillator(), level = audio.createGain();
          source.frequency.value = frequency;
          level.gain.value = 0.1;
          source.connect(level).connect(bus);
          source.start();
        }
        window.sendStatus = '';
        const meter = audio.createAnalyser();
        master.connect(meter);
        window.masterLevel = () => {
          const pixels = new Float32Array(meter.fftSize);
          meter.getFloatTimeDomainData(pixels);
          return { status: audio.state, peak: Math.max(...pixels.map(Math.abs)) };
        };
        window.sender = createEidolariumSend(audio, master, (status) => { window.sendStatus = status; });
        window.createdOffer = window.sender.offer();
        window.closeAudio = () => dj ? dj.dispose() : audio.close();
      }
      [...document.querySelectorAll('button')].forEach((button, i) => { button.onclick = () => generate(i === 1); });
    });
    await to.addInitScript(() => {
      const original = AnalyserNode.prototype.getByteFrequencyData;
      AnalyserNode.prototype.getByteFrequencyData = function (bins) {
        original.call(this, bins);
        const band = (hz) => {
          const i = Math.round(hz * this.fftSize / this.context.sampleRate);
          return Math.max(...bins.subarray(i - 2, i + 3));
        };
        window.eidolariumBands = [band(440), band(1400), band(2200)];
      };
    });
    await to.goto(new URL('#stage', eidolarium).href, { waitUntil: 'commit' });
    await waitForStudio(to);
    const panel = to.locator('#audiotheca-input');
    await panel.locator('summary').click();
    for (const mode of ['Studio', 'DJ']) {
      await from.getByText('Generate ' + mode + ' offer').click();
      const offer = await from.evaluate(() => window.createdOffer);
      await panel.locator('[name="audiotheca-offer"]').fill(offer);
      await panel.getByRole('button', { name: 'Create answer' }).click();
      await to.waitForFunction(() => document.querySelector('[name="audiotheca-answer"]').value.length > 0);
      const answer = await panel.locator('[name="audiotheca-answer"]').inputValue();
      await from.evaluate((description) => window.sender.answer(description), answer);
      try {
        await to.waitForFunction(() =>
          document.querySelector('#audio-source').value === 'audiotheca' &&
          window.eidolariumBands?.[0] > 100 && window.eidolariumBands[1] < 35 && window.eidolariumBands[2] < 35,
        );
      } catch (error) {
        const receiver = await to.evaluate(() => ({
          status: document.querySelector('#audiotheca-input [role=status]').textContent,
          mode: document.querySelector('#audio-source').value,
          bands: window.eidolariumBands,
        }));
        const senderStatus = await from.evaluate(() => ({ status: window.sendStatus, master: window.masterLevel() }));
        throw new Error(JSON.stringify({ receiver, senderStatus, offerCandidates: offer.includes('a=candidate:'), answerCandidates: answer.includes('a=candidate:') }), { cause: error });
      }
      assert.equal(await from.evaluate(() => window.sendStatus), 'Sending the master mix.');
      await panel.getByRole('button', { name: 'Disconnect' }).click();
      assert.equal(await to.locator('#audio-source').inputValue(), 'off');
      await from.evaluate(async () => { window.sender.stop(); await window.closeAudio(); });
      console.log('Cross-origin Audiotheca ' + mode + ' master, isolated output and disconnect passed.');
    }
  } finally {
    await browser.close();
  }
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
