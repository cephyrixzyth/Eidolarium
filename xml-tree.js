// The part of XML that office, song and subtitle files use, as a tree that keeps the
// order of text and elements. Names lose their prefix: <a:t> is "t".

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export const unescapeXml = (s) =>
  s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w+);/gi, (all, e) => {
    if (e[0] !== '#') return ENTITIES[e] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
  });
const local = (name) => name.slice(name.indexOf(':') + 1);
const DEEPEST = 300;

/** { name, attrs, nodes } where nodes holds strings and elements. A cut or untidy file gives what could be read. */
export function xmlTree(source) {
  const root = { name: '', attrs: {}, nodes: [] },
    open = [root];
  const token = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of String(source).matchAll(token)) {
    const top = open.at(-1);
    if (m[1] !== undefined) top.nodes.push(m[1]);
    else if (m[2]) {
      const at = open.findLastIndex((n) => n.name === local(m[2]));
      if (at > 0) open.length = at;
    } else if (m[3]) {
      const node = { name: local(m[3]), attrs: {}, nodes: [] };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        node.attrs[a[1]] = unescapeXml(a[2] ?? a[3]);
        node.attrs[local(a[1])] ??= node.attrs[a[1]];
      }
      top.nodes.push(node);
      if (!m[5]) open.push(node);
      if (open.length > DEEPEST) throw new Error('This file is nested too deeply.');
    } else if (m[6] !== undefined) top.nodes.push(unescapeXml(m[6]));
  }
  return root;
}
/** The first child at the end of a path of names, or undefined. */
export const child = (node, ...path) => path.reduce((n, name) => n?.nodes.find((c) => c.name === name), node);
export const children = (node, name) => node?.nodes.filter((c) => c.name && (!name || c.name === name)) || [];
/** Every element of that name below a node, in order. */
export function within(node, name, out = []) {
  for (const c of node?.nodes || []) {
    if (!c.name) continue;
    if (c.name === name) out.push(c);
    within(c, name, out);
  }
  return out;
}
export const textOf = (node) => (typeof node === 'string' ? node : (node?.nodes || []).map(textOf).join(''));

/** Text of a file, whatever wrote it: UTF-8, UTF-16 with its mark, or older Windows letters. */
export function decodeText(bytes) {
  const b = new Uint8Array(bytes);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}
