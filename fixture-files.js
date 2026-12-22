// Lights from files: Open Fixture Library (.json), GDTF (.gdtf) and MVR (.mvr)
// fixtures, and the whole patch as a CSV table. Reading is pure except for the
// zip container, which show-package.js opens.
import { ROLES, sanitizeFixtures } from './dmx.js';
import { splitRow } from './marker-import.js';
import { readZip } from './show-package.js';

const channel = (role, value) => (role === 'fixed' ? { role, value: Math.min(255, Math.max(0, Math.round(value || 0))) } : { role });

// ── Open Fixture Library ──
const OFL_COLOUR = { Red: 'red', Green: 'green', Blue: 'blue', White: 'white', 'Warm White': 'white', 'Cold White': 'white', Amber: 'amber', Cyan: 'cyan', Magenta: 'magenta', Yellow: 'yellow' };
function oflRole(def) {
  const caps = def?.capabilities || (def?.capability ? [def.capability] : []);
  const types = new Set(caps.map((c) => c.type));
  const only = (t) => types.has(t);
  if (only('ColorIntensity')) return channel(OFL_COLOUR[caps.find((c) => c.type === 'ColorIntensity').color] || 'fixed', 0);
  if (only('Intensity')) return channel('dimmer');
  if (only('Pan')) return channel('pan');
  if (only('Tilt')) return channel('tilt');
  // A shutter has to be open for any light to come out.
  if (only('ShutterStrobe')) {
    const open = caps.find((c) => c.type === 'ShutterStrobe' && c.shutterEffect === 'Open');
    return channel('fixed', open?.dmxRange?.[0] ?? (def.capability ? 0 : 255));
  }
  return channel('fixed', typeof def?.defaultValue === 'number' ? def.defaultValue : 0);
}
/** [{ name, mode, channels }] for every mode of an Open Fixture Library file. */
export function parseOfl(json) {
  const all = json?.availableChannels;
  if (!all || !Array.isArray(json.modes)) throw new Error('This is not an Open Fixture Library file.');
  const fine = new Map();
  for (const [name, def] of Object.entries(all)) (def.fineChannelAliases || []).forEach((alias, i) => fine.set(alias, { name, first: i === 0 }));
  return json.modes.map((mode) => ({
    name: String(json.name || 'Fixture'),
    mode: String(mode.name || mode.shortName || ''),
    channels: (mode.channels || []).map((key) => {
      if (typeof key !== 'string') return channel('fixed', 0);
      if (all[key]) return oflRole(all[key]);
      const f = fine.get(key);
      const role = f?.first ? oflRole(all[f.name]).role + 'Fine' : '';
      return ROLES.some(([id]) => id === role) ? channel(role) : channel('fixed', 0);
    }),
  }));
}

