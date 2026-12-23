// Copies the show somebody is working on to their account, a few seconds after
// each change, so any browser they sign in with goes on where they stopped.
// The browser's own copy (autosave.js) stays the one that is worked on.
//
// Each copy on the server has a number. This browser remembers the number it
// last agreed on and a digest of that text. When the number moved on and nothing
// was changed here, the newer show is taken over; when both changed, the person
// chooses. Nothing is ever replaced on the server without knowing what was there.

const PAUSE_MS = 3000;
const GAP_MS = 5000;
const BIG_GAP_MS = 30000;
const BIG = 1048576;
const RETRY_MS = 30000;
// Browsers send at most 64 KiB while a page closes.
const LAST_WORD = 60000;

/** A short digest to tell two texts apart. Not for security. */
export function textDigest(text) {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return text.length.toString(36) + '-' + (b >>> 0).toString(36) + '-' + (a >>> 0).toString(36);
}

/**
 * savedText(): the show as this browser has it saved, or null. Not the live one,
 * which a running cue list keeps changing without anybody working on it.
 * open(text): opens a show, true when it did. busy(): true while nothing may be sent.
 * ask(theirs, choose): lets the person pick; choose('mine' | 'theirs'). ask(null) takes the question away.
 * onStatus({ on, at, waiting, error }): for the line in My shows.
 */
export function createWorkSync({
  request,
  key,
  savedText,
  open,
  ask,
  notify = () => {},
  busy = () => false,
  onStatus = () => {},
  storage = globalThis.localStorage,
  now = () => Date.now(),
  later = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
}) {
  const knownKey = key + ':synced',
    offKey = key + ':sync-off';
  let showSize = 0,
    running = false,
    started = false,
    asking = null, // the server's copy the person is asked about
    sending = null,
    timer = 0,
    lastSent = -Infinity,
    error = '',
    at = 0;
  const get = (k) => {
    try {
      return storage.getItem(k);
    } catch {
      return null;
    }
  };
  const known = () => {
    try {
      return JSON.parse(get(knownKey)) || { version: 0, digest: '' };
    } catch {
      return { version: 0, digest: '' };
    }
  };
  function agree(version, digest) {
    try {
      storage.setItem(knownKey, JSON.stringify({ version, digest }));
    } catch {}
  }
  const enabled = () => get(offKey) !== '1';
  const report = () => onStatus({ on: enabled(), at, waiting: Boolean(asking), error });

  function plan(ms) {
    cancel(timer);
    timer = later(() => void send(), ms);
  }
  function changed() {
    if (!running || asking) return;
    const gap = showSize > BIG ? BIG_GAP_MS : GAP_MS;
    plan(Math.max(PAUSE_MS, lastSent + gap - now()));
  }

  function send() {
    return (sending ||= transmit().finally(() => (sending = null)));
  }
  async function transmit() {
    if (!running || asking) return;
    if (busy()) return plan(GAP_MS);
    const text = savedText();
    if (text == null) return;
    const digest = textDigest(text);
    showSize = text.length;
    for (let i = 0; ; i++) {
      const base = known();
      if (digest === base.digest) return;
      lastSent = now();
      try {
        const saved = await request('draft', { show: text, base: base.version, digest });
        agree(saved.version, digest);
        at = saved.updated;
        error = '';
        report();
        if (running && savedText() !== text) changed();
        return;
      } catch (e) {
        if (e.status === 409) {
          const theirs = await request('draft').catch(() => null);
          if (!theirs) return plan(RETRY_MS);
          if (theirs.digest === digest) return agree(theirs.version, digest);
          // Another tab of this browser was first, or the accounts file was started anew.
          if (i < 3 && (known().version === theirs.version || !theirs.version)) {
            if (!theirs.version) agree(0, '');
            continue;
          }
          return question(theirs);
        }
        error = e.message;
        report();
        // Too large or signed out does not get better by itself; the next change tries again.
        if (e.status !== 413 && e.status !== 401 && e.status !== 400) plan(RETRY_MS);
        return;
      }
    }
  }

  function question(theirs) {
    asking = theirs;
    cancel(timer);
    ask(theirs, choose);
    report();
  }
  async function choose(which) {
    const theirs = asking;
    if (!theirs) return;
    if (which === 'theirs') {
      if (!(await take())) return;
    } else {
      asking = null;
      agree(theirs.version, '');
      await send();
    }
    if (!asking) ask(null);
    report();
  }
  /** Opens the server's copy here. */
  async function take() {
    let copy;
    try {
      copy = await request('draft?text=1');
    } catch (e) {
      notify('The show in your account could not be read. ' + e.message);
      return false;
    }
    if (!copy.version || !(await open(copy.show))) return false;
    asking = null;
    agree(copy.version, textDigest(savedText() ?? ''));
    at = copy.updated;
    return copy;
  }

  return {
    changed,
    get enabled() {
      return enabled();
    },
    /** Once the studio has opened its own show. mayOpen: nothing is running that a new show would interrupt. */
    async start({ mayOpen = true } = {}) {
      started = true;
      report();
      if (!enabled() || running) return;
      let theirs;
      try {
        theirs = await request('draft');
      } catch (e) {
        error = e.message;
        running = true;
        report();
        return;
      }
      running = true;
      const mine = savedText(),
        last = known(),
        digest = mine == null ? '' : textDigest(mine);
      if (theirs.version && theirs.digest === digest) agree(theirs.version, digest);
      else if (!theirs.version || theirs.version === last.version) {
        if (!theirs.version) agree(0, '');
        if (mine != null) return send();
      } else if ((mine == null || digest === last.digest) && mayOpen) {
        const copy = await take();
        if (copy) notify('This is “' + (copy.name || 'your show') + '” as you left it' + (copy.device ? ' in ' + copy.device : '') + '.');
        else question(theirs);
      } else question(theirs);
      at = theirs.updated || at;
      report();
    },
    async turn(on) {
      try {
        if (on) storage.removeItem(offKey);
        else storage.setItem(offKey, '1');
      } catch {}
      if (!on) {
        running = false;
        asking = null;
        cancel(timer);
        ask(null);
      } else if (started) await this.start({ mayOpen: false });
      report();
    },
    /** While the page closes: what still fits goes out. */
    goodbye() {
      if (!running || asking || busy()) return;
      const text = savedText();
      if (text == null || text.length > LAST_WORD) return;
      const digest = textDigest(text),
        base = known();
      if (digest === base.digest) return;
      request('draft', { show: text, base: base.version, digest }, { keepalive: true }).catch(() => {});
    },
  };
}
