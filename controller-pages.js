// Controller pages: the same knobs and pads drive another set of controls on
// each page. A mapping belongs to one page or to all of them, and a page can
// come up by itself when a page of the studio opens. Mappings on a clip layer
// can follow the layer that is chosen. No DOM here so it can be unit tested.
export const PAGE_LIMIT = 8;
export const OPENS_WITH = [
  ['', 'Only by hand'],
  ['stage', 'Live stage'],
  ['presets', 'Preset library'],
  ['workshop', 'Scene workshop'],
  ['editor', 'Preset editor'],
  ['cues', 'Cue list'],
  ['mapping', 'Projection'],
  ['venue', 'Plan'],
  ['settings', 'Settings'],
];
const known = (id) => OPENS_WITH.some(([k]) => k === id);

export function cleanPages(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, PAGE_LIMIT).map((p, i) => ({
    name: (typeof p?.name === 'string' && p.name.trim().slice(0, 24)) || 'Page ' + (i + 1),
    with: known(p?.with) ? p.with : '',
  }));
}
/** The page number (from 1) of a stored mapping, or 0 for every page. */
export const cleanPage = (page, count) => (Number.isInteger(page) && page >= 1 && page <= count ? page : 0);

/** The mappings of a source that count on this page: the page's own ones, else those of every page. */
export function onPage(bindings, page) {
  const own = new Set(bindings.filter((b) => b.page && b.page === page).map((b) => b.source));
  return bindings.filter((b) => (b.page ? b.page === page : !own.has(b.source) || !/^(cc|note|key):/.test(b.source)));
}
/** Without page n: its mappings go, and later pages move down. */
export function withoutPage(pages, bindings, n) {
  return {
    pages: pages.filter((_, i) => i !== n - 1),
    bindings: bindings.filter((b) => b.page !== n).map((b) => (b.page > n ? { ...b, page: b.page - 1 } : b)),
  };
}
/** The page that comes up with a page of the studio, or 0. A page that already belongs to it stays. */
export function pageFor(pages, tab, now) {
  if (!tab || pages[now - 1]?.with === tab) return 0;
  return pages.findIndex((p) => p.with === tab) + 1;
}

const LAYER = /^(clip-(?:opacity|blend|stop|layer-edit)-|clip-(?=\d+-\d+$))(\d+)(-\d+)?$/;
/** Whether this control belongs to one clip layer, so a mapping on it can follow the chosen layer. */
export const canFollow = (target) => LAYER.test(target);
/** The same control on another layer (counted from 1). */
export const onLayer = (target, layer) => target.replace(LAYER, (_, kind, n, rest = '') => kind + layer + rest);
