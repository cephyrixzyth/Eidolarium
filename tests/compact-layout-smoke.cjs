const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

async function test() {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 800 }, colorScheme: 'light' });
    await page.goto(new URL('#stage', url).href);
    await waitForStudio(page);
    // On a phone the pages are in a menu that opens over the studio.
    const open = async (name) => {
      await page.locator('#rail-menu').click();
      await page.getByRole('link', { name, exact: true }).click();
      await page.locator('#rail').waitFor({ state: 'hidden' });
    };
    await open('Scene workshop');
    await page.getByRole('heading', { name: 'Scene workshop', exact: true }).waitFor();
    const withinViewport = async (control) => {
      const box = await control.boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= 320, 'Control extends past the viewport');
    };
    await withinViewport(page.locator('#open-output'));
    await open('Projection');
    await withinViewport(page.locator('#open-output'));
    await open('Settings');
    await withinViewport(page.getByRole('button', { name: 'Detect displays', exact: true }));
    await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
    await withinViewport(page.locator('#theme-open'));
    await page.locator('#rail-menu').click();
    await withinViewport(page.getByRole('link', { name: 'Operator guide' }));
    await page.locator('#rail-close').click();
    await page.locator('#rail').waitFor({ state: 'hidden' });
    await open('Eidolarium');
    await page.getByRole('heading', { name: 'Live stage', exact: true }).waitFor();
    let allowPresetModule;
    const presetModuleReady = new Promise((resolve) => {
      allowPresetModule = resolve;
    });
    await page.route('**/preset-browser.js', async (route) => {
      await presetModuleReady;
      await route.continue();
    });
    await open('Preset library');
    try {
      const loading = page.locator('#presets-page').getByRole('status');
      await loading.waitFor({ timeout: 5000 });
      assert.equal(await loading.textContent(), 'Loading preset library…');
    } finally {
      allowPresetModule();
    }
    await page.locator('.pb-card').first().waitFor();
    console.log('Compact layout, named home link, and preset library loading verified.');
  } finally {
    await browser.close();
  }
}
test().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
