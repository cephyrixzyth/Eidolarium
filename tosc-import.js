// Reads a TouchOSC (second generation) .tosc layout: zlib-compressed XML. Its
// faders, buttons, radials, XY pads and labels become widgets on the control
// surface grid. Controls whose OSC address Eidolarium knows stay connected; the
// others come in unconnected, to be pointed at something.
import { GRID, MAX_PAGES, MAX_WIDGETS, cleanWidget } from './control-surface.js';

const MAX_XML = 40e6;

export async function inflateTosc(bytes) {
  if (bytes[0] === 0x3c || bytes[0] === 0xef) return new TextDecoder().decode(bytes); // XML saved without compression
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error('This is a layout of the first TouchOSC (Mk1). Open it in the current TouchOSC and save it as .tosc.');
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const decoder = new TextDecoder();
  let xml = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return xml + decoder.decode();
      xml += decoder.decode(value, { stream: true });
      if (xml.length > MAX_XML) throw new RangeError('too large');
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    throw new Error(e instanceof RangeError ? 'The layout is too large.' : 'This is not a TouchOSC .tosc file.');
  }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (s) =>
  s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITIES[e] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
// The small part of XML these files use: elements, attributes, text and CDATA.
export function parseXml(xml) {
  const root = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  const token = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of xml.matchAll(token)) {
    const top = stack.at(-1);
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) {
      if (stack.length < 2 || top.name !== m[2]) throw new Error('The layout is damaged: </' + m[2] + '> closes nothing.');
      stack.pop();
    } else if (m[3]) {
      const node = { name: m[3], attrs: {}, children: [], text: '' };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = unescape(a[2] ?? a[3]);
      top.children.push(node);
      if (!m[5]) stack.push(node);
      if (stack.length > 400) throw new Error('The layout is nested too deeply.');
    } else if (m[6]?.trim()) top.text += unescape(m[6]);
  }
  if (stack.length > 1) throw new Error('The layout is cut short.');
  return root;
}

const child = (node, name) => node?.children.find((c) => c.name === name);
const all = (node, name) => node?.children.filter((c) => c.name === name) || [];
const num = (v, d = 0) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);

function properties(node) {
  const out = {};
  for (const p of all(child(node, 'properties'), 'property')) {
    const key = child(p, 'key')?.text,
      value = child(p, 'value');
    if (!key || !value) continue;
    out[key] = value.children.length ? Object.fromEntries(value.children.map((c) => [c.name, num(c.text)])) : value.text;
  }
  return out;
}
function defaultValue(node, key) {
  const v = all(child(node, 'values'), 'value').find((x) => child(x, 'key')?.text === key);
  return child(v, 'default')?.text ?? '';
}
// The OSC address a control sends to: constants, its name, its parent's name
// and its place among its siblings.
function oscPath(node, ctx) {
  for (const osc of all(child(node, 'messages'), 'osc')) {
    if (child(osc, 'enabled')?.text === '0' || child(osc, 'send')?.text === '0') continue;
    const path = all(child(osc, 'path'), 'partial')
      .map((p) => {
        const type = child(p, 'type')?.text,
          value = child(p, 'value')?.text ?? '';
        if (type === 'PROPERTY') return value === 'parent.name' ? ctx.parent : value === 'name' ? ctx.name : '';
        if (type === 'INDEX') return String(ctx.index);
        return type === 'VALUE' ? '' : value;
      })
      .join('');
    if (path) return path;
  }
  return '';
}

const SHORT = { go: 'nextCue', back: 'prevCue', cut: 'cutCue', tap: 'tap', blackout: 'blackout', play: 'togglePlay', freeze: 'freeze', strobe: 'strobe', autopilot: 'autopilot', fade: 'fadeBlack' };
const DIRECT = { dimmer: 'look.dimmer', crossfader: 'perf.crossfader', speed: 'playback.speed' };
// An Eidolarium OSC address as a surface address, or ''.
export function addressOfOsc(path) {
  const parts = String(path).split('/').filter(Boolean);
  if (!/^(eidolarium|prism)$/.test(parts.shift())) return '';
  const [a, b, c] = parts;
  const n = (x) => (/^\d{1,4}$/.test(x) && Number(x) >= 1 ? Number(x) - 1 : -1);
  if (parts.length === 1) return SHORT[a] ? 'action:' + SHORT[a] : DIRECT[a] ? 'set:' + DIRECT[a] : '';
  if (parts.length === 2) {
    if (a === 'set') return 'set:' + b;
    if (a === 'action') return 'action:' + b;
    if (a === 'scene') return { next: 'action:nextScene', prev: 'action:prevScene', random: 'action:randomScene' }[b] || '';
    if (['macro', 'cue', 'param'].includes(a) && n(b) >= 0) return a + ':' + n(b);
    if (a === 'clip' && b === 'stop') return 'clips:stop';
  }
  if (parts.length === 3) {
    if (a === 'clip' && b === 'column' && n(c) >= 0) return 'column:' + n(c);
    if (a === 'clip' && n(b) >= 0) return 'clip:' + n(b) + ':' + (c === 'stop' ? 'stop' : n(c));
    if (a === 'param' && n(b) >= 0 && /^[xy]$/.test(c)) return 'param:' + n(b) + ':' + c;
  }
  return '';
}

const TYPES = { FADER: 'fader', RADIAL: 'fader', ENCODER: 'fader', BUTTON: 'button', XY: 'xy', RADAR: 'xy', LABEL: 'label', TEXT: 'label' };
const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

