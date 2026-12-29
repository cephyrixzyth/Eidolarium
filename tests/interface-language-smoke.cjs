// The studio in Dutch and back, the browser's translator for the rest, a file of words,
// and the guest page in the language of the phone. Start
// `EIDOLARIUM_DATA=<an empty folder> python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const PORT = 4879;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // A pretend translator that marks what went through it.
    await page.addInitScript(() => {
      globalThis.asked = [];
      globalThis.Translator = { availability: async () => 'available', create: async () => ({ translate: async (t) => (globalThis.asked.push(t), '⟦' + t + '⟧') }) };
    });
    await page.goto(url + '#stage');
    await page.evaluate((port) => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'ui.language': 'nl', 'guests.enabled': true, 'guests.port': port, 'guests.messages': true }));
    }, PORT);
    await page.reload();
    await page.locator('nav').getByText('Live podium').first().waitFor();
    await page.locator('nav').getByText('Instellingen').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'nl');
    // A name stays a name, and what the app writes later is translated as well.
    assert.equal(await page.evaluate(() => globalThis.asked.length), 0);
    await page.evaluate(() => {
      const p = Object.assign(document.createElement('p'), { id: 'late', textContent: 'Settings' });
      document.body.append(p);
    });
    await page.locator('#late', { hasText: 'Instellingen' }).waitFor();
    await page.evaluate(() => (document.getElementById('late').textContent = '3 items'));
    await page.evaluate(() => (document.getElementById('late').textContent = 'Layer 7'));
    await page.locator('#late', { hasText: 'Laag 7' }).waitFor();
    if (process.env.SHOT) await page.waitForTimeout(3000), await page.screenshot({ path: process.env.SHOT });

    // The settings page: the rest by the browser, then English again as it was.
    const set = (values) =>
      page.evaluate((v) => {
        for (const [id, value] of Object.entries(v)) {
          const n = document.querySelector('[data-key="' + id + '"]');
          const input = n.matches('input, select') ? n : n.querySelector('input, select');
          if (input.type === 'checkbox') input.checked = value;
          else input.value = value;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }, values);
    await page.evaluate(() => (location.hash = '#settings'));
    await set({ 'ui.languageRest': true });
    await page.getByText('⟦', { exact: false }).first().waitFor();
    assert.equal(await page.evaluate(() => globalThis.asked.includes('Settings')), false, 'known words are not asked');
    await page.locator('#language-file').setInputFiles({ name: 'nl.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'eidolarium-words', language: 'nl', words: { Settings: 'Knoppen' } })) });
    await page.locator('nav').getByText('Knoppen').first().waitFor();
    await set({ 'ui.language': 'en-US', 'ui.languageRest': false });
    await page.locator('nav').getByText('Live stage').first().waitFor();
    await page.waitForFunction(() => !document.body.textContent.includes('⟦') && !document.body.textContent.includes('Instellingen'));

    // One country's version, then the language for everyone, which stays on the server.
    await set({ 'ui.language': 'es-MX' });
    await page.locator('nav').getByText('Configuración').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'es-MX');
    await set({ 'ui.language': 'default' });
    await page.locator('nav').getByText('Settings').first().waitFor();
    await page.locator('select#site-language').selectOption('ja');
    await page.locator('nav').getByText('設定').first().waitFor();
    const other = await (await browser.newContext()).newPage();
    await other.goto(url + '#stage');
    await other.locator('nav').getByText('設定').first().waitFor();
    // Somebody's own choice comes first.
    await other.evaluate(() => (location.hash = '#settings'));
    await other.locator('[data-key="ui.language"] select').first().selectOption('en-GB');
    await other.locator('nav').getByText('Settings').first().waitFor();
    await other.getByText('Accent colour').first().waitFor();
    await other.context().close();

    // A Swedish phone gets the language for everyone, a German one its own.
    const swede = await (await browser.newContext({ locale: 'sv-SE' })).newPage();
    for (let i = 0; i < 40; i++) {
      if (await swede.goto('http://127.0.0.1:' + PORT + '/').catch(() => null)) break;
      await swede.waitForTimeout(250);
    }
    await swede.getByText('スクリーンに何か送る').waitFor();
    await page.locator('select#site-language').selectOption('en-US');
    await page.locator('nav').getByText('Settings').first().waitFor();

    const phone = await (await browser.newContext({ locale: 'de-DE', viewport: { width: 400, height: 800 } })).newPage();
    phone.on('pageerror', (e) => errors.push('phone: ' + e.message));
    for (let i = 0; i < 40; i++) {
      if (await phone.goto('http://127.0.0.1:' + PORT + '/').catch(() => null)) break;
      await phone.waitForTimeout(250);
    }
    await phone.getByText('Schick etwas auf die Leinwand').waitFor();
    assert.deepEqual(errors, []);
    console.log('interface-language smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
