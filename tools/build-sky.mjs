// Packs the star catalogue of d3-celestial into vendor/sky-0.7.35.json:
//   npm pack d3-celestial@0.7.35 && tar xzf d3-celestial-0.7.35.tgz
//   node tools/build-sky.mjs package/data
// Only the stars to magnitude 6, the 88 constellations, asterisms and Messier
// objects are used; the traditional Chinese set has another licence and stays out.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = process.argv[2];
const read = (name) => JSON.parse(readFileSync(join(from, name), 'utf8'));
const r = (v) => Math.round(v * 100) / 100;
const stars = read('stars.6.json').features.sort((a, b) => a.properties.mag - b.properties.mag);
const names = read('starnames.json');
const packed = new Int16Array(stars.length * 4);
const named = {};
stars.forEach(({ id, properties: p, geometry }, i) => {
  const [ra, dec] = geometry.coordinates;
  packed.set([Math.round(ra * 180), Math.round(dec * 360), Math.round(p.mag * 100), Math.round((Number(p.bv) || 0.5) * 1000)], i * 4);
  if (names[id]?.name && p.mag < 4) named[i] = names[id].name;
});
const lines = Object.fromEntries(read('constellations.lines.json').features.map((f) => [f.id + f.geometry.coordinates[0][0], f]));
const labels = read('constellations.json').features;
const flat = (list) => list.map((l) => l.flatMap(([a, b]) => [r(a), r(b)]));
const out = {
  stars: Buffer.from(packed.buffer).toString('base64'),
  named,
  constellations: labels.map((f, i) => {
    const own = Object.values(lines).filter((l) => l.id === f.id);
    // Serpens lies in the sky in two parts, both under one name.
    const twice = labels.findIndex((x) => x.id === f.id) !== i;
    return { id: f.id, name: f.properties.name, en: f.properties.en, at: f.geometry.coordinates.slice(0, 2).map(r), lines: twice ? [] : own.flatMap((l) => flat(l.geometry.coordinates)) };
  }),
  asterisms: read('asterisms.json').features.map((f) => ({ name: f.properties.n, at: f.properties.loc.map(r), lines: flat(f.geometry.coordinates) })),
  deep: read('messier.json').features.filter((f) => f.properties.mag < 7).map((f) => ({ id: f.id, name: f.properties.alt || f.id, type: f.properties.type, mag: f.properties.mag, size: Number(String(f.properties.dim).split('x')[0]) || 5, at: f.geometry.coordinates.map(r) })),
};
writeFileSync(new URL('../vendor/sky-0.7.35.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(stars.length + ' stars, ' + Object.keys(named).length + ' names, ' + out.constellations.length + ' constellations, ' + out.asterisms.length + ' asterisms, ' + out.deep.length + ' deep-sky objects');
