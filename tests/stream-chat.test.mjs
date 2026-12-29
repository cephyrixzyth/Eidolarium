import test from 'node:test';
import assert from 'node:assert/strict';
import { readDeed } from '../guests.js';
import { afterWord, createChatLog, createChatRules, drawChat, fillDeed, goodDeed, nameColour, validateChatRules } from '../stream-chat.js';

const msg = (text, more) => ({ id: 'a', from: 'twitch', who: '7', name: 'Ana', text, color: '', crew: false, member: false, age: 0, ...more });

test('the deeds rules and votes share are read', () => {
  assert.deepEqual(readDeed('clip 2 5'), { kind: 'clip', layer: 1, slot: 4 });
  assert.deepEqual(readDeed('mood 2 for 5 s'), { kind: 'mood', name: '2', seconds: 5 });
  assert.deepEqual(readDeed('Mood Deep blue'), { kind: 'mood', name: 'Deep blue' });
  assert.deepEqual(readDeed('do Random scene'), { kind: 'do', name: 'Random scene' });
  assert.deepEqual(readDeed('text Hello all for 8 seconds'), { kind: 'text', name: 'Hello all', seconds: 8 });
  assert.equal(readDeed('clip 0 5'), null);
});
test('rules are cleaned and stay the same', () => {
  const rules = validateChatRules([{ when: 'word', word: ' !look ', does: 'cue 1', who: 'crew' }, { when: 'bits', least: -5, does: 'x' }, { when: 'nonsense' }, null, { when: 'reward', reward: 'ab' }]);
  assert.deepEqual(rules[0], { when: 'word', does: 'cue 1', wait: 10, on: true, word: '!look', who: 'crew' });
  assert.equal(rules[1].least, 0);
  assert.equal(rules[2].when, 'word');
  assert.equal(rules.length, 4);
  assert.deepEqual(validateChatRules(rules), rules);
  assert.deepEqual(validateChatRules('x'), []);
});
test('a word counts only as a whole word at the start', () => {
  assert.equal(afterWord('!Look blue sky', '!look'), 'blue sky');
  assert.equal(afterWord('!look', '!look'), '');
  assert.equal(afterWord('!looking', '!look'), null);
  assert.equal(afterWord('say !look', '!look'), null);
  assert.equal(afterWord('anything', ''), null);
});
test('rules run, rest, and mind who wrote', () => {
  let now = 0;
  const hear = createChatRules({ now: () => now });
  const rules = validateChatRules([
    { when: 'word', word: '!hi', does: 'text {name}: {text} for 5 s', wait: 10 },
    { when: 'bits', least: 100, does: 'mood 1 for 5 s', wait: 0 },
    { when: 'word', word: '!cue', does: 'cue {text}', wait: 0, who: 'crew' },
    { when: 'reward', reward: 'r1', does: 'cue 2', wait: 0 },
    { when: 'money', least: 5, does: 'text {amount} from {name}', wait: 0 },
  ]);
  assert.deepEqual(hear(rules, msg('!hi there')), ['text Ana: there for 5 s']);
  assert.deepEqual(hear(rules, msg('!hi again')), []);
  now = 10_001;
  assert.deepEqual(hear(rules, msg('!hi again', { age: 60 })), []);
  assert.equal(hear(rules, msg('!hi again')).length, 1);
  assert.deepEqual(hear(rules, msg('x', { what: 'bits', amount: 99 })), []);
  assert.deepEqual(hear(rules, msg('x', { what: 'bits', amount: 100 })), ['mood 1 for 5 s']);
  assert.deepEqual(hear(rules, msg('!cue 3')), []);
  assert.deepEqual(hear(rules, msg('!cue 3', { crew: true })), ['cue 3']);
  assert.deepEqual(hear(rules, msg('x', { what: 'reward', reward: 'r2' })), []);
  assert.deepEqual(hear(rules, msg('x', { what: 'reward', reward: 'r1' })), ['cue 2']);
  assert.deepEqual(hear(rules, msg('', { what: 'money', amount: 5, money: '€5.00' })), ['text €5.00 from Ana']);
});
test('the chat never chooses which action runs', () => {
  for (const does of ['{text}', ' {text} 3', 'do {text}', 'DO x {name}']) assert.equal(goodDeed(does), false, does);
  for (const does of ['scene {text}', 'cue {text}', 'text {name}', 'do Random scene']) assert.equal(goodDeed(does), true, does);
  const rules = validateChatRules([{ when: 'word', word: '!x', does: '{text}', wait: 0 }]);
  assert.deepEqual(createChatRules()(rules, msg('!x do Blackout')), []);
  assert.equal(fillDeed('text {text}', msg(''), '{name}'), 'text {name}');
});
test('the log keeps the newest, forgets what was removed and knows the pace', () => {
  let now = 1e6;
  const log = createChatLog({ most: 3, clock: () => now });
  log.add(['1', '2', '3', '4'].map((id) => msg(id, { id })));
  log.drop(['3']);
  assert.deepEqual(log.list.map((m) => m.id), ['2', '4']);
  assert.equal(log.pace(), 24);
  now += 11_000;
  assert.equal(log.pace(), 0);
});
test('the chat is drawn with the name in its own colour, and leaves', () => {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 10 }) : (...a) => calls.push([k, ...a, t.fillStyle])),
    set: (t, k, v) => ((t[k] = v), true),
  });
  const o = { seconds: 10 },
    where = { x: 200, y: 200, w: 300, h: 300, size: 20, color: '#ffffff', font: String };
  const m = { ...msg('hello', { color: '#ffee00' }), at: 1000 };
  assert.equal(drawChat(ctx, o, { ...where, now: 2000, messages: [m] }), true);
  const words = calls.filter(([k]) => k === 'fillText');
  assert.deepEqual([words[0][1], words[0].at(-1)], ['Ana:', '#ffee00']);
  assert.deepEqual([words[1][1], words[1].at(-1)], [' hello', '#ffffff']);
  assert.equal(drawChat(ctx, o, { ...where, now: 12_000, messages: [m] }), false);
  assert.equal(drawChat(ctx, { events: true }, { ...where, now: 2000, messages: [m] }), false);
  assert.notEqual(nameColour(msg('', { color: '#000010' })), '#000010');
});
test('the overlay, the rules and the settings reach where they are needed', async () => {
  const { validateOverlays, defaultOverlay } = await import('../overlays.js');
  const { bridgeConfig } = await import('../bridge-client.js');
  assert.deepEqual(validateOverlays([{ ...defaultOverlay('chat'), seconds: 0, events: true }])[0].seconds, 0);
  assert.deepEqual(bridgeConfig({ 'chat.enabled': true, 'chat.twitch': 'dome', 'chat.say': 'show' }).chat, { enabled: true, twitch: 'dome', youtube: '', key: '', every: 8, vote: true, say: 'show', songs: false });
});