/** XML text → { pages, connected, unconnected, skipped }. skipped counts control types left out. */
export function layoutFromXml(xml) {
  const lexml = child(parseXml(xml), 'lexml');
  const root = child(lexml, 'node');
  if (!root) throw new Error('This is not a TouchOSC .tosc file.');
  const report = { pages: [], connected: 0, unconnected: 0, skipped: {} };
  const skip = (type) => (report.skipped[type] = (report.skipped[type] || 0) + 1);

  function collect(node, box, into, parent, index) {
    const props = properties(node);
    const frame = props.frame || {};
    const x = box.x + num(frame.x),
      y = box.y + num(frame.y),
      w = num(frame.w),
      h = num(frame.h);
    if (props.visible === '0') return;
    const type = String(node.attrs.type || '').toUpperCase();
    const kids = all(child(node, 'children'), 'node');
    const name = props.name || '';
    if (['GROUP', 'GRID', 'PAGER'].includes(type)) {
      // A pager inside a page: its first page stands for it.
      const shown = type === 'PAGER' ? kids.slice(0, 1) : kids;
      if (type === 'PAGER' && kids.length > 1) skip('inner page');
      shown.forEach((k, i) => collect(k, { x, y }, into, name, i + 1));
      return;
    }
    if (type === 'BOX') return; // decoration
    if (!TYPES[type]) return skip(type.toLowerCase() || 'unknown');
    const widget = { type: TYPES[type], px: { x, y, w, h }, label: name };
    const c = props.color;
    if (c && num(c.a, 1) > 0) widget.color = '#' + hex2(c.r) + hex2(c.g) + hex2(c.b);
    if (widget.type === 'label') widget.label = defaultValue(node, 'text') || name;
    else {
      const to = addressOfOsc(oscPath(node, { name, parent, index }));
      if (widget.type === 'xy') widget.to = /^param:\d+$/.test(to) ? [to + ':x', to + ':y'] : [to, ''];
      else widget.to = [to];
      if (widget.type === 'fader') widget.across = type === 'FADER' ? num(props.orientation) % 2 === 1 : w > h * 1.5;
      if (widget.type === 'button') widget.mode = num(props.buttonType) > 0 ? 'toggle' : 'press';
    }
    into.push(widget);
  }

  const rootFrame = properties(root).frame || {};
  const kids = all(child(root, 'children'), 'node');
  const pager = kids.find((k) => k.attrs.type === 'PAGER');
  const found = [];
  const add = (name, nodes, box) => {
    const widgets = [];
    nodes.forEach((n, i) => collect(n, { x: 0, y: 0 }, widgets, name, i + 1));
    if (widgets.length) found.push({ name, box, widgets });
  };
  if (pager) {
    const f = properties(pager).frame || rootFrame;
    all(child(pager, 'children'), 'node').forEach((page, i) => {
      const p = properties(page);
      add(p.tabLabel || p.name || 'Page ' + (i + 1), all(child(page, 'children'), 'node'), p.frame || f);
    });
    add('Around the pages', kids.filter((k) => k !== pager), rootFrame);
  } else add(properties(root).name || 'TouchOSC', kids, rootFrame);

  for (const { name, box, widgets } of found.slice(0, MAX_PAGES)) {
    const W = num(box.w) || Math.max(...widgets.map((w) => w.px.x + w.px.w), 1),
      H = num(box.h) || Math.max(...widgets.map((w) => w.px.y + w.px.h), 1);
    const page = { name: name.slice(0, 40), columns: GRID.columns, rows: Math.min(48, Math.max(6, Math.round((GRID.columns * H) / W))), widgets: [] };
    if (page.rows < 12 || widgets.length > 30) {
      page.columns *= 2;
      page.rows = Math.min(64, page.rows * 2);
    }
    for (const { px, ...w } of widgets.slice(0, MAX_WIDGETS)) {
      const at = (v, size, cells) => Math.round((v / size) * cells);
      const x = at(px.x, W, page.columns),
        y = at(px.y, H, page.rows);
      const clean = cleanWidget({ ...w, x, y, w: Math.max(1, at(px.x + px.w, W, page.columns) - x), h: Math.max(1, at(px.y + px.h, H, page.rows) - y) }, page);
      page.widgets.push(clean);
      if (clean.to) report[clean.to.some(Boolean) ? 'connected' : 'unconnected']++;
    }
    if (widgets.length > MAX_WIDGETS) report.skipped['more than ' + MAX_WIDGETS + ' on a page'] = widgets.length - MAX_WIDGETS;
    report.pages.push(page);
  }
  if (!report.pages.length) throw new Error('The layout has no faders, buttons, XY pads or labels to bring in.');
  return report;
}

export const importTosc = async (bytes) => layoutFromXml(await inflateTosc(bytes));

export function toscSummary(r) {
  const n = r.connected + r.unconnected;
  const parts = [n + (n === 1 ? ' control' : ' controls') + ' on ' + r.pages.length + (r.pages.length === 1 ? ' page' : ' pages')];
  if (r.unconnected) parts.push(r.unconnected + ' to connect: choose Edit and pick what each one moves');
  const left = Object.entries(r.skipped).map(([k, c]) => c + ' × ' + k);
  if (left.length) parts.push('left out: ' + left.join(', '));
  return parts.join('; ') + '.';
}
