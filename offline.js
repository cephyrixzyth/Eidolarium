// Settings › Interface › Keep a copy for offline use: sw.js stores each studio
// file as it is used, and hands it out only when the server can't be reached.
export async function setOffline(on, nav = globalThis.navigator, store = globalThis.caches) {
  if (!nav?.serviceWorker) return on ? 'This browser cannot keep an offline copy here. It needs localhost or HTTPS.' : '';
  try {
    if (on) {
      await nav.serviceWorker.register('sw.js');
      return '';
    }
    const reg = await nav.serviceWorker.getRegistration();
    if (reg) await reg.unregister();
    for (const key of (await store?.keys?.()) || []) if (key.startsWith('eidolarium-offline')) await store.delete(key);
    return '';
  } catch (e) {
    return on ? 'The offline copy could not be set up. ' + e.message : '';
  }
}
