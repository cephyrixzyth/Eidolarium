import test from 'node:test';
import assert from 'node:assert/strict';
import { toJsonLines, fromJsonLines, lineText, createActionLog, MAX_ENTRIES } from '../action-log.js';

test('JSON lines round-trip and reject non-actions', () => {
  const list = [
    { t: 1000, do: 'click', id: 'cue-next', label: 'Go' },
    { t: 2500, do: 'set', id: 'macro-1', value: '0.5', label: 'Macro 1' },
  ];
  const text = toJsonLines(list);
  assert.equal(text.split('\n').length, 3);
  assert.deepEqual(fromJsonLines(text), list);
  assert.throws(() => fromJsonLines('{"t":1,"do":"eval","id":"x"}'), /not an action/);
  assert.throws(() => fromJsonLines('{"t":1,"do":"click","id":"a b"}'), /not an action/);
  assert.throws(() => fromJsonLines('nope'), /not valid JSON/);
  assert.equal(lineText(list[1], 1000), '00:01.5  set   Macro 1 = 0.5');
  assert.equal(lineText(list[0], 1000), '00:00.0  press Go');
});

function fakeDoc() {
  const handlers = {},
    els = new Map();
  const make = (id, extra = {}) => {
    const el = {
      id,
      value: '',
      type: 'range',
      clicks: 0,
      events: [],
      matches: () => false,
      closest: () => null,
      click() {
        this.clicks++;
      },
      dispatchEvent(e) {
        this.events.push(e.type);
      },
      ...extra,
    };
    els.set(id, el);
    return el;
  };
  return {
    doc: { addEventListener: (type, fn) => (handlers[type] = fn), getElementById: (id) => els.get(id) || null },
    handlers,
    make,
  };
}

test('replay presses and sets with scaled timing and reports missing ids', async () => {
  globalThis.Event ??= class { constructor(type) { this.type = type; } };
  const { doc, make } = fakeDoc();
  const go = make('cue-next'),
    knob = make('macro-1');
  const log = createActionLog({ doc, storage: null });
  const waits = [];
  const result = await log.replay(
    [
      { t: 0, do: 'click', id: 'cue-next' },
      { t: 4000, do: 'set', id: 'macro-1', value: '0.7' },
      { t: 5000, do: 'click', id: 'gone' },
    ],
    { speed: 2, wait: async (ms) => waits.push(ms) },
  );
  assert.equal(go.clicks, 1);
  assert.equal(knob.value, '0.7');
  assert.deepEqual(knob.events, ['input', 'change']);
  assert.deepEqual(waits, [2000, 500]);
  assert.deepEqual(result, { done: true, missing: ['gone'] });
});

test('only trusted presses and changes are logged; a drag is one line', () => {
  const { doc, handlers, make } = fakeDoc();
  let t = 0;
  const log = createActionLog({ doc, storage: null, now: () => t });
  const btn = make('blackout', { matches: () => false, closest: (s) => (s.startsWith('button') ? btn : null), getAttribute: () => 'Blackout', textContent: '' });
  handlers.click({ isTrusted: false, target: btn });
  handlers.click({ isTrusted: true, target: btn });
  const knob = make('macro-2', { matches: (s) => s === 'input, select', getAttribute: () => null, title: 'Macro 2', textContent: '' });
  for (const v of ['0.1', '0.2', '0.3']) {
    t += 200;
    knob.value = v;
    handlers.change({ isTrusted: true, target: knob });
  }
  const e = log.entries();
  assert.equal(e.length, 2);
  assert.deepEqual([e[0].do, e[0].id, e[0].label], ['click', 'blackout', 'Blackout']);
  assert.deepEqual([e[1].do, e[1].value], ['set', '0.3']);
  for (let i = 0; i < MAX_ENTRIES + 5; i++) handlers.click({ isTrusted: true, target: btn });
  assert.equal(log.entries().length, MAX_ENTRIES);
});
