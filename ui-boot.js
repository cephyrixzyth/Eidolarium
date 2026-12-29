// Runs before the page is drawn, so a chosen theme or a narrow menu never
// flashes past in the default look. rail.js and ui-prefs.js take over from here.
(() => {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('eidolarium.settings.v1')) || {};
  } catch {}
  const root = document.documentElement;
  if (/^[a-z-]{1,30}$/.test(saved['ui.theme'] || '')) root.dataset.theme = saved['ui.theme'];
  root.dataset.rail = ['icons', 'hidden'].includes(saved['ui.rail']) ? saved['ui.rail'] : 'full';
  root.dataset.labels = ['hover', 'hidden'].includes(saved['ui.labels']) ? saved['ui.labels'] : 'shown';
  root.dataset.spacing = ['compact', 'roomy'].includes(saved['ui.spacing']) ? saved['ui.spacing'] : 'normal';
})();
