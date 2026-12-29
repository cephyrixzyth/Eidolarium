// Keeping a show running: graphics that recover after the GPU drops them, a
// safe start after repeated failed starts, a guard before closing a live
// studio and a screen that stays awake while the show plays.

// Each lost WebGL context is rebuilt. Several within a minute lower the output
// resolution one step; past that the studio stops retrying and says so.
export const LOWER_RESOLUTION = { uhd: 'full', full: 'hd', dome4k: 'dome', dual: 'hd' };
export function createContextHealer({ now = () => performance.now(), span = 60000, lowerAfter = 3, giveUpAfter = 6 } = {}) {
  let times = [];
  return {
    lost() {
      const t = now();
      times = times.filter((x) => t - x < span);
      times.push(t);
      if (times.length > giveUpAfter) return 'give-up';
      if (times.length > lowerAfter) return 'lower';
      return 'rebuild';
    },
    get count() {
      return times.length;
    },
    reset() {
      times = [];
    },
  };
}

// Watches a canvas for a lost WebGL context. Cancelling the event lets the
// browser restore the context later; the caller rebuilds the scene instead of
// waiting for that.
export function watchContext(canvas, onLost) {
  if (!canvas?.addEventListener) return () => {};
  const handler = (e) => {
    e.preventDefault();
    onLost(e);
  };
  canvas.addEventListener('webglcontextlost', handler);
  return () => canvas.removeEventListener('webglcontextlost', handler);
}

// Counts starts that never settled. After `limit` in a row the next start is
// safe: the saved show stays stored but is not opened until asked.
export function createBootGuard(storage, { key = 'eidolarium.boot.v1', limit = 3, force = false } = {}) {
  let count = 0;
  try {
    count = Number(storage.getItem(key)) || 0;
  } catch {}
  const safe = force || count >= limit;
  try {
    storage.setItem(key, String(safe ? 0 : count + 1));
  } catch {}
  return {
    safe,
    failedStarts: count,
    // The studio has run long enough to call this start good.
    settled() {
      try {
        storage.setItem(key, '0');
      } catch {}
    },
  };
}

// The close guard asks only when closing would stop something people can see.
export function closeWarning({ enabled, outputs = 0, network = 0, recording = false, unsaved = false }) {
  if (!enabled) return '';
  const parts = [];
  if (outputs) parts.push(outputs + ' output window' + (outputs === 1 ? '' : 's'));
  if (network) parts.push(network + ' network receiver' + (network === 1 ? '' : 's'));
  if (recording) parts.push('a recording');
  if (unsaved) parts.push('unsaved changes');
  return parts.length ? 'Closing the studio stops ' + parts.join(', ') + '.' : '';
}

// Holds a screen wake lock while `wanted()` is true; browsers drop the lock when
// the tab is hidden, so it is asked for again when the tab comes back.
export function createWakeLock({ wakeLock = globalThis.navigator?.wakeLock, doc = globalThis.document } = {}) {
  let lock = null,
    want = false,
    pending = null;
  async function apply() {
    if (!wakeLock) return;
    if (want && !lock && !pending && doc?.visibilityState !== 'hidden') {
      pending = wakeLock
        .request('screen')
        .then((l) => {
          lock = l;
          l.addEventListener?.('release', () => {
            if (lock === l) lock = null;
          });
          if (!want) release();
        })
        .catch(() => {})
        .finally(() => (pending = null));
      await pending;
    } else if (!want) release();
  }
  function release() {
    const l = lock;
    lock = null;
    l?.release?.().catch?.(() => {});
  }
  doc?.addEventListener?.('visibilitychange', () => apply());
  return {
    set(on) {
      want = Boolean(on);
      return apply();
    },
    get held() {
      return Boolean(lock);
    },
    supported: Boolean(wakeLock),
  };
}

// Notes which deck made each canvas, so a lost context is healed only
// when it belongs to the scene on air (an old deck's context being reclaimed
// by the browser needs nothing). Contexts released on purpose through
// WEBGL_lose_context are ignored. `onMissing` hears when a context is refused.
// Returns live(), the number of contexts in use. Chrome keeps 16 for a page and
// its output windows together, and drops the oldest for each one more.
export const GL_CONTEXT_LIMIT = 16;
export function trackGlContexts({ owner, onLost, onMissing = () => {}, power = null, proto = globalThis.HTMLCanvasElement?.prototype }) {
  if (!proto || proto.getContext.eidolariumTracked) return { live: () => 0 };
  let refs = []; // Weak, so a forgotten canvas can still be cleaned up.
  const original = proto.getContext;
  function getContext(type, options) {
    // The graphics-chip setting goes to every new WebGL context.
    if (power && /webgl/.test(type)) options = { ...(options || {}), powerPreference: power };
    const ctx = original.call(this, type, options);
    if (!ctx && /webgl/.test(type)) onMissing(type);
    if (!ctx || this.eidolariumOwner !== undefined) return ctx;
    const canvas = this;
    if (type === '2d') {
      // A reset of the graphics chip also empties the pictures a scene keeps to draw
      // from, such as its sheet of small lights. The browser gives the canvas back blank.
      const by = owner();
      if (!by) return ctx;
      canvas.eidolariumOwner = by;
      canvas.addEventListener('contextrestored', () => onLost(canvas));
      return ctx;
    }
    if (!/webgl/.test(type)) return ctx;
    canvas.eidolariumOwner = owner() || null;
    refs.push(new WeakRef(ctx));
    canvas.addEventListener('webglcontextlost', (e) => {
      if (canvas.eidolariumReleased) return;
      e.preventDefault();
      onLost(canvas);
    });
    const getExtension = ctx.getExtension;
    ctx.getExtension = function (name) {
      const ext = getExtension.call(ctx, name);
      if (ext && /lose_context/i.test(name) && !ext.eidolariumWrapped) {
        const lose = ext.loseContext;
        ext.loseContext = function () {
          canvas.eidolariumReleased = true;
          return lose.call(ext);
        };
        ext.eidolariumWrapped = true;
      }
      return ext;
    };
    return ctx;
  }
  getContext.eidolariumTracked = true;
  proto.getContext = getContext;
  return {
    live() {
      refs = refs.filter((r) => r.deref()?.isContextLost?.() === false);
      return refs.length;
    },
  };
}
