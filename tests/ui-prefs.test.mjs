import test from 'node:test';
import assert from 'node:assert/strict';
import { coerce, defaults, sanitize } from '../settings.js';
import {
  changedKeys,
  resolveMotion,
  resolveContrast,
  powerPreference,
  preferWebGpuPower,
  titleText,
  createTitleStatus,
  createProfiles,
  cleanProfileName,
  MAX_PROFILES,
  createUiPrefs,
} from '../ui-prefs.js';
import { ADVANCED_SECTIONS, SECTIONS } from '../settings.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

test('old true/false reduce-motion values become the new choices', () => {
  assert.equal(coerce('ui.reduceMotion', true), 'on');
  assert.equal(coerce('ui.reduceMotion', false), 'auto');
  assert.equal(coerce('ui.reduceMotion', 'off'), 'off');
  assert.equal(sanitize({ 'ui.reduceMotion': true })['ui.reduceMotion'], 'on');
});

test('motion and contrast follow the computer only on auto', () => {
  assert.equal(resolveMotion('auto', true), true);
  assert.equal(resolveMotion('auto', false), false);
  assert.equal(resolveMotion('off', true), false);
  assert.equal(resolveMotion('on', false), true);
  assert.equal(resolveContrast('auto', true, false), 'high');
  assert.equal(resolveContrast('auto', false, true), 'high');
  assert.equal(resolveContrast('auto', false, false), 'normal');
  assert.equal(resolveContrast('normal', true, true), 'normal');
  assert.equal(resolveContrast('high', false, false), 'high');
});

test('changed keys list only settings that differ from defaults', () => {
  const v = defaults();
  assert.deepEqual(changedKeys(v), []);
  v['ui.scale'] = 1.25;
  v['startup.lastPage'] = 'mapping';
  assert.deepEqual(changedKeys(v), ['ui.scale']);
});

test('Defaults section values are clamped and checked', () => {
  assert.equal(coerce('defaults.cueSeconds', 0), 1);
  assert.equal(coerce('defaults.clipFit', 'fit'), 'fit');
  assert.equal(coerce('defaults.clipFit', 'zoom'), undefined);
  assert.equal(defaults()['xfade.seconds'], 3);
});

test('graphics chip preference reaches WebGPU adapters', async () => {
  assert.equal(powerPreference({ 'output.gpu': 'default' }), null);
  assert.equal(powerPreference({ 'output.gpu': 'low-power' }), 'low-power');
  const seen = [];
  const gpu = { requestAdapter: async (o) => seen.push(o) };
  preferWebGpuPower('high-performance', gpu);
  preferWebGpuPower('low-power', gpu);
  await gpu.requestAdapter();
  await gpu.requestAdapter({ powerPreference: 'low-power' });
  assert.deepEqual(seen, [{ powerPreference: 'high-performance' }, { powerPreference: 'low-power' }]);
});

test('tab title shows save status', () => {
  assert.equal(titleText('Gig', 'saved'), 'Gig · Prism Stage');
  assert.equal(titleText('Gig', 'pending'), '\u2022 Gig · Prism Stage');
  assert.equal(titleText('', 'saving'), 'Saving\u2026 Studio session · Prism Stage');
  assert.match(titleText('Gig', 'failed'), /^\u26a0 Not saved/);
  const doc = { title: '' };
  let on = true;
  const t = createTitleStatus({ name: () => 'Gig', enabled: () => on, doc });
  t.set('pending');
  assert.equal(doc.title, '\u2022 Gig · Prism Stage');
  on = false;
  t.sync();
  assert.equal(doc.title, 'Prism Stage');
});

test('profiles keep only changed keys and come back whole', () => {
  const p = createProfiles(memory());
  const v = { ...defaults(), 'ui.scale': 1.5, 'ui.accent': '#112233' };
  assert.equal(p.save('  Club\u0007 rig ', v), 'Club rig');
  assert.deepEqual(p.names(), ['Club rig']);
  const back = p.get('Club rig');
  assert.equal(back['ui.scale'], 1.5);
  assert.equal(back['ui.accent'], '#112233');
  assert.equal(back['ui.showFps'], defaults()['ui.showFps']);
  assert.throws(() => p.save('   ', v), /name/);
  p.remove('Club rig');
  assert.deepEqual(p.names(), []);
  assert.equal(p.get('Club rig'), null);
  assert.equal(cleanProfileName('x'.repeat(60)).length, 40);
});

test('profiles stop at the limit and survive bad storage', () => {
  const store = memory();
  const p = createProfiles(store);
  for (let i = 0; i < MAX_PROFILES; i++) p.save('P' + i, defaults());
  assert.throws(() => p.save('one more', defaults()), /Delete one/);
  p.save('P0', defaults());
  store.setItem('prism-stage.settings-profiles.v1', '[not json');
  assert.deepEqual(createProfiles(store).names(), []);
});

test('simple view sets a class on the page and names only real sections', () => {
  const classes = new Set();
  const root = { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) }, style: {}, dataset: {} };
  let values = { ...defaults(), 'ui.depth': 'simple' };
  let listener = null;
  const settings = { values: () => values, subscribe: (fn) => (listener = fn) };
  createUiPrefs(settings, root);
  assert.equal(classes.has('simple-ui'), true);
  values = { ...values, 'ui.depth': 'full' };
  listener(['ui.depth']);
  assert.equal(classes.has('simple-ui'), false);
  assert.equal(sanitize({ 'ui.depth': 'weird' })['ui.depth'], 'full');
  const ids = SECTIONS.map((s) => s.id);
  for (const id of ADVANCED_SECTIONS) assert.ok(ids.includes(id), id);
  assert.ok(!ADVANCED_SECTIONS.includes('interface'), 'the View setting stays reachable');
});
