// Words from files: subtitles that follow a stopwatch, a song shown verse by verse,
// and a Bible passage, each read back from the picture's own text.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.locator('.text-overlay > summary').click();
    const open = (id, name, text) => p.setInputFiles(id, { name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    const onScreen = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('.to-list button.on')?.textContent || ''), re);
    const status = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector('[data-t="status"]').textContent), re);

    await open('#lyrics-file', 'film.srt', '1\n00:00:00,500 --> 00:00:02,000\nHello\nthere\n\n2\n00:00:03,000 --> 00:00:30,000\nThe end\n');
    await p.getByText('2 subtitles from film.srt').waitFor();
    await p.selectOption('#lyrics-clock', 'watch');
    await p.click('#lyrics-watch');
    await onScreen('^Hello\\nthere$');
    await status('Hidden');
    await onScreen('^The end$');
    const [saved] = await Promise.all([p.waitForEvent('download'), p.click('#lyrics-srt')]);
    assert.match(saved.suggestedFilename(), /\.srt$/);
    await p.selectOption('#lyrics-clock', 'off');

    await open('#lyrics-file', 'grace.cho', '{title: Grace}\n[G]Amazing grace, how [C]sweet the sound\nThat saved a wretch like me\nI once was lost, but now am found\nWas blind, but now I see\n\n{soc}\nPraise God\n{eoc}\n');
    await p.getByText('Grace from grace.cho, in 2 parts').waitFor();
    assert.equal(await p.isChecked('#lyrics-blocks'), true);
    await p.click('#text-next');
    await onScreen('^Verse 1 Amazing grace, how sweet the sound\\nThat saved');
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-song.png' });
    await p.fill('#lyrics-most', '2');
    await p.locator('#lyrics-most').blur();
    assert.equal(await p.locator('[data-t="list"] li').count(), 3);
    await p.click('#text-next');
    await status('line 2 of 3');

    await p.locator('.to-bible > summary').click();
    await p.fill('#bible-place', 'John 3:16');
    await p.press('#bible-place', 'Enter');
    await p.getByText('Open a Bible file first').waitFor();
    await open('#bible-file', 'kjv.xml', '<bible name="KJV"><b n="John"><c n="3"><v n="16">For God so loved the world</v><v n="17">For God sent not his Son</v></c></b></bible>');
    await p.getByText('KJV is ready, with 1 book').waitFor();
    await p.press('#bible-place', 'Enter');
    await onScreen('^John 3:16 For God so loved the world\\nJohn 3:16 · KJV');
    await p.fill('#bible-place', 'god sent');
    await p.click('#bible-show');
    await p.locator('#bible-found button').first().click();
    await onScreen('sent not his Son');
    if (process.env.SHOT) {
      await p.locator('.to-bible').scrollIntoViewIfNeeded();
      await p.screenshot({ path: process.env.SHOT + '-bible.png' });
    }
    // It is still there after a reload.
    await p.reload();
    await waitForStudio(p);
    await p.locator('.text-overlay > summary').click();
    await p.locator('.to-bible > summary').click();
    await p.waitForFunction(() => document.getElementById('bible-pick').value === 'KJV');
    assert.deepEqual(errors, []);
    console.log('Words passed: subtitles, a song and a Bible passage from files.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
