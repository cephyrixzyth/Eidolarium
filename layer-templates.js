// Layer templates: save one workshop layer (engine settings, compositing and
// animation) and add it to any other composition later. Kept in this browser.
// Pure helpers so the rules are unit tested in Node.

export const TEMPLATE_LIMIT = 40;
// Templates holding embedded images can be large; keep each to what localStorage handles well.
export const TEMPLATE_MAX_BYTES = 400_000;
const KEY = 'prism-stage.layer-templates.v1';

export function saveTemplate(list, name, layer) {
  const clean = String(name || '').trim().slice(0, 64) || layer?.name || 'Layer template';
  const copy = structuredClone(layer);
  delete copy.id;
  const size = new Blob([JSON.stringify(copy)]).size;
  if (size > TEMPLATE_MAX_BYTES)
    throw new Error('This layer is too large to keep as a template (' + Math.round(size / 1000) + ' KB). Export the artwork instead.');
  return [{ name: clean, engine: copy.engine || '', layer: copy }, ...list.filter((t) => t.name !== clean)].slice(0, TEMPLATE_LIMIT);
}

// A fresh layer from a template, with its own id and the name of the template.
export function layerFromTemplate(template, id) {
  const layer = structuredClone(template.layer);
  layer.id = id;
  layer.name = String(template.name).slice(0, 96);
  return layer;
}

export function readTemplates(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(KEY) || '[]');
    return Array.isArray(list)
      ? list.filter((t) => t && typeof t.name === 'string' && t.layer && typeof t.layer === 'object').slice(0, TEMPLATE_LIMIT)
      : [];
  } catch {
    return [];
  }
}
export function writeTemplates(list, storage = globalThis.localStorage) {
  storage.setItem(KEY, JSON.stringify(list));
}
