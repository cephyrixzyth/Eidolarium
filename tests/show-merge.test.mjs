import test from 'node:test';
import assert from 'node:assert/strict';
import { align, applyOps, diff, merge3, mergeCues, mergeShow, mergeText, same } from '../show-merge.js';

const cue = (scene, more = {}) => ({ scene, controls: { hue: 0 }, seconds: 10, ...more });
const show = (more = {}) => ({ format: 'eidolarium', version: 1, name: 'Night', scene: 'a', cues: [cue('a'), cue('b'), cue('c')], assets: [], ...more });

test('diff and applyOps are each other’s opposite', () => {
  const long = 'x'.repeat(100);
  const a = { n: 1, gone: 2, list: [1, 2, 3], deep: { k: [{ v: 1 }, { v: 2 }] }, code: long + 'end' };
  const b = { n: 2, list: [1, 9, 8, 3], deep: { k: [{ v: 1 }, { v: 5 }] }, code: long + 'new end', fresh: null };
  const ops = diff(a, b);
  assert.deepEqual(applyOps(a, ops), b);
  assert.deepEqual(diff(b, b), []);
  // Only what changed is sent.
  assert.deepEqual(ops.find((o) => o.p[0] === 'deep'), { p: ['deep', 'k', 1, 'v'], v: 5 });
  assert.equal(ops.find((o) => o.p[0] === 'code').ins, 'new ');
});

test('changes to different things are both kept, and mine stands on the same thing', () => {
  const base = { a: 1, b: 1, o: { x: 1, y: 1 } };
  assert.deepEqual(merge3(base, { ...base, a: 2 }, { ...base, b: 3 }), { a: 2, b: 3, o: { x: 1, y: 1 } });
  assert.deepEqual(merge3(base, { ...base, o: { x: 2, y: 1 } }, { ...base, o: { x: 3, y: 4 } }).o, { x: 2, y: 4 });
  // A removal does not win over a change.
  assert.deepEqual(merge3(base, { a: 1, b: 1 }, { ...base, o: { x: 9, y: 1 } }).o, { x: 9, y: 1 });
  assert.deepEqual(merge3(base, { a: 1, b: 1 }, base), { a: 1, b: 1 });
});

test('corners moved by two people', () => {
  const quad = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const mine = structuredClone(quad),
    theirs = structuredClone(quad);
  mine[0][0] = 0.1;
  theirs[2][1] = 0.9;
  assert.deepEqual(merge3({ q: quad }, { q: mine }, { q: theirs }).q, [[0.1, 0], [1, 0], [1, 0.9], [0, 1]]);
});

test('cues added, moved, changed and removed by two people', () => {
  const base = [cue('a'), cue('b'), cue('c')];
  const mine = [cue('a'), cue('x'), cue('b'), cue('c')],
    theirs = [cue('c'), cue('a', { seconds: 4 }), cue('b')];
  const { cues, fromMine } = mergeCues(base, mine, theirs);
  assert.deepEqual(cues.map((c) => c.scene), ['c', 'a', 'x', 'b']);
  assert.equal(cues[1].seconds, 4);
  assert.deepEqual([0, 1, 2, 3].map(fromMine), [1, 2, 3, 0]);
  assert.deepEqual(mergeCues(base, base.slice(1), theirs).cues.map((c) => [c.scene, c.seconds]), [['c', 10], ['a', 4], ['b', 10]]);
  assert.deepEqual(mergeCues(base, base.slice(0, 2), [...base, cue('z')]).cues.map((c) => c.scene), ['a', 'b', 'z']);
});

test('jumps go on pointing at the same cue', () => {
  const base = [cue('a'), cue('b'), cue('c', { jump: 1 })];
  const { cues } = mergeCues(base, [cue('new'), cue('a'), cue('b'), cue('c', { jump: 2 })], [cue('a'), cue('b'), cue('c', { jump: 1, label: 'End' })]);
  assert.deepEqual(cues.map((c) => c.scene), ['new', 'a', 'b', 'c']);
  assert.equal(cues[3].jump, 2);
  assert.equal(cues[3].label, 'End');
  const gone = mergeCues(base, [cue('a'), cue('c')], [cue('a'), cue('b'), cue('c', { jump: 1, label: 'End' })]).cues;
  assert.deepEqual(gone.map((c) => c.jump), [undefined, undefined]);
});

