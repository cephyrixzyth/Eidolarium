import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { communityProblem, findItems, forRoom, readIndex, readItem, shareableShow, slugOf, tagCounts, videosIn } from '../library-item.js';
import { createLibrary } from '../library-store.js';
import { isItemLink, itemLink, readItemLink } from '../look-link.js';
import { readShow } from '../project.js';
import { blankShow } from '../starter-shows.js';
import { validateArtworkDocument } from '../artwork.js';
import { venueTemplate } from '../venue-templates.js';

const folder = new URL('../library/', import.meta.url);
const look = (title, more = {}) => ({ format: 'eidolarium-library-item', version: 1, kind: 'look', title, tags: ['Calm', 'calm', ' night sky '], doc: { format: 'eidolarium-artwork', version: 1, name: title, model: { layers: [] } }, ...more });

test('an item from outside keeps only what is known, and must hold something', () => {
  const item = readItem(look('  A  title ', { author: 'Ana', licence: 'WTFPL', made: 'ai', thumb: 'https://spy.example/x.png', onclick: 'x' }));
  assert.deepEqual(Object.keys(item).sort(), ['author', 'doc', 'format', 'kind', 'made', 'tags', 'title', 'version']);
  assert.equal(item.title, 'A title');
  assert.deepEqual(item.tags, ['calm', 'night sky']);
  assert.throws(() => readItem({ ...look('x'), doc: {} }), /damaged/);
  assert.throws(() => readItem('{"format":"eidolarium"}'), /not a library item/);
});

test('a shared show leaves the room, the equipment and the notes at home', () => {
  const cue = (more) => ({ scene: 'tidal-knot', seconds: 4, controls: { intensity: 0.5, scale: 0.5, motion: 0.5, hue: 0 }, ...more });
  const show = {
    ...blankShow({ projection: venueTemplate('club'), network: { secret: 1 } }),
    cues: [cue({ outputs: [{ n: 2, show: 'black' }], notes: 'Call Sam on 555', sends: [{ kind: 'http', url: 'http://10.0.0.2/' }, { kind: 'overlay', name: 'Title', on: true }] })],
    timelines: [{ id: 'tl-a', name: 'a', cues: [cue({ sends: [{ kind: 'osc', address: '/x' }] })] }],
    scripts: [{ id: 'x' }], schedule: { a: 1 }, notes: [1], dataSources: [1], flow: { end: 'hold', startup: true },
  };
  const out = shareableShow(show);
  for (const key of ['projection', 'network', 'scripts', 'schedule', 'notes', 'dataSources']) assert.equal(out[key], undefined, key);
  assert.deepEqual(out.cues[0].sends, [{ kind: 'overlay', name: 'Title', on: true }]);
  assert.equal(out.cues[0].notes, undefined);
  assert.equal(out.cues[0].outputs, undefined);
  assert.equal(out.timelines[0].cues[0].sends, undefined);
  assert.deepEqual(out.flow, { end: 'hold' });
  assert.equal(show.cues[0].notes, 'Call Sam on 555');
  // Somebody else's file cannot bring its own projectors or scripts either.
  const here = forRoom(show, { projection: 'mine' });
  assert.equal(here.projection, 'mine');
  assert.equal(here.scripts, undefined);
});

test('what the community library takes', () => {
  const good = look('x', { author: 'Ana', licence: 'CC-BY-4.0' });
  assert.equal(communityProblem(good), '');
  assert.match(communityProblem({ ...good, author: '' }), /name/);
  assert.match(communityProblem({ ...good, licence: 'CC-BY-NC-4.0' }), /any show/);
  assert.match(communityProblem(good, 3e6), /2 MB/);
  const asset = JSON.stringify({ layers: [{ settings: { clip: { hash: 'a'.repeat(64), name: 'Film.mp4' } } }] });
  assert.match(communityProblem({ ...good, doc: { assets: [{ source: asset }] } }), /video/);
  assert.deepEqual([...videosIn({ a: [{ source: asset }], sound: { hash: 'b'.repeat(64) } }).values()], ['Film.mp4', 'Video']);
});

