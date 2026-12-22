// Writes docs/agent-catalog.json: the actions, controls, OSC addresses, overlay
// fields and shader inputs a program or AI assistant can use, taken from the
// studio's own lists. Run `node tools/build-agent-catalog.mjs` after changing them
// (tests/agent-catalog.test.mjs fails while the file is out of date).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ACTIONS, SECTIONS } from '../settings.js';
import { TARGETS } from '../performance-model.js';
import { REMOTE_BLOCKED } from '../bridge-client.js';
import { PRESETS } from '../synth.js';

export function buildCatalog() {
  return {
    about: 'Made by tools/build-agent-catalog.mjs. See docs/control-bridge.md for how to send these.',
    actions: ACTIONS.filter(([id]) => !REMOTE_BLOCKED.has(id)).map(([id, label]) => ({ id, label, osc: '/eidolarium/action/' + id })),
    controls: TARGETS.map(([id, label, min, max]) => ({ id, label, min, max, osc: '/eidolarium/set/' + id })),
    scenes: PRESETS.map((p) => ({ id: p.id, name: p.name, family: p.family, description: p.description })),
    settings: SECTIONS.flatMap((s) =>
      s.items
        .filter((i) => i.type !== 'key')
        .map((i) => ({ key: i.key, section: s.title, label: i.label, type: i.type, min: i.min, max: i.max, unit: i.unit, options: i.options, default: i.default, help: i.help })),
    ),
  };
}
export const CATALOG = new URL('../docs/agent-catalog.json', import.meta.url);
export const catalogText = () => JSON.stringify(buildCatalog(), null, 1) + '\n';
if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(CATALOG, catalogText());
