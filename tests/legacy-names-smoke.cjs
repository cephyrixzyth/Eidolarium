// Work saved in this browser before the app was renamed to Eidolarium moves over
// when the studio opens. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const show = JSON.parse(await fs.readFile(path.join(__dirname, '..', 'examples', 'five-windows.eidolarium.json'), 'utf8'));
    show.format = 'prism-stage';
    show.name = 'Saved before the rename';
    const clip = await fs.readFile(path.join(__dirname, 'fixtures', 'media-rgb.webm'));

    // A page of this address that runs none of the studio's code.
    await p.goto(new URL('mark.svg', url).href);
    const seeded = await p.evaluate(async ([showText, bytes]) => {
      localStorage.setItem('prism-stage.show.v1', showText);
      localStorage.setItem('prism-stage.audio-url.v1', 'http://example.test/radio');
      const data = Uint8Array.from(bytes);
      const hex = (b) => [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, '0')).join('');
      const hash = hex(await crypto.subtle.digest('SHA-256', data));
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('prism-stage-local-media', 2);
        r.onupgradeneeded = () => {
          r.result.createObjectStore('clips', { keyPath: 'hash' });
          r.result.createObjectStore('snapshots');
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const tx = db.transaction(['clips', 'snapshots'], 'readwrite');
      tx.objectStore('clips').put({ hash, blob: new Blob([data], { type: 'video/webm' }), asset: { hash, name: 'old.webm' } });
      tx.objectStore('snapshots').put('{"clip":"' + hash + '"}', 'revision:old');
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
      db.close();
      return { hash, size: data.length };
    }, [JSON.stringify(show), [...clip]]);

    await p.goto(url + '#stage');
    await waitForStudio(p);
    assert.equal(await p.inputValue('#show-name'), 'Saved before the rename');
    const keys = await p.evaluate(() => Object.keys(localStorage));
    assert.deepEqual(keys.filter((k) => /prism/i.test(k)), []);
    assert.ok(keys.includes('eidolarium.show.v1') && keys.includes('eidolarium.audio-url.v1'), keys.join(', '));

    const media = await p.evaluate(async (hash) => {
      const assets = await import('./media-assets.js');
      const record = await assets.getClipRecord(hash);
      const snapshot = await assets.snapshotStore.get('revision:old');
      const old = await new Promise((resolve) => {
        const r = indexedDB.open('prism-stage-local-media');
        r.onsuccess = () => {
          const count = r.result.transaction('clips').objectStore('clips').count();
          count.onsuccess = () => { r.result.close(); resolve(count.result); };
        };
      });
      const { moveMedia } = await import('./legacy-names.js');
      return { size: record?.blob.size, head: record && [...new Uint8Array(await record.blob.slice(0, 4).arrayBuffer())],
        type: record?.blob.type, name: record?.asset.name, snapshot, old, moveMedia: typeof moveMedia };
    }, seeded.hash);
    assert.equal(media.size, seeded.size);
    assert.deepEqual(media.head, [0x1a, 0x45, 0xdf, 0xa3]);
    assert.equal(media.type, 'video/webm');
    assert.equal(media.name, 'old.webm');
    assert.match(media.snapshot, new RegExp(seeded.hash));
    assert.equal(media.old, 0, 'the old database is empty after the move');

    // A clip that cannot be copied (a full disk) stays readable where it is.
    const stuck = await p.evaluate(async (hash) => {
      const { moveMedia } = await import('./legacy-names.js');
      const db = await new Promise((resolve) => {
        const r = indexedDB.open('prism-stage-local-media');
        r.onsuccess = () => resolve(r.result);
      });
      const tx = db.transaction('clips', 'readwrite');
      tx.objectStore('clips').put({ hash, blob: new Blob(['x']), asset: {} });
      await new Promise((resolve) => { tx.oncomplete = resolve; });
      db.close();
      const reader = await moveMedia({ transaction() { throw new Error('QuotaExceededError'); } });
      return (await reader(hash))?.blob.size;
    }, 'a'.repeat(64));
    assert.equal(stuck, 1);

    // Someone with no old data does not get an empty old database.
    const fresh = await (await browser.newContext()).newPage();
    await fresh.goto(new URL('output.html', url).href);
    const names = await fresh.evaluate(async () => {
      const assets = await import('./media-assets.js');
      await assets.getClipRecord('b'.repeat(64));
      return (await indexedDB.databases()).map((d) => d.name);
    });
    assert.deepEqual(names, ['eidolarium-local-media']);

    // Shaders and flames written with the old names draw as before.
    const drawn = await p.evaluate(async () => {
      const { shaderLab } = await import('./shader-lab.js');
      const { importFlameXml, exportFlameXml, starter } = await import('./flame-lab-model.js');
      const source = (n) => '/*{"ISFVSN":"2","INPUTS":[]}*/\nvoid main(){gl_FragColor=vec4(' + n + 'Audio.x,' + n + 'Controls.x,texture(' + n + 'SpectrumHistory,isf_FragNormCoord).r+' + n + 'Beat.x,1.);}';
      const pixel = (text) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 4;
        const r = shaderLab.createPlayer(canvas, { ...shaderLab.defaults(), source: text, values: {} });
        r.render(0, { intensity: 0.6, scale: 0.5, motion: 0.5, hue: 0 }, { bass: 0.4, beatPhase: 0.2 });
        const out = [...canvas.getContext('2d').getImageData(1, 1, 1, 1).data];
        r.dispose();
        return out;
      };
      const flame = { ...starter(0), seed: 4242 };
      const xml = exportFlameXml(flame, { eidolariumExpressions: true });
      const old = xml.replaceAll('eidolarium_', 'prism_');
      return { now: pixel(source('eidolarium')), old: pixel(source('prism')), renamed: old !== xml,
        seed: importFlameXml(old).seed, same: JSON.stringify(importFlameXml(old)) === JSON.stringify(importFlameXml(xml)) };
    });
    assert.ok(drawn.now[0] > 0 && drawn.now[1] > 0, JSON.stringify(drawn));
    assert.deepEqual(drawn.old, drawn.now);
    assert.ok(drawn.renamed && drawn.same);
    assert.equal(drawn.seed, 4242);
    assert.deepEqual(errors, []);
    console.log('Old names smoke passed: show, settings, clip and snapshot moved; old shader and flame names work.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