// ── GDTF ──
const GDTF = {
  Pan: 'pan', Tilt: 'tilt', Dimmer: 'dimmer', ColorAdd_R: 'red', ColorAdd_G: 'green', ColorAdd_B: 'blue', ColorAdd_W: 'white', ColorAdd_WW: 'white', ColorAdd_CW: 'white', ColorAdd_A: 'amber', ColorAdd_RY: 'amber',
  ColorSub_C: 'cyan', ColorSub_M: 'magenta', ColorSub_Y: 'yellow', ColorRGB_Red: 'red', ColorRGB_Green: 'green', ColorRGB_Blue: 'blue',
};
const gdtfByte = (text) => {
  const m = /^(\d+)\/(\d)/.exec(text || '');
  return m ? Math.floor(Number(m[1]) / 256 ** (Number(m[2]) - 1)) & 255 : 0;
};
/** `doc` is the parsed description.xml of a GDTF file. */
export function parseGdtf(doc) {
  const type = doc.querySelector('FixtureType');
  if (!type) throw new Error('This GDTF file has no fixture in it.');
  const modes = [...type.querySelectorAll('DMXModes > DMXMode')].map((mode) => {
    const channels = [];
    for (const c of mode.querySelectorAll('DMXChannels > DMXChannel')) {
      const offsets = (c.getAttribute('Offset') || '').split(',').map(Number).filter((n) => n > 0);
      if (!offsets.length) continue;
      const logical = c.querySelector('LogicalChannel');
      const attribute = logical?.getAttribute('Attribute') || '';
      const role = GDTF[attribute];
      const fn = c.querySelector('ChannelFunction');
      const value = gdtfByte(fn?.getAttribute('Default') || c.getAttribute('Default'));
      const open = [...c.querySelectorAll('ChannelSet')].find((s) => /open/i.test(s.getAttribute('Name') || ''));
      offsets.forEach((n, i) => {
        if (n > 512) return;
        const fineRole = i === 1 && role && ROLES.some(([id]) => id === role + 'Fine') ? role + 'Fine' : '';
        channels[n - 1] = role && !i ? channel(role) : fineRole ? channel(fineRole) : channel('fixed', !i && /^Shutter/.test(attribute) && open ? gdtfByte(open.getAttribute('DMXFrom')) : i ? 0 : value);
      });
    }
    return { name: type.getAttribute('LongName') || type.getAttribute('Name') || 'Fixture', mode: mode.getAttribute('Name') || '', channels: Array.from(channels, (c) => c || channel('fixed', 0)) };
  });
  return modes.filter((m) => m.channels.length);
}
const xml = (text) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The description in this file could not be read.');
  return doc;
};
async function gdtfModes(blob) {
  const entry = (await readZip(blob, { inflate: true })).find((e) => /(^|\/)description\.xml$/i.test(e.name));
  if (!entry) throw new Error('This GDTF file has no description in it.');
  return parseGdtf(xml(await entry.blob.text()));
}

// ── MVR ──
/** The fixtures placed in a rig: [{ name, spec, mode, universe, address, position: [x, y, z] }]. */
export function parseMvr(doc) {
  return [...doc.querySelectorAll('Fixture')].map((f) => {
    const text = (tag) => [...f.children].find((c) => c.tagName === tag)?.textContent.trim() || '';
    const raw = f.querySelector('Addresses > Address')?.textContent.trim() || '1';
    // "3.17" is universe 3, address 17; a plain number counts on through the universes.
    const dotted = /^(\d+)\.(\d+)$/.exec(raw);
    const absolute = Math.max(1, Number(raw) || 1);
    const rows = [...text('Matrix').matchAll(/\{([^}]*)\}/g)].map((m) => m[1].split(',').map(Number));
    return {
      name: f.getAttribute('name') || text('GDTFSpec').replace(/\.gdtf$/i, '') || 'Light',
      spec: text('GDTFSpec').replace(/\.gdtf$/i, ''),
      mode: text('GDTFMode'),
      universe: dotted ? Math.max(0, Number(dotted[1]) - 1) : Math.floor((absolute - 1) / 512),
      address: dotted ? Number(dotted[2]) : ((absolute - 1) % 512) + 1,
      position: rows[3]?.length === 3 && rows[3].every(Number.isFinite) ? rows[3] : [0, 0, 0],
    };
  });
}
// A rig seen from the front: left to right across the picture, height down it.
export function placeRig(rig) {
  const span = (k) => {
    const all = rig.map((f) => f.position[k]);
    return [Math.min(...all), Math.max(...all)];
  };
  const [x0, x1] = span(0),
    [z0, z1] = span(2);
  return rig.map((f) => ({ ...f, x: x1 > x0 ? 0.05 + (0.9 * (f.position[0] - x0)) / (x1 - x0) : 0.5, y: z1 > z0 ? 0.95 - (0.9 * (f.position[2] - z0)) / (z1 - z0) : 0.5 }));
}

/**
 * Reads a fixture file. Returns { modes } to choose from (one fixture), or
 * { fixtures, notes } for a patch or a rig.
 */
