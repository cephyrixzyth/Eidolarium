// Start the local studio first. The Plan page: a room from a rider, light sums,
// dragging, measuring, floor plans, the study PDF, the flythrough, outputs for
// the Projection page and the read-only page for a client.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio, savedShow } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const shots = process.env.EIDOLARIUM_SHOTS;

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EIDOLARIUM_CHROME || undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const p = await context.newPage(), errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const shot = async (name) => shots && (await p.screenshot({ path: path.join(shots, name + '.png') }));
    const go = (page) => p.evaluate((h) => void (location.hash = h), page);
    await go('#venue');
    await p.locator('#venue-view').waitFor();
    // Light sums on the graphics card's stand-in are slow: stop the live picture.
    await p.locator('#venue-live').uncheck();
    const fold = (id) => p.locator('#' + id).evaluate((d) => void (d.open = true));

    // A room from the words of a rider.
    await fold('venue-start');
    await p.locator('#venue-rider').fill('Stage 10 x 6 m x 1 m\nScreen 8 x 4.5 m\n2x 12k WUXGA projectors at 9 m\n12 m truss at 6 m\n4 moving heads\nLED wall 3 x 2 m 2.9 mm\nPerson at the desk\nCatering');
    await p.locator('#venue-from-text').click();
    const items = p.locator('#venue-objects .venue-item');
    assert.equal(await items.count(), 1 + 1 + 1 + 2 + 1 + 4 + 1 + 1);
    await shot('venue-room');
    const state = await savedShow(p);
    assert.equal(state.venue.objects.length, 11);
    const screen = state.venue.objects.find((o) => o.kind === 'screen');
    assert.equal(screen.w, 8);
    assert.equal(state.venue.objects.filter((o) => o.mount).length, 4, 'the lights hang on the truss');

    // Something is drawn, and another way of looking at it differs.
    const picture = () => p.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const c = document.createElement('canvas');
      [c.width, c.height] = [64, 40];
      c.getContext('2d').drawImage(document.getElementById('venue-view'), 0, 0, 64, 40);
      return [...c.getContext('2d').getImageData(0, 0, 64, 40).data].filter((_, i) => i % 4 < 3);
    });
    const plain = await picture();
    assert.ok(new Set(plain).size > 20, 'the room is drawn');
    await p.locator('#venue-mode').selectOption('overlap');
    const overlap = await picture();
    assert.ok(plain.filter((v, i) => Math.abs(v - overlap[i]) > 30).length > 60, 'the overlap colours show');
    assert.match(await p.locator('#venue-legend').innerText(), /One projector/);
    await p.locator('#venue-mode').selectOption('lux');
    assert.match(await p.locator('#venue-legend').innerText(), /lux/);
    await shot('venue-lux');

    // A lens out of range is said, and a sum in a field is worked out.
    const pick = (name) => items.filter({ hasText: name }).first().click();
    await pick('Projector 1');
    await p.locator('#venue-lens').selectOption('long');
    await p.locator('#venue-shiftV').fill('100');
    await p.locator('#venue-shiftV').press('Enter');
    assert.match(await p.locator('#venue-notes').innerText(), /Projector 1: lens shift is beyond/);
    await p.locator('#venue-undo').click();
    assert.doesNotMatch(await p.locator('#venue-notes').innerText(), /Projector 1: lens shift/);
    await p.locator('#venue-undo').click();
    const x = +(await p.locator('#venue-pos-x').inputValue());
    await p.locator('#venue-pos-x').fill('+0.5');
    await p.locator('#venue-pos-x').press('Enter');
    assert.ok(Math.abs(+(await p.locator('#venue-pos-x').inputValue()) - x - 0.5) < 1e-6);
    await p.locator('#venue-undo').click();

    // A fold mirror that holds the whole beam.
    await p.locator('#venue-new-mirror').click();
    assert.match(await p.locator('#venue-inspector').innerText(), /holds the whole beam/);
    await p.locator('#venue-undo').click();

    // Copies follow the one they came from, and can be made separate.
    const all = async () => (await savedShow(p)).venue.objects;
    await pick('LED wall 1');
    const alone = (await all()).length;
    await p.locator('details:has(#venue-effector-add)').evaluate((d) => void (d.open = true));
    await p.locator('#venue-effector-add').selectOption('mirror-x');
    assert.equal((await all()).length, alone, 'a copy is no object of its own');
    await shot('venue-copies');
    await p.locator('#venue-bake').click();
    assert.equal((await all()).length, alone + 1);
    await p.locator('#venue-undo').click();
    await p.locator('#venue-undo').click();

    // A real projector from the catalogue, with where its figures come from.
    await pick('Projector 1');
    await p.locator('.venue-catalogue').evaluate((d) => void (d.open = true));
    await p.getByLabel('Search the catalogue').fill('PT-RQ25K');
    const model = p.locator('.venue-model-row').first();
    assert.match(await model.locator('a').getAttribute('href'), /^https:\/\/[^/]*panasonic/);
    await model.locator('button').click();
    assert.ok((await all()).find((o) => o.name === 'Projector 1').lumens >= 18000);
    await p.locator('#venue-undo').click();

    // Drag in the top view.
    await p.locator('#venue-look-top').click();
    await pick('LED wall 1');
    const at = async (id) => (await savedShow(p)).venue.objects.find((o) => o.id === id);
    const led = state.venue.objects.find((o) => o.kind === 'led');
    const spot = await p.evaluate(async (pos) => {
      const { viewPoint, orbitCamera } = await import('./venue-view.js'), { standardView } = await import('./venue-scene.js'), { resolveVenue, validateVenue } = await import('./venue-model.js');
      const box = document.getElementById('venue-view').getBoundingClientRect(), room = resolveVenue(validateVenue(pos.venue));
      const q = viewPoint(orbitCamera({ ...standardView(room, 'top'), focal: 28 }), [pos.led.pos[0], 2, pos.led.pos[2]], box.width, box.height);
      return [box.x + q[0], box.y + q[1]];
    }, { venue: state.venue, led });
    await p.mouse.move(...spot);
    await p.mouse.down();
    await p.mouse.move(spot[0] + 30, spot[1] + 40, { steps: 4 });
    await p.mouse.up();
    const moved = await at(led.id);
    assert.ok(moved.pos[2] > led.pos[2] + 0.3 && moved.pos[0] > led.pos[0] + 0.2, 'the wall followed the mouse: ' + moved.pos);

    // Measure between two spots.
    const box = await p.locator('#venue-view').boundingBox();
    await p.locator('#venue-tool-measure').click();
    await p.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.7);
    await p.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.7);
    assert.match(await p.locator('#venue-inspector').innerText(), /Distance\s+[\d.]+ m/);

    // A floor plan in DXF knows its own size.
    await fold('venue-plate');
    const dxf = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '24000', '21', '0', '0', 'LINE', '8', '0', '10', '24000', '20', '0', '11', '24000', '21', '16000', '0', 'ENDSEC', '0', 'EOF'].join('\n');
    await p.locator('#venue-plate-file').setInputFiles({ name: 'hall.dxf', mimeType: 'application/dxf', buffer: Buffer.from(dxf) });
    await p.locator('#venue-plate-w').waitFor();
    assert.ok(Math.abs(+(await p.locator('#venue-plate-w').inputValue()) - 24.48) < 0.01);
    await shot('venue-top');

    // A PDF plan keeps its words.
    await p.locator('#venue-plate-file').setInputFiles(path.join(__dirname, 'fixtures', 'plan-text.pdf'));
    await p.waitForFunction(() => Math.abs(+document.querySelector('#venue-plate-w').value - 24.48) > 0.5);

    // Lists, pictures and the study.
    const file = async (click) => {
      const [d] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), click()]);
      return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) };
    };
    await fold('venue-study');
    await p.locator('#venue-title-project').fill('Winter hall');
    await p.locator('#venue-title-project').press('Tab');
    const csv = await file(() => p.locator('#venue-csv-projectors').click());
    assert.equal(csv.data.toString().trim().split('\r\n').length, 3);
    const pdf = await file(() => p.locator('#venue-pdf').click());
    assert.equal(pdf.name, 'Winter hall study.pdf');
    assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
    assert.match(pdf.data.toString('latin1'), /\/Count 7 /, 'cover, overview, two projectors, LED wall, person, light');
    if (shots) fs.writeFileSync(path.join(shots, 'venue-study.pdf'), pdf.data);
    await p.getByRole('checkbox', { name: 'Your own text' }).check();
    await p.locator('#venue-study-notes').fill('Load in at 8');
    await p.locator('#venue-study-notes').press('Tab');
    const more = await file(() => p.locator('#venue-pdf').click());
    assert.match(more.data.toString('latin1'), /\/Count 8/);
    assert.ok(more.data.toString('latin1').includes('(Load in at 8) Tj'));
    assert.ok(more.data.toString('latin1').includes('(LED wall 1) Tj'), 'names in the pictures are text');

    // The page editor: the pages become the user's own, to move, fill and undo.
    await p.locator('#venue-study-edit').click();
    const sheet = p.locator('#study-sheet'), item = (n) => sheet.locator('[data-item="' + n + '"]');
    await item(0).locator('image').waitFor();
    assert.equal(await p.locator('.paper-list li').count(), 8);
    const own = async () => (await savedShow(p)).venue.study.custom;
    const page = await sheet.boundingBox(), mm = page.width / 297;
    await p.mouse.move(page.x + 100 * mm, page.y + 80 * mm);
    await p.mouse.down();
    await p.mouse.move(page.x + 130 * mm, page.y + 90 * mm, { steps: 4 });
    await p.mouse.up();
    let first = (await own())[0].items[0];
    assert.ok(Math.abs(first.x - 45) <= 1.6 && Math.abs(first.y - 38) <= 1.6, 'dragged: ' + JSON.stringify(first));
    await p.keyboard.press('ArrowRight');
    assert.ok(Math.abs((await own())[0].items[0].x - first.x - 1) < 0.01, 'an arrow key moves it');
    await p.keyboard.press('Control+z');
    await p.keyboard.press('Control+z');
    first = (await own())[0].items[0];
    assert.deepEqual([first.x, first.y], [15, 28]);
    await p.locator('#study-add-text').click();
    await p.locator('#study-text').fill('For {project}: Зал и сцена, 舞台');
    await p.locator('#study-text').press('Tab');
    await p.locator('#study-add-page').selectOption('empty');
    await p.locator('#study-add-image').waitFor();
    const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await p.locator('#study-image-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: dot });
    await item(0).waitFor();
    assert.equal((await own())[1].items[0].kind, 'image');
    await p.locator('.paper-list button').first().click();
    await item(0).locator('image').waitFor();
    await shot('venue-study-editor');
    const mine = await file(() => p.locator('#study-make').click());
    const words = mine.data.toString('latin1');
    assert.match(words, /\/Count 9 /);
    assert.match(words, /<0417>/, 'Cyrillic keeps its meaning');
    assert.ok(words.includes('(For Winter hall: ) Tj'));
    if (shots) fs.writeFileSync(path.join(shots, 'venue-study-own.pdf'), mine.data);
    await p.locator('#study-automatic').click();
    assert.equal(await own(), null);
    await p.locator('#venue-undo').click();
    assert.equal((await own()).length, 9);

    // A flythrough.
    await fold('venue-fly');
    await p.locator('#venue-look-room').click();
    await p.locator('#venue-mark').click();
    await p.locator('#venue-look-front').click();
    await p.locator('#venue-mark').click();
    await p.locator('.venue-mark input').nth(3).fill('0.4');
    await p.locator('.venue-mark input').nth(3).press('Tab');
    const video = await file(() => p.locator('#venue-video').click());
    assert.equal(video.data.readUInt32BE(0), 0x1a45dfa3, 'a WebM file');

    // Outputs for the Projection page.
    await fold('venue-share');
    await p.locator('.venue-to-projection').first().click();
    const show = await savedShow(p);
    assert.equal(show.projection.outputs.length, 2);
    const [a, b] = show.projection.outputs;
    assert.ok(a.crop[0] < b.crop[0] && a.feather.right > 0.05 && b.feather.left > 0.05 && a.feather.left === 0, JSON.stringify([a.crop, a.feather, b.crop, b.feather]));

    // The client's page, locked with a password, in a page of its own.
    await p.locator('#venue-password').fill('winter');
    const client = await file(() => p.locator('#venue-snapshot').click());
    const html = client.data.toString();
    assert.doesNotMatch(html, /Winter hall<\/h1>|LED wall 1/, 'nothing readable without the password');
    const saved = path.join(require('node:os').tmpdir(), 'eidolarium-client-' + process.pid + '.html');
    fs.writeFileSync(saved, html);
    const c = await context.newPage();
    c.on('pageerror', (e) => errors.push('client page: ' + e.message));
    await c.goto('file://' + saved);
    await c.locator('#password').fill('summer');
    await c.locator('#lock button').click();
    await c.getByText('That password does not open this plan.').waitFor();
    await c.locator('#password').fill('winter');
    await c.locator('#lock button').click();
    await c.locator('h1', { hasText: 'Winter hall' }).waitFor();
    await c.locator('#mode').selectOption({ label: 'Light on the surface (lux)' });
    assert.match(await c.locator('#legend').innerText(), /lux/);
    if (shots) await c.screenshot({ path: path.join(shots, 'venue-client.png') });
    await c.close();
    fs.unlinkSync(saved);

    // The room comes back after a reload.
    await go('#stage');
    await p.reload();
    await waitForStudio(p);
    await go('#venue');
    await items.filter({ hasText: 'LED wall 1' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('Plan page smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
