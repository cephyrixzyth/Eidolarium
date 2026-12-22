// Media for surfaces that show their own pictures instead of the program: one
// playlist per surface, looping. Videos come from the browser's clip store.
import { getClipRecord, openClip, prepareImage, restoreClipFromAccount } from './media-assets.js';

// Which item of a playlist is up after `seconds`, and when it changes.
export function playlistStep(count, seconds, each, shuffle = false) {
  if (count < 2 || !each) return 0;
  const step = Math.floor(seconds / each);
  if (!shuffle) return step % count;
  // A fixed walk that visits every item once a round, in a new order each round.
  const round = Math.floor(step / count);
  const order = Array.from({ length: count }, (_, i) => i);
  let seed = round * 7919 + 17;
  for (let i = count - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order[step % count];
}

export function createSurfaceMedia({ onError = () => {} } = {}) {
  const open = new Map(); // key -> { element, dispose, used }
  const failed = new Map();
  const started = performance.now();
  async function load(key, item, entry) {
    try {
      if (item.data) {
        entry.element = await prepareImage(item);
        return;
      }
      const record = (await getClipRecord(item.hash)) || (await restoreClipFromAccount(item));
      if (!record?.blob) throw new Error(item.name + ' is not stored in this browser.');
      const clip = openClip(record.blob);
      clip.video.loop = true;
      await clip.ready;
      if (open.get(key) !== entry) return clip.dispose();
      entry.element = clip.video;
      entry.dispose = clip.dispose;
      if (!frozen) clip.video.play().catch(() => {});
    } catch (error) {
      open.delete(key);
      failed.set(key, performance.now());
      onError(error);
    }
  }
  let frozen = false,
    swept = 0;
  return {
    pictureOf(surface) {
      const { items, seconds, shuffle } = surface.source;
      if (!items.length) return null;
      const now = performance.now();
      const i = playlistStep(items.length, (now - started) / 1000, seconds, shuffle);
      const item = items[i],
        key = item.hash || item.data;
      if (now - swept > 2000) {
        swept = now;
        // Media not shown for a while is closed: every open video costs a decoder.
        for (const [k, e] of open)
          if (now - e.used > 5000) {
            e.dispose?.();
            open.delete(k);
          }
      }
      let entry = open.get(key);
      if (!entry) {
        // A missing clip is tried again now and then, not on every frame.
        if (now - (failed.get(key) ?? -Infinity) < 15000) return null;
        open.set(key, (entry = { element: null, used: now }));
        load(key, item, entry);
      }
      entry.used = now;
      return entry.element;
    },
    setFrozen(on) {
      if (frozen === on) return;
      frozen = on;
      for (const { element } of open.values()) if (element?.play) on ? element.pause() : element.play().catch(() => {});
    },
    dispose() {
      for (const e of open.values()) e.dispose?.();
      open.clear();
    },
  };
}