export async function readFixtureFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.gdtf')) return { modes: await gdtfModes(file) };
  if (name.endsWith('.mvr')) {
    const entries = await readZip(file, { inflate: true });
    const scene = entries.find((e) => /GeneralSceneDescription\.xml$/i.test(e.name));
    if (!scene) throw new Error('This MVR file has no scene in it.');
    const rig = placeRig(parseMvr(xml(await scene.blob.text())));
    if (!rig.length) throw new Error('This MVR file has no lights in it.');
    const library = new Map(),
      notes = [];
    for (const spec of new Set(rig.map((f) => f.spec))) {
      const entry = entries.find((e) => e.name.toLowerCase().replace(/^.*\//, '') === spec.toLowerCase() + '.gdtf');
      try {
        if (!entry) throw new Error('its GDTF file is not included');
        library.set(spec, await gdtfModes(entry.blob));
      } catch (e) {
        notes.push((spec || 'A light without a type') + ' was added as RGB: ' + e.message);
      }
    }
    return {
      notes,
      fixtures: rig.map((f) => {
        const modes = library.get(f.spec);
        const mode = modes?.find((m) => m.mode === f.mode) || modes?.[0];
        return { name: f.name, type: mode ? 'custom' : 'rgb', universe: f.universe, address: f.address, x: f.x, y: f.y, ...(mode && { channels: mode.channels }) };
      }),
    };
  }
  const text = await file.text();
  if (name.endsWith('.json')) {
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error('This is not an Open Fixture Library file.');
    }
    return { modes: parseOfl(json) };
  }
  return patchFromCsv(text);
}

// ── The patch as a table ──
const COLUMNS = ['name', 'group', 'type', 'universe', 'address', 'count', 'white', 'order', 'layout', 'cols', 'x', 'y', 'x2', 'y2', 'cx', 'cy', 'size', 'gamma', 'maxAmps', 'move', 'panMin', 'panMax', 'tiltMin', 'tiltMax', 'channels'];
const cell = (v) => {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function patchCsv(fixtures) {
  const row = (f) =>
    COLUMNS.map((k) => {
      if (k === 'channels') return (f.channels || []).map((c) => (c.role === 'fixed' ? 'fixed=' + c.value : c.role)).join(' ');
      if (k === 'count') return f.type === 'strip' ? f.count : '';
      if (['x2', 'y2'].includes(k)) return f.type === 'strip' ? Math.round(f[k] * 1e4) / 1e4 : '';
      return typeof f[k] === 'number' ? Math.round(f[k] * 1e4) / 1e4 : f[k];
    }).map(cell).join(',');
  return [COLUMNS.join(','), ...fixtures.map(row)].join('\r\n') + '\r\n';
}
export function patchFromCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = lines[0]?.includes(';') && !lines[0].includes(',') ? ';' : lines[0]?.includes('\t') ? '\t' : ',';
  const head = lines.length ? splitRow(lines[0], sep).map((h) => COLUMNS.find((c) => c.toLowerCase() === h.toLowerCase())) : [];
  if (!head.includes('type') || !head.includes('address')) throw new Error('The table needs at least the columns type, universe and address.');
  const notes = [];
  const raw = lines.slice(1).map((line, n) => {
    const f = {};
    splitRow(line, sep).forEach((v, i) => {
      const k = head[i];
      if (!k || v === '') return;
      if (['name', 'group', 'type', 'order', 'layout', 'move'].includes(k)) f[k] = v;
      else if (k === 'white') f[k] = /^(true|yes|1)$/i.test(v);
      else if (k === 'channels')
        f[k] = v.split(/\s+/).map((c) => {
          const [role, value] = c.split('=');
          return channel(role, Number(value));
        });
      else f[k] = Number(sep === ';' ? v.replace(',', '.') : v);
    });
    if (!sanitizeFixtures([f]).length) notes.push('Row ' + (n + 2) + ' was skipped: "' + (f.type || '') + '" is not a light type.');
    return f;
  });
  return { fixtures: sanitizeFixtures(raw), notes };
}