test('searching, tags and addresses', () => {
  const items = [readItem(look('Night drive', { author: 'Ana' })), readItem(look('Day', { tags: ['sun'] }))].map((i, k) => ({ ...i, source: k ? 'community' : 'mine' }));
  assert.equal(findItems(items, { words: 'ana calm' }).length, 1);
  assert.equal(findItems(items, { tag: 'sun', source: 'mine' }).length, 0);
  assert.deepEqual(tagCounts(items)[0], ['calm', 1]);
  assert.equal(slugOf('Éclat: "Über" / nuit!', () => 0.5), 'eclat-uber-nuit-i000');
  assert.throws(() => readIndex('{}'), /no Eidolarium library/);
  assert.deepEqual(readIndex({ format: 'eidolarium-library', version: 1, items: [{ id: '../../etc', title: 'x' }, { id: 'fine-one', title: 'x' }] }).map((i) => i.id), ['fine-one']);
});

test('share links carry a whole item, or name one', async () => {
  const item = readItem(look('Linked', { author: 'Ana', thumb: 'data:image/webp;base64,AAAA' }));
  const link = await itemLink(item, 'https://studio.example/');
  assert.ok(isItemLink(link));
  const { item: back } = await readItemLink(link);
  assert.equal(back.title, 'Linked');
  assert.equal(back.thumb, undefined);
  assert.deepEqual(await readItemLink('#library=night-drive-ab12'), { id: 'night-drive-ab12' });
  await assert.rejects(readItemLink(link.slice(0, -9)), /damaged/);
  assert.equal(isItemLink('#library=../x'), false);
  const noise = Array.from({ length: 60000 }, () => Math.random()).join();
  await assert.rejects(itemLink({ ...item, doc: { ...item.doc, noise } }, 'https://x/'), /too large/);
});

test('your own library, the server and the community, also without the internet', async () => {
  const kept = new Map();
  const store = { get: async (k) => kept.get(k) ?? null, put: async (k, v) => void kept.set(k, v), delete: async (k) => void kept.delete(k) };
  const item = readItem(look('One', { licence: 'CC0-1.0' }));
  const entry = (id) => ({ id, kind: 'look', title: id, tags: [] });
  const index = (...ids) => JSON.stringify({ format: 'eidolarium-library', version: 1, items: ids.map(entry) });
  let net = { 'https://lib.example/library.json': index('shipped-1', 'new-1'), 'https://lib.example/items/new-1.json': JSON.stringify(item) };
  const local = { 'library/library.json': index('shipped-1'), 'library/items/shipped-1.json': JSON.stringify(item) };
  const asked = [];
  const fetchImpl = async (url) => {
    if (/^https/.test(url)) {
      asked.push(url);
      if (!net) throw new TypeError('offline');
    }
    const text = { ...local, ...net }[url];
    return { ok: text !== undefined, status: text === undefined ? 404 : 200, text: async () => text };
  };
  const library = createLibrary({ store, fetchImpl, address: () => 'https://lib.example/library.json' });
  assert.equal(library.server, null);
  await Promise.all([library.own.add(item), library.own.add(item)]);
  const own = await library.own.list();
  assert.equal(own.length, 2);
  assert.equal((await library.own.open(own[0].id)).title, 'One');
  await library.own.remove(own[0].id);
  assert.equal((await library.own.list()).length, 1);

  assert.deepEqual((await library.community.list()).items.map((i) => i.bundled), [true]);
  assert.deepEqual(asked, [], 'the internet is only asked when told to');
  assert.deepEqual((await library.community.refresh()).items.map((i) => [i.id, i.bundled]), [['shipped-1', true], ['new-1', false]]);
  await library.community.open('new-1');
  await new Promise((r) => setTimeout(r, 5));
  net = null;
  assert.equal((await library.community.list()).items.length, 2);
  assert.equal((await library.community.open('new-1')).title, 'One', 'an item that was opened once is kept');
  await assert.rejects(library.community.refresh(), /could not be reached/);
  await assert.rejects(library.community.open('../secret'), /not in the library/);
});

test('every item in the community library works', async () => {
  const index = readIndex(fs.readFileSync(new URL('library.json', folder), 'utf8'));
  const files = fs.readdirSync(new URL('items/', folder)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  assert.ok(files.length);
  for (const { id } of index) assert.ok(files.includes(id), id + ' is listed but has no file');
  for (const id of files) {
    const text = fs.readFileSync(new URL('items/' + id + '.json', folder), 'utf8');
    const item = readItem(text);
    assert.equal(communityProblem(item, text.length), '', id);
    if (item.kind === 'look') validateArtworkDocument(item.doc);
    else {
      const show = await readShow(JSON.stringify(forRoom(item.doc, { projection: venueTemplate('club') })));
      assert.ok(show.cues.length, id);
      assert.deepEqual(shareableShow(item.doc), item.doc, id + ' has things in it that should stay at home');
    }
  }
});