test('a whole show: flow cues follow, and a scene still in use comes back', () => {
  const asset = { id: 'user-1', kind: 'milk', name: 'One', source: 's' };
  const base = show({ assets: [asset], flow: { idle: { minutes: 5, cue: 2 } } });
  const mine = show({ assets: [asset], flow: { idle: { minutes: 5, cue: 2 } }, cues: [...base.cues, cue('user-1')] });
  const theirs = show({ flow: { idle: { minutes: 5, cue: 3 } }, cues: [cue('n'), ...base.cues], name: 'Other' });
  const { show: out, cueNow } = mergeShow(base, mine, theirs);
  assert.equal(out.name, 'Other');
  assert.deepEqual(out.cues.map((c) => c.scene), ['n', 'a', 'b', 'c', 'user-1']);
  assert.equal(out.flow.idle.cue, 3);
  assert.deepEqual(out.assets, [asset]);
  assert.equal(cueNow(3), 4);
});

test('text: two people in one shader', () => {
  const code = Array.from({ length: 12 }, (_, i) => 'float line' + i + ' = 1.0;').join('\n');
  const mine = code.replace('line2 = 1.0', 'line2 = 2.0'),
    theirs = code.replace('line9 = 1.0', 'line9 = 9.0');
  assert.equal(mergeText(code, mine, theirs), mine.replace('line9 = 1.0', 'line9 = 9.0'));
  // Both sides in two places each.
  const both = mergeText(code, mine.replace('line10', 'lineTen'), theirs.replace('line0', 'lineZero'));
  for (const part of ['line2 = 2.0', 'lineTen', 'line9 = 9.0', 'lineZero']) assert.ok(both.includes(part), part);
  // The same place: mine.
  assert.equal(mergeText(code, code.replace('line5 = 1.0', 'line5 = 3.0'), code.replace('line5 = 1.0', 'line5 = 4.0')).includes('= 3.0'), true);
  assert.equal(mergeText('ab', 'aXb', 'aYb').length, 4);
});

test('align finds moved and changed entries', () => {
  assert.deepEqual(align([cue('a'), cue('b'), cue('c')], [cue('b'), cue('n'), cue('a', { seconds: 3 }), cue('c')]), [1, -1, 0, 2]);
});

// Studios that keep changing one show at random, each sending against the version
// it has and combining when it is behind, all end up with the same show.
test('everybody ends with the same show', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 60; round++) {
    let doc = show({ cues: Array.from({ length: 5 }, (_, i) => cue('s' + i)), o: { a: 1, b: 2 } });
    const versions = [doc];
    const studios = [0, 1, 2].map(() => ({ base: doc, version: 0, mine: doc }));
    const act = (s) => {
      const m = structuredClone(s.mine),
        i = rnd(Math.max(1, m.cues.length)),
        kind = rnd(5);
      if (kind === 0) m.cues.splice(i, 0, cue('new' + rnd(1000)));
      else if (kind === 1 && m.cues.length > 1) m.cues.splice(i, 1);
      else if (kind === 2 && m.cues.length > 1) m.cues.push(...m.cues.splice(i, 1));
      else if (kind === 3 && m.cues[i]) m.cues[i].seconds = 1 + rnd(50);
      else m.o['k' + rnd(4)] = rnd(100);
      s.mine = m;
    };
    const catchUp = (s) => {
      const theirs = versions.at(-1);
      s.mine = mergeShow(s.base, s.mine, theirs).show;
      s.base = theirs;
      s.version = versions.length - 1;
    };
    const send = (s) => {
      if (s.version !== versions.length - 1) return catchUp(s);
      const ops = diff(s.base, s.mine);
      if (!ops.length) return;
      versions.push(applyOps(versions.at(-1), ops));
      s.base = s.mine;
      s.version++;
    };
    for (let k = 0; k < 40; k++) (rnd(2) ? act : send)(studios[rnd(3)]);
    for (let k = 0; k < 3; k++) for (const s of studios) (catchUp(s), send(s));
    for (const s of studios) catchUp(s);
    doc = versions.at(-1);
    for (const s of studios) assert.ok(same(s.mine, doc));
  }
});
