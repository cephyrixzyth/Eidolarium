// Writes library/library.json, the list the Shared library window reads, from the
// files in library/items. Run it after taking in an item:
//   node tools/build-library.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { INDEX_FORMAT, communityProblem, indexEntry, isItemId, readItem } from '../library-item.js';

const folder = new URL('../library/', import.meta.url);
const list = new URL('library.json', folder);
const before = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')).items : [];
const added = (path) => {
  try {
    return execFileSync('git', ['log', '--diff-filter=A', '--format=%cs', '-1', '--', path], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
};
const items = [];
for (const file of fs.readdirSync(new URL('items/', folder)).filter((f) => f.endsWith('.json')).sort()) {
  const id = file.slice(0, -5);
  if (!isItemId(id)) throw new Error(file + ': use small letters, digits and hyphens in the file name.');
  const text = fs.readFileSync(new URL('items/' + file, folder), 'utf8');
  const item = readItem(text);
  const problem = communityProblem(item, text.length);
  if (problem) throw new Error(file + ': ' + problem);
  const at = before.find((e) => e.id === id)?.at || added('library/items/' + file) || new Date().toISOString().slice(0, 10);
  items.push(indexEntry(id, item, { bytes: text.length, at }));
}
items.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
fs.writeFileSync(list, JSON.stringify({ format: INDEX_FORMAT, version: 1, items }, null, 1) + '\n');
console.log(items.length + ' items in library/library.json');
