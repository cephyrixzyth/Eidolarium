import test from 'node:test';
import assert from 'node:assert/strict';
import { createMovement } from '../body-movement.js';

// A standing person in a 16:9 picture, moved by a function of time.
function person({ lw = [0.57, 0.6], rw = [0.43, 0.6], la = [0.53, 0.95], ra = [0.47, 0.95], lift = 0, sink = 0 } = {}) {
  const l = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  const put = (i, [x, y]) => (l[i] = { x, y: y - lift, visibility: 0.9 });
  put(0, [0.5, 0.2 + sink]);
  put(11, [0.55, 0.33 + sink]);
  put(12, [0.45, 0.33 + sink]);
  put(15, [lw[0], lw[1] + sink]);
  put(16, [rw[0], rw[1] + sink]);
  put(23, [0.53, 0.6 + sink]);
  put(24, [0.47, 0.6 + sink]);
  put(27, la);
  put(28, ra);
  return l;
}
function play(at, seconds = 3, rate = 24) {
  const m = createMovement();
  const all = [];
  for (let i = 0; i <= seconds * rate; i++) all.push(m.update(person(at(i / rate)), i / rate));
  return all;
}
const last = (all) => all[all.length - 1];

test('a slow wave of the arms is smooth and a shaking arm is not', () => {
  const wave = (hz, size) => (t) => ({ lw: [0.62 + size * Math.sin(t * hz * 2 * Math.PI), 0.5], rw: [0.38 - size * Math.sin(t * hz * 2 * Math.PI), 0.5] });
  const slow = last(play(wave(0.4, 0.12))),
    shake = last(play(wave(4, 0.05)));
  assert.ok(slow.smooth > 0.8, 'slow ' + slow.smooth);
  assert.ok(shake.smooth < 0.35, 'shake ' + shake.smooth);
  assert.ok(slow.sudden < 0.15);
});

test('a burst after standing still is sudden, once', () => {
  const all = play((t) => ({ lw: [0.57 + 0.25 * Math.min(1, Math.max(0, (t - 1.5) / 0.15)), 0.6 - 0.3 * Math.min(1, Math.max(0, (t - 1.5) / 0.15))] }));
  assert.ok(all[30].sudden < 0.05);
  assert.ok(Math.max(...all.map((v) => v.sudden)) > 0.7);
  assert.ok(last(all).sudden < 0.1);
});

test('stretched is open, folded is not', () => {
  const wide = last(play(() => ({ lw: [0.78, 0.3], rw: [0.22, 0.3], la: [0.62, 0.95], ra: [0.38, 0.95] })));
  const folded = last(play(() => ({ lw: [0.48, 0.45], rw: [0.52, 0.45] })));
  assert.ok(wide.open > 0.8, String(wide.open));
  assert.ok(folded.open < 0.1, String(folded.open));
});

test('stamping and a low stance are heavy, floating up is not', () => {
  // Up slowly, down fast.
  const stamp = (t) => { const c = (t % 0.8) / 0.8; const y = c < 0.75 ? c / 0.75 : 1 - (c - 0.75) / 0.25; return { lw: [0.6, 0.6 - 0.25 * y], rw: [0.4, 0.6 - 0.25 * y], la: [0.53, 0.95 - 0.1 * y] }; };
  const float = (t) => { const c = 1 - (t % 0.8) / 0.8; const y = c < 0.75 ? c / 0.75 : 1 - (c - 0.75) / 0.25; return { lw: [0.6, 0.6 - 0.25 * y], rw: [0.4, 0.6 - 0.25 * y], la: [0.53, 0.95 - 0.1 * y] }; };
  const average = (all) => all.slice(24).reduce((a, v) => a + v.heavy, 0) / (all.length - 24);
  const heavy = average(play(stamp, 5)),
    light = average(play(float, 5));
  assert.ok(heavy > light * 2 && heavy > 0.4, heavy + ' against ' + light);
  const crouch = last(play((t) => ({ sink: t > 1.5 ? 0.14 : 0 })));
  assert.ok(crouch.heavy > 0.4, String(crouch.heavy));
  assert.ok(last(play(() => ({}))).heavy < 0.05);
});

test('a straight reach is direct, a circling hand is not, and matching arms are even', () => {
  const reach = play((t) => ({ lw: [0.55 + 0.1 * t, 0.6 - 0.1 * t] }), 3);
  const circle = play((t) => ({ lw: [0.62 + 0.05 * Math.cos(t * 12), 0.5 + 0.09 * Math.sin(t * 12)] }), 3);
  assert.ok(last(reach).direct > 0.8, String(last(reach).direct));
  assert.ok(last(circle).direct < 0.4, String(last(circle).direct));
  const even = last(play(() => ({ lw: [0.7, 0.3], rw: [0.3, 0.3] }))),
    odd = last(play(() => ({ lw: [0.7, 0.2], rw: [0.43, 0.6] })));
  assert.ok(even.even > 0.9 && odd.even < 0.2, even.even + ' ' + odd.even);
});

test('a jump is told once, and standing still is counted', () => {
  const all = play((t) => ({ lift: t > 1.5 && t < 2 ? 0.16 * Math.sin(((t - 1.5) / 0.5) * Math.PI) : 0 }), 4);
  assert.equal(all.filter((v) => v?.jumped).length, 1);
  assert.ok(last(all).still > 1.2, String(last(all).still));
});

test('the distance to the camera changes nothing, and gaps start again', () => {
  const near = play((t) => ({ lw: [0.7 + 0.05 * Math.sin(t * 5), 0.4] }));
  const m = createMovement();
  let far;
  for (let i = 0; i <= 72; i++) far = m.update(person({ lw: [0.7 + 0.05 * Math.sin((i / 24) * 5), 0.4] }).map((p) => ({ x: 0.5 + (p.x - 0.5) * 0.4, y: 0.5 + (p.y - 0.5) * 0.4, visibility: 0.9 })), i / 24);
  for (const key of ['smooth', 'open', 'direct', 'even']) assert.ok(Math.abs(far[key] - last(near)[key]) < 0.1, key + ' ' + far[key] + ' ' + last(near)[key]);
  assert.equal(m.update(null, 4), null);
  assert.equal(m.update(person(), 3), null, 'a frame seen twice');
  assert.equal(m.update(person(), 9).sudden, 0);
});
