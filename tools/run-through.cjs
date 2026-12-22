// Checks every cue of a show file from the command line: how long each takes to
// its first picture, late frames and missing clips. Exits 0 when every cue is
// ready, 1 when one needs a look and 2 when the check could not run.
//   python launch.py --no-browser          (in another terminal)
//   node tools/run-through.cjs show.eidolarium.json [--json report.json] [--url http://127.0.0.1:4863/] [--gpu]
// Needs Playwright (npm install playwright). It uses a browser of its own, so clips
// that are only stored in your usual browser count as missing: pass a show package
// (.zip) that carries them.
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const url = option('url', process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/');
const jsonFile = option('json', '');
const gpu = args.includes('--gpu');
const show = args.find((a) => !a.startsWith('--'));

async function main() {
  if (!show || !fs.existsSync(show)) throw new Error('Name a show file: node tools/run-through.cjs show.eidolarium.json');
  const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
  const browser = await chromium.launch({ headless: !gpu, args: gpu ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(url + '#cues');
    await page.waitForFunction(() => ['ready', 'failed'].includes(document.documentElement.dataset.studio), null, { timeout: 120000 });
    const revision = await page.evaluate(() => document.documentElement.dataset.show || '');
    await page.setInputFiles('#show-file', path.resolve(show));
    await page.waitForFunction((r) => (document.documentElement.dataset.show || '') !== r, revision, { timeout: 60000 }).catch(async () => {
      throw new Error('The show did not open: ' + (await page.textContent('#notice')));
    });
    await page.evaluate(() => (document.querySelector('#run-through').open = true));
    await page.click('#run-check');
    await page.waitForFunction(() => document.querySelector('#run-report').dataset.done === 'true', null, { timeout: 30 * 60000 });
    const report = JSON.parse(await page.getAttribute('#run-report', 'data-report'));
    if (report.error) throw new Error(report.error);
    process.stdout.write(await page.textContent('#run-report'));
    if (jsonFile) fs.writeFileSync(jsonFile, JSON.stringify(report, null, 2) + '\n');
    return report.ok ? 0 : 1;
  } finally {
    await browser.close();
  }
}
main().then(
  (code) => (process.exitCode = code),
  (e) => {
    console.error(e.message);
    process.exitCode = 2;
  },
);
