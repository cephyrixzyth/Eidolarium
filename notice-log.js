// A short history of studio notices. The studio has one notice line and a
// newer message replaces an older one at once, so "Local storage is full" or a
// lights error could vanish before anyone read it. The log keeps the latest
// messages, newest first, and counts the ones not yet looked at.
export const NOTICE_LIMIT = 50;
// The same message again within this many milliseconds is counted on the
// existing entry instead of filling the list.
export const REPEAT_MS = 15000;

export function createNoticeLog({ limit = NOTICE_LIMIT, now = () => Date.now() } = {}) {
  let entries = [],
    unread = 0;
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn());
  return {
    add(message) {
      const text = String(message ?? '').replace(/\s+/g, ' ').trim();
      if (!text) return null;
      const at = now();
      const top = entries[0];
      let entry;
      if (top && top.message === text && at - top.at < REPEAT_MS) {
        top.count += 1;
        top.at = at;
        entry = top;
        if (!top.unread) {
          top.unread = true;
          unread += 1;
        }
      } else {
        entry = { message: text, at, count: 1, unread: true };
        entries.unshift(entry);
        unread += 1;
        if (entries.length > limit) {
          const dropped = entries.splice(limit);
          unread -= dropped.filter((e) => e.unread).length;
        }
      }
      emit();
      return { ...entry };
    },
    entries: () => entries.map((e) => ({ ...e })),
    get unread() {
      return unread;
    },
    markRead() {
      if (!unread) return;
      entries.forEach((e) => (e.unread = false));
      unread = 0;
      emit();
    },
    clear() {
      entries = [];
      unread = 0;
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

// "14:03:27" in the studio computer's local time.
export function noticeTime(at) {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
}
