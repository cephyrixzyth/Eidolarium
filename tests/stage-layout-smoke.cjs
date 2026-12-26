// Live stage layout: hide, reorder, collapse, saved layouts, kept after reload.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('#clip-panel .layout-collapse');
    const order = () =>
      p.evaluate(() =>
        [...document.getElementById('stage-page').children]
          .map((c) => c.id || c.className.split(' ')[0])
          .filter((x) => x && x !== 'stage-layout-bar' && x !== 'first-run-host'),
      );
    assert.equal((await order())[0], 'workbench');
    await p.click('#layout-toggle');
    // Hide the clip layers and move the library up.
    await p.uncheck('#layout-show-clips');
    assert.ok(await p.locator('#clip-grid-host').evaluate((e) => e.classList.contains('layout-hidden')));
    for (let i = 0; i < 40; i++) {
      const up = p.locator('button[aria-label="Move Scene library up"]');
      if (await up.isDisabled()) break;
      await up.click();
    }
    assert.equal((await order())[0], 'library');
    // Collapse the performance panel from its title bar.
    await p.click('#perf-panel .layout-collapse');
    assert.ok(await p.locator('#perf-panel').evaluate((e) => e.classList.contains('layout-collapsed')));
    assert.equal(await p.locator('.perf-grid').isVisible(), false);
    // Save as a named layout, switch to Compact, then back.
    await p.fill('#layout-name', 'Gig');
    await p.click('.layout-save button:has-text("Save")');
    await p.selectOption('#layout-pick', 'Compact');
    assert.ok(await p.locator('#text-overlay-host').evaluate((e) => e.classList.contains('layout-hidden')));
    await p.selectOption('#layout-pick', 'Gig');
    assert.equal((await order())[0], 'library');
    // Kept after a reload.
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('#perf-panel.layout-collapsed');
    assert.equal((await order())[0], 'library');
    assert.equal(await p.inputValue('#layout-pick'), 'Gig');

    // Drag the splitter left: the scene controls get wider and the layout keeps it.
    const inspectorWidth = () => p.locator('.workbench > .inspector').evaluate((e) => Math.round(e.getBoundingClientRect().width));
    const before = await inspectorWidth();
    await p.locator('#workbench-splitter').evaluate((e) => e.scrollIntoView({ block: 'start' }));
    await p.evaluate(() => scrollBy(0, -80)); // clear of the top bar
    const box = await p.locator('#workbench-splitter').boundingBox();
    await p.mouse.move(box.x + 3, box.y + 100);
    await p.mouse.down();
    await p.mouse.move(box.x - 80, box.y + 100, { steps: 5 });
    await p.mouse.up();
    const wider = await inspectorWidth();
    assert.ok(wider > before + 60, before + ' -> ' + wider);
    assert.equal(await p.inputValue('#layout-pick'), '');
    await p.focus('#workbench-splitter');
    await p.keyboard.press('ArrowRight');
    assert.ok((await inspectorWidth()) < wider);
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.layout.v1')).current.inspector);
    assert.ok(stored > before);
    await p.dblclick('#workbench-splitter');
    assert.equal(await inspectorWidth(), before);

    // Export the saved layouts, then import them as a file.
    await p.click('#layout-toggle');
    const download = p.waitForEvent('download');
    await p.click('#layout-export');
    const file = await (await download).path();
    const data = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
    assert.ok(data.layouts.Gig);
    data.layouts = { Build: data.layouts.Gig };
    const chooser = p.waitForEvent('filechooser');
    await p.click('#layout-import');
    await (await chooser).setFiles({ name: 'layouts.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await p.locator('#layout-pick option[value="Build"]').waitFor({ state: 'attached' });

    // Two panels side by side, with the width button and the list under Layout.
    await p.selectOption('#layout-pick', 'Perform');
    const box2 = (id) => p.locator(id).evaluate((e) => (({ x, y, width }) => ({ x, y, width }))(e.getBoundingClientRect()));
    const full = (await box2('#triggers-host')).width;
    await p.click('#triggers-panel .layout-width');
    await p.click('#triggers-panel .layout-width');
    assert.equal(await p.getAttribute('#triggers-panel .layout-width', 'aria-label'), 'Width of Audio triggers: half');
    await p.selectOption('#layout-width-now-playing', '3');
    const [left, right] = [await box2('#triggers-host'), await box2('#now-playing-host')];
    assert.ok(Math.abs(left.y - right.y) < 1 && right.x > left.x + left.width - 1, JSON.stringify([left, right]));
    assert.ok(left.width < full / 2);
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('#triggers-panel .layout-width');
    assert.ok((await box2('#triggers-host')).width < full / 2);
    await p.setViewportSize({ width: 900, height: 900 });
    assert.ok((await box2('#triggers-host')).width > 600, 'a narrow page has one column');
    await p.setViewportSize({ width: 1400, height: 1000 });

    // Drag a panel by its grip. Escape drops nothing, Undo takes a move back.
    await p.selectOption('#layout-pick', 'Perform');
    const grip = (id) => p.locator('[data-grip="' + id + '"]');
    const at = async (id) => (await order()).indexOf(id);
    const drag = async (id, target, part, finish) => {
      await grip(id).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const from = await grip(id).boundingBox(), to = await p.locator(target).boundingBox();
      await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await p.mouse.down();
      await p.mouse.move(to.x + to.width / 2, to.y + Math.max(2, to.height * part), { steps: 8 });
      assert.equal(await visible('.panel-drop-line'), true);
      await finish();
      await p.mouse.up();
      assert.equal(await p.locator('.panel-drop-line').count(), 0);
    };
    const visible = (sel) => p.locator(sel).first().isVisible();
    assert(await at('triggers-host') < await at('now-playing-host'));
    await drag('now-playing', '#triggers-host', 0.1, () => p.keyboard.press('Escape'));
    assert(await at('triggers-host') < await at('now-playing-host'));
    await drag('now-playing', '#triggers-host', 0.1, async () => {});
    assert.equal(await at('now-playing-host'), await at('triggers-host') - 1);
    assert.equal(await p.inputValue('#layout-pick'), '');
    // The keyboard does the same, and the grip keeps the focus.
    await grip('now-playing').press('ArrowDown');
    assert.equal(await at('triggers-host'), await at('now-playing-host') - 1);
    assert.equal(await p.evaluate(() => document.activeElement.dataset.grip), 'now-playing');
    if (!(await visible('#layout-menu'))) await p.click('#layout-toggle');
    await p.click('#layout-undo');
    assert.equal(await at('now-playing-host'), await at('triggers-host') - 1);

    // Panel names on hover: gone until the pointer is there, kept on a folded panel.
    const setLabels = async (value) => {
      await p.evaluate(() => (location.hash = '#settings'));
      await p.fill('#settings-search', 'panel names').catch(() => {});
      await p.selectOption('#setting-ui-labels', value);
      await p.evaluate(() => (location.hash = '#stage'));
      await p.waitForSelector('#triggers-panel', { state: 'visible' });
    };
    const colour = (id) => p.locator(id + ' .panel-title h2').first().evaluate((e) => getComputedStyle(e).color);
    await setLabels('hover');
    await p.mouse.move(2, 2);
    assert.equal(await colour('#triggers-panel'), 'rgba(0, 0, 0, 0)');
    await p.hover('#triggers-panel .panel-title');
    assert.notEqual(await colour('#triggers-panel'), 'rgba(0, 0, 0, 0)');
    await p.click('#triggers-panel .layout-collapse');
    await p.mouse.move(2, 2);
    assert.notEqual(await colour('#triggers-panel'), 'rgba(0, 0, 0, 0)');
    await setLabels('hidden');
    assert.equal(await p.locator('#now-playing-panel h2').evaluate((e) => getComputedStyle(e).fontSize), '0px');
    assert.equal(await p.getByRole('heading', { name: 'Now playing' }).count(), 1);

    // A panel in its own window follows the theme and the label choice.
    const popup = p.waitForEvent('popup');
    await p.click('#now-playing-panel .popout-toggle');
    const own = await popup;
    const data2 = () => own.evaluate(() => ({ ...document.documentElement.dataset }));
    assert.equal((await data2()).labels, 'hidden');
    await p.click('#theme-open');
    await p.locator('#theme-list label', { hasText: 'Aurora' }).click();
    await p.waitForTimeout(200); // the studio is behind the new window, where waiting for a frame can stall
    assert.equal((await data2()).theme, 'aurora');
    await own.close();
    assert.deepEqual(errors, []);
    console.log('stage layout smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
