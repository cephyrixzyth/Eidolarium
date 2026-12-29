// What is said: the teleprompter on the stage display follows a pretend speaker.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 11000);
const SCRIPT = `# Welcome
Good evening everyone, and welcome to the dome. [smile]
Tonight we travel to the edge of the sky, and back again.
There are seven planets on the way, and each of them has a song of its own.

# Thanks
Thank you to the crew, who built all of this in three days.
Good night everyone, and thank you for coming.`;

// The browser's recogniser, spoken to by the test.
function pretend() {
  const live = new Set();
  window.webkitSpeechRecognition = window.SpeechRecognition = class {
    start() {
      live.add(this);
    }
    abort() {
      live.delete(this);
    }
  };
  let done = [];
  window.speak = (text, isFinal = true) => {
    const all = [...done, Object.assign([{ transcript: text }], { isFinal })];
    for (const r of live) r.onresult({ resultIndex: done.length, results: all });
    if (isFinal) done = all.slice(-3);
    return live.size;
  };
}

async function test() {
  const browser = await chromium.launch({ executablePath: process.env.EIDOLARIUM_CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
    const p = await context.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.addInitScript(pretend);
    await p.goto(url);
    await p.evaluate((port) => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'bridge.remotePort': port, 'bridge.pin': '24680', 'bridge.remoteEnabled': true }));
    }, remotePort);
    await p.reload();
    await waitForStudio(p);
    await p.goto(url + '#cues');
    const box = p.locator('#prompter');
    await box.locator('summary').click();
    assert.equal(await box.locator('#prompter-run').isDisabled(), true);
    await box.locator('#prompter-script').fill(SCRIPT);
    await box.locator('#prompter-script').blur();
    await box.locator('#prompter-note a').waitFor({ timeout: 15000 });

    const s = await context.newPage();
    s.on('pageerror', (e) => errors.push('stage: ' + e.message));
    s.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push('stage: ' + m.text()));
    await s.goto('http://127.0.0.1:' + remotePort + '/stage.html');
    await s.fill('#pin', '24680');
    await s.click('#login button');
    await s.locator('#read').click();
    await s.locator('#script h2', { hasText: 'Welcome' }).waitFor();
    const said = (n) => s.waitForFunction((n) => document.querySelectorAll('#script .said').length === n, n);
    await said(0);
    await p.bringToFront();
    await box.locator('#prompter-run').click();
    await p.waitForFunction(() => window.speak('good evening', false) === 1);
    await said(2);
    await p.evaluate(() => window.speak('good evening everyone and welcome to the dome'));
    await said(8);
    // Something that is not in the script leaves it where it is.
    await p.evaluate(() => window.speak('uh is this microphone on'));
    await p.waitForTimeout(500);
    await said(8);
    const top = () => s.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById('script')).transform).m42);
    const before = await top();
    await p.evaluate(() => window.speak('tonight we travel to the edge of the sky and back again there are seven planets'));
    await said(24);
    await s.waitForFunction((y) => new DOMMatrix(getComputedStyle(document.getElementById('script')).transform).m42 < y - 40, before);
    await box.locator('#prompter-state', { hasText: /^24 of \d+ words/ }).waitFor();
    if (process.env.SHOT) await s.waitForTimeout(1500), await s.screenshot({ path: process.env.SHOT + '-stage.png' }), await box.screenshot({ path: process.env.SHOT + '-panel.png' });
    // By hand, and to a part; then stopped, nobody listens.
    await box.locator('#prompter-part').selectOption({ label: 'Thanks' });
    await said(37);
    await box.locator('#prompter-back').click();
    await said(20);
    await p.keyboard.press('Escape');
    await box.locator('#prompter-run').click();
    await p.waitForFunction(() => window.speak('hello') === 0);
    // At a steady pace.
    await box.locator('#prompter-mode').selectOption('steady');
    await box.locator('#prompter-pace').fill('300');
    await box.locator('#prompter-pace').blur();
    await box.locator('#prompter-run').click();
    await s.waitForFunction(() => document.querySelectorAll('#script .said').length > 24);
    // Kept with the show.
    await p.waitForTimeout(800);
    await p.goto(url + '#live');
    await p.reload();
    await waitForStudio(p);
    await p.goto(url + '#cues');
    await box.locator('summary').click();
    assert.equal(await box.locator('#prompter-script').inputValue(), SCRIPT);
    assert.deepEqual(errors, []);
    console.log('Speech smoke test passed.');
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
