import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNoticeLog, noticeTime, REPEAT_MS } from '../notice-log.js';

test('keeps the newest messages first and counts unread ones', () => {
  let clock = 1000;
  const log = createNoticeLog({ limit: 3, now: () => clock });
  for (const m of ['one', 'two', 'three', 'four']) {
    log.add(m);
    clock += REPEAT_MS;
  }
  assert.deepEqual(log.entries().map((e) => e.message), ['four', 'three', 'two']);
  assert.equal(log.unread, 3, 'a message pushed off the end is no longer unread');
  log.markRead();
  assert.equal(log.unread, 0);
  assert.equal(log.add('  '), null, 'blank messages are ignored');
});

test('a quick repeat is counted on the same entry', () => {
  let clock = 0;
  const log = createNoticeLog({ now: () => clock });
  log.add('Lights: could not send universe 1.');
  log.markRead();
  clock += 2000;
  log.add('Lights:  could not send universe 1.');
  const [entry] = log.entries();
  assert.equal(log.entries().length, 1);
  assert.equal(entry.count, 2);
  assert.equal(entry.at, 2000);
  assert.equal(log.unread, 1, 'a repeat after reading is new again');
  clock += REPEAT_MS;
  log.add('Lights: could not send universe 1.');
  assert.equal(log.entries().length, 2, 'a much later repeat is its own entry');
});

test('subscribers hear changes and clear empties the list', () => {
  const log = createNoticeLog();
  let calls = 0;
  log.subscribe(() => calls++);
  log.add('a');
  log.clear();
  assert.equal(calls, 2);
  assert.deepEqual(log.entries(), []);
  assert.equal(log.unread, 0);
});

test('times read as local hours, minutes and seconds', () => {
  assert.equal(noticeTime(new Date(2026, 11, 16, 9, 5, 7).getTime()), '09:05:07');
});
