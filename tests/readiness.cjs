// Shared readiness checks for the browser tests.
// A cold Windows load can take longer than Playwright's 30 s default before the
// first scene card exists, so wait on the studio's own ready marker instead.
const readyTimeout = Number(process.env.EIDOLARIUM_READY_TIMEOUT) || 120000;

async function waitForStudio(page, timeout = readyTimeout) {
  const handle = await page.waitForFunction(
    () => {
      const state = document.documentElement.dataset.studio;
      return state === 'ready' || state === 'failed' ? state : null;
    },
    null,
    { timeout, polling: 100 },
  );
  if ((await handle.jsonValue()) === 'failed') {
    const notice = await page.evaluate(() => document.getElementById('notice')?.textContent || '');
    throw new Error('Studio startup failed: ' + notice);
  }
  await page.locator('.scene-card').first().waitFor({ timeout });
}

// The saved show, once every edit is in it. Saving waits for a quiet moment, up
// to 3.5 s and longer on a slow machine, so no fixed wait is long enough. The
// tab title carries a mark until the show is saved.
async function savedShow(page) {
  await page.waitForTimeout(200);
  await page.waitForFunction(() => !/^(\u2022|Saving)/.test(document.title), null, { timeout: 20000, polling: 50 });
  return page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));
}

module.exports = { readyTimeout, savedShow, waitForStudio };
