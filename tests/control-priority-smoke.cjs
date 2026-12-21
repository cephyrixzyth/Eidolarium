// Control-source priorities: a slider moved in the studio keeps its value
// against a REST change until it has been still for the hold time.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const command = (body) =>
      fetch(url + 'api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' },
        body: JSON.stringify(body),
      });
    const macro = () => p.locator('#macro-1').evaluate((n) => Number(n.value));

    // Off: the last change wins.
    assert.equal((await command({ type: 'macro', index: 0, value: 0.25 })).status, 200);
    await p.waitForFunction(() => Math.abs(Number(document.getElementById('macro-1').value) - 0.25) < 0.01);

    await p.goto(url + '#settings');
    await p.selectOption('#setting-control-priority', 'studio-midi');
    await p.fill('#setting-control-hold', '4');
    await p.press('#setting-control-hold', 'Tab');
    await p.goto(url + '#stage');
    await p.locator('#macro-1').waitFor();

    // The studio moves Macro 1; a REST change is ignored while it holds it.
    await p.locator('#macro-1').focus();
    for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowRight');
    const held = await macro();
    await p.locator('#control-owner', { hasText: 'Studio' }).waitFor();
    await command({ type: 'macro', index: 0, value: 0.9 });
    await p.locator('#control-owner', { hasText: 'REST/MCP change' }).waitFor();
    assert.equal(await macro(), held);

    // Still for the hold time: REST takes over.
    await p.waitForTimeout(4200);
    await command({ type: 'macro', index: 0, value: 0.9 });
    await p.waitForFunction(() => Math.abs(Number(document.getElementById('macro-1').value) - 0.9) < 0.01);

    await p.goto(url + '#settings');
    await p.selectOption('#setting-control-priority', 'off');
    assert.deepEqual(errors, []);
    console.log('Control priority smoke test passed: the studio holds a control against REST until it is still.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
