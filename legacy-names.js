// Names from before the app was called Eidolarium (it was Prism Stage).
//
// Everything new uses the Eidolarium names. This module is the one place in the
// studio that still knows the old ones, so shows, settings, clips and shaders
// made before the rename keep working. Pages import it first: loading it moves
// this browser's saved settings to their new keys.

/** True for the current file format id and for the one used before the rename. */
export const isFormat = (value, current) =>
  value === current || value === current.replace(/^eidolarium/, current === 'eidolarium-artwork' ? 'prism' : 'prism-stage');

export const OLD_PACKAGE_SHOW = 'show.prism.json';
export const OLD_USER_COOKIE = 'prism_user';
export const OLD_MEDIA_DATABASE = 'prism-stage-local-media';
export const OLD_SPRITE_NAME = 'sprites\\prism-sprite.png';
export const OLD_OSC_ROOT = '/prism/';

const KEYS = [
  [/^prism-stage([.-])/, 'eidolarium$1'],
  [/^prism-remote-/, 'eidolarium-remote-'],
];
/** The current name of a browser storage key, or null when it is not an old one. */
export function newStorageKey(key) {
  for (const [old, now] of KEYS) if (old.test(key)) return key.replace(old, now);
  return null;
}

/**
 * Moves saved values to their new keys. A value already under the new key wins
 * and the old one is left alone. The old copy is removed before the new one is
 * written, because a large show would not fit twice; it goes back on failure.
 */
export function moveStorage(storage) {
  let moved = 0;
  try {
    const old = [];
    for (let i = 0; i < storage.length; i++) if (newStorageKey(storage.key(i))) old.push(storage.key(i));
    for (const key of old) {
      const next = newStorageKey(key);
      const value = storage.getItem(key);
      if (value === null || storage.getItem(next) !== null) continue;
      storage.removeItem(key);
      try {
        storage.setItem(next, value);
        moved++;
      } catch {
        storage.setItem(key, value);
      }
    }
  } catch {}
  return moved;
}

const SHADER_NAMES = ['Audio', 'Controls', 'Beat', 'Spectrum', 'SpectrumHistory', 'Black'];
/** Uniform names that shaders used before the rename. */
export const OLD_SHADER_NAMES = SHADER_NAMES.map((name) => 'prism' + name);
/** GLSL lines that let a shader keep using them. */
export const OLD_SHADER_DEFINES = SHADER_NAMES.map((name) => '#define prism' + name + ' eidolarium' + name + '\n').join('');

/** Renames prism_* attributes in a parsed flame file to eidolarium_*. */
export function renameFlameAttributes(root) {
  for (const node of [root, ...root.querySelectorAll('*')])
    for (const attr of [...node.attributes])
      if (attr.name.startsWith('prism_')) {
        const next = 'eidolarium_' + attr.name.slice(6);
        if (!node.hasAttribute(next)) node.setAttribute(next, attr.value);
        node.removeAttribute(attr.name);
      }
  return root;
}

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const settled = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Storage failed.'));
  });

// Opens the old database only when there is one, without creating it.
function openOldDatabase(factory) {
  return new Promise((resolve) => {
    let request;
    try {
      request = factory.open(OLD_MEDIA_DATABASE);
    } catch {
      return resolve(null);
    }
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = (event) => {
      event.preventDefault?.();
      resolve(null);
    };
  });
}

/**
 * Moves local clips and show snapshots from the old database into `db`, one at a
 * time: a record is deleted from the old database only after its copy is saved,
 * so an interruption loses nothing and the next load carries on. Two tabs can do
 * this at once. Returns a reader for clips that could not be moved (a full
 * disk), or null when everything is across.
 */
export async function moveMedia(db, factory = globalThis.indexedDB) {
  const old = await openOldDatabase(factory);
  if (!old) return null;
  let left = 0;
  for (const name of ['snapshots', 'clips']) {
    if (!old.objectStoreNames.contains(name)) continue;
    const keys = await done(old.transaction(name).objectStore(name).getAllKeys()).catch(() => []);
    for (const key of keys) {
      try {
        const value = await done(old.transaction(name).objectStore(name).get(key));
        if (value === undefined) continue; // Another tab moved it.
        const target = db.transaction(name, 'readwrite');
        const store = target.objectStore(name);
        const saved = settled(target);
        store.count(key).onsuccess = (event) => {
          if (!event.target.result) name === 'clips' ? store.put(value) : store.put(value, key);
        };
        await saved;
        const clear = old.transaction(name, 'readwrite');
        clear.objectStore(name).delete(key);
        await settled(clear);
      } catch {
        left++;
      }
    }
  }
  if (!left) {
    old.close();
    return null;
  }
  old.onversionchange = () => old.close();
  return (hash) => done(old.transaction('clips').objectStore('clips').get(hash)).catch(() => undefined);
}

for (const name of ['localStorage', 'sessionStorage']) {
  try {
    if (globalThis.document && globalThis[name]) moveStorage(globalThis[name]);
  } catch {}
}
