// A polite live region for screen readers: Go, Take, Blackout and clip
// launches are spoken without moving focus. Repeated text is still announced.
let region = null;
let timer = 0;

export function announce(text, doc = globalThis.document) {
  if (!doc || !text) return;
  if (!region || !region.isConnected) {
    region = doc.getElementById('live-announce');
    if (!region) {
      region = doc.createElement('div');
      region.id = 'live-announce';
      region.className = 'sr-only';
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'true');
      doc.body.append(region);
    }
  }
  // Clearing first makes the same message announce again.
  region.textContent = '';
  clearTimeout(timer);
  timer = setTimeout(() => (region.textContent = text), 60);
}
