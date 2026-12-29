// Presentations (.pptx, .ppsx, .potx) read into plain lists of what is on each slide, with
// the colours, letters and places a slide takes from its layout, its master and the theme.
// slides-draw.js paints them. Pure and unit tested.
import { child, children, decodeText, textOf, within, xmlTree } from './xml-tree.js';

export const MAX_SLIDES = 500;
const num = (v, d = 0) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const EMU = 12700; // in a point
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ── Colours ──
const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080', cyan: '00FFFF', magenta: 'FF00FF', ltGray: 'D3D3D3', lightGray: 'D3D3D3', dkGray: 'A9A9A9', darkGray: 'A9A9A9', navy: '000080', teal: '008080', maroon: '800000', silver: 'C0C0C0', lime: '00FF00', brown: 'A52A2A', pink: 'FFC0CB', gold: 'FFD700' };
const rgbOf = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
function hsl([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl([h, s, l]) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  gamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** The CSS colour of an element that holds one, such as <solidFill>, or null. */
function colour(holder, look, phClr = null) {
  const c = children(holder).find((n) => /^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/.test(n.name));
  if (!c) return null;
  let rgb;
  if (c.name === 'srgbClr') rgb = rgbOf((c.attrs.val || '').padStart(6, '0'));
  else if (c.name === 'sysClr') rgb = rgbOf(c.attrs.lastClr || (c.attrs.val === 'window' ? 'FFFFFF' : '000000'));
  else if (c.name === 'prstClr') rgb = rgbOf(PRESET[c.attrs.val] || '000000');
  else if (c.name === 'scrgbClr') rgb = ['r', 'g', 'b'].map((k) => gamma(num(c.attrs[k]) / 100000));
  else if (c.name === 'hslClr') rgb = fromHsl([num(c.attrs.hue) / 21600000, num(c.attrs.sat) / 100000, num(c.attrs.lum) / 100000]);
  else if (c.attrs.val === 'phClr') {
    if (!phClr) return null;
    rgb = phClr.rgb;
  } else {
    const name = look.map[c.attrs.val] || c.attrs.val;
    rgb = rgbOf(look.colours[name] || '000000');
  }
  if (rgb.some((v) => !Number.isFinite(v))) rgb = [0, 0, 0];
  let alpha = c.attrs.val === 'phClr' ? phClr.alpha : 1;
  for (const m of children(c)) {
    const v = num(m.attrs.val) / 100000;
    if (m.name === 'alpha') alpha = v;
    else if (m.name === 'tint') rgb = rgb.map((x) => gamma(linear(x) * v + 1 - v));
    else if (m.name === 'shade') rgb = rgb.map((x) => gamma(linear(x) * v));
    else if (/^(lumMod|lumOff|satMod|satOff|hueOff|hueMod)$/.test(m.name)) {
      const p = hsl(rgb), i = { hue: 0, sat: 1, lum: 2 }[m.name.slice(0, 3)];
      p[i] = m.name.endsWith('Mod') ? p[i] * v : p[i] + (i ? v : num(m.attrs.val) / 21600000);
      rgb = fromHsl([(p[0] + 1) % 1, clamp01(p[1]), clamp01(p[2])]);
    }
  }
  return { rgb: rgb.map(clamp01), alpha: clamp01(alpha) };
}
export const css = (c) => c && 'rgba(' + c.rgb.map((v) => Math.round(v * 255)).join() + ',' + Math.round(c.alpha * 1000) / 1000 + ')';

/** A fill: { kind: 'solid', colour }, { kind: 'gradient', angle, round, stops }, { kind: 'picture', … }, 'none', or null when nothing is said. */
function fill(holder, look, part, phClr) {
  for (const n of children(holder)) {
    if (n.name === 'noFill') return 'none';
    if (n.name === 'solidFill') {
      const c = colour(n, look, phClr);
      return c ? { kind: 'solid', colour: css(c) } : null;
    }
    if (n.name === 'gradFill') {
      const stops = children(child(n, 'gsLst'), 'gs').map((g) => [num(g.attrs.pos) / 100000, css(colour(g, look, phClr))]).filter((s) => s[1]).sort((a, b) => a[0] - b[0]);
      if (stops.length) return { kind: 'gradient', stops, angle: num(child(n, 'lin')?.attrs.ang) / 60000, round: !!child(n, 'path') };
    }
    if (n.name === 'blipFill') {
      const blip = child(n, 'blip'),
        name = part?.target(blip?.attrs['r:embed'] || blip?.attrs.embed),
        crop = child(n, 'srcRect')?.attrs || {};
      if (!name) return null;
      return {
        kind: 'picture', name, tile: !!child(n, 'tile'), alpha: child(blip, 'alphaModFix') ? num(child(blip, 'alphaModFix').attrs.amt, 100000) / 100000 : 1,
        crop: ['l', 't', 'r', 'b'].map((k) => num(crop[k]) / 100000),
      };
    }
    if (n.name === 'pattFill') {
      const c = colour(child(n, 'bgClr'), look, phClr) || colour(child(n, 'fgClr'), look, phClr);
      if (c) return { kind: 'solid', colour: css(c) };
    }
  }
  return null;
}
function line(ln, look, ref) {
  const lined = colour(ref, look),
    themed = ref && num(ref.attrs.idx) > 0;
  if (!ln && !themed) return null;
  const f = fill(ln, look, null, null);
  if (f === 'none' || (!f && !themed)) return null;
  const c = f?.kind === 'solid' ? f.colour : f?.stops?.[0]?.[1] || css(lined);
  if (!c) return null;
  return { width: num(ln?.attrs.w, themed ? 6350 * num(ref.attrs.idx) : 9525), colour: c, dash: child(ln, 'prstDash')?.attrs.val || '', head: endOf(child(ln, 'headEnd')), tail: endOf(child(ln, 'tailEnd')) };
}
const endOf = (n) => (n && n.attrs.type && n.attrs.type !== 'none' ? n.attrs.type : '');

// ── Places ──
const IDENTITY = { x: 0, y: 0, sx: 1, sy: 1 };
function place(xfrm, within_ = IDENTITY) {
  const off = child(xfrm, 'off')?.attrs, ext = child(xfrm, 'ext')?.attrs;
  if (!off || !ext) return null;
  return {
    x: within_.x + num(off.x) * within_.sx, y: within_.y + num(off.y) * within_.sy, w: num(ext.cx) * within_.sx, h: num(ext.cy) * within_.sy,
    turn: num(xfrm.attrs.rot) / 60000, flipH: /^(1|true)$/.test(xfrm.attrs.flipH || ''), flipV: /^(1|true)$/.test(xfrm.attrs.flipV || ''),
  };
}

// ── Words ──
const flag = (v) => (v === undefined ? undefined : /^(1|true)$/.test(v));
/** What an <a:pPr>, <a:lvl1pPr> or <a:rPr> says, as far as it says anything. */
function paragraphLook(p, look, part) {
  if (!p) return {};
  const out = {}, a = p.attrs;
  const space = (n) => (child(n, 'spcPct') ? { share: num(child(n, 'spcPct').attrs.val) / 100000 } : child(n, 'spcPts') ? { points: num(child(n, 'spcPts').attrs.val) / 100 } : undefined);
  if (a.algn) out.align = { ctr: 'center', r: 'right', just: 'left', dist: 'center' }[a.algn] || 'left';
  if (a.marL !== undefined) out.left = num(a.marL);
  if (a.indent !== undefined) out.indent = num(a.indent);
  if (a.rtl !== undefined) out.rtl = flag(a.rtl);
  for (const [name, key] of [['lnSpc', 'spacing'], ['spcBef', 'before'], ['spcAft', 'after']]) if (child(p, name)) out[key] = space(child(p, name));
  if (child(p, 'buNone')) out.bullet = null;
  else if (child(p, 'buChar')) out.bullet = { sign: child(p, 'buChar').attrs.char || '•' };
  else if (child(p, 'buAutoNum')) out.bullet = { numbers: child(p, 'buAutoNum').attrs.type || 'arabicPeriod', from: num(child(p, 'buAutoNum').attrs.startAt, 1) };
  if (child(p, 'buClr')) out.bulletColour = css(colour(child(p, 'buClr'), look));
  return { ...out, ...runLook(child(p, 'defRPr'), look, part) };
}
function runLook(r, look, part) {
  if (!r) return {};
  const out = {}, a = r.attrs;
  if (a.sz) out.size = num(a.sz) / 100;
  if (a.b !== undefined) out.bold = flag(a.b);
  if (a.i !== undefined) out.italic = flag(a.i);
  if (a.u !== undefined) out.under = a.u !== 'none';
  if (a.strike !== undefined) out.strike = a.strike !== 'noStrike';
  if (a.cap !== undefined) out.caps = a.cap === 'all' || a.cap === 'small';
  if (a.baseline) out.lift = num(a.baseline) / 100000;
  if (a.spc) out.apart = num(a.spc) / 100;
  const f = fill(r, look, part);
  if (f && f !== 'none') out.colour = f.kind === 'solid' ? f.colour : f.stops?.[0]?.[1];
  const face = child(r, 'latin')?.attrs.typeface;
  if (face) out.face = face === '+mj-lt' ? look.fonts.major : face === '+mn-lt' ? look.fonts.minor : face;
  return out;
}
const NUMBER = {
  roman(n) {
    const signs = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
    let out = '';
    for (const [v, s] of signs) while (n >= v) (out += s), (n -= v);
    return out;
  },
  alpha: (n) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26)),
};
export function listNumber(type, n) {
  const core = /^roman/.test(type) ? NUMBER.roman(n) : /^alpha/.test(type) ? NUMBER.alpha(n) : String(n),
    cased = /^(roman|alpha)Uc/.test(type) ? core.toUpperCase() : core;
  return /ParenBoth$/.test(type) ? '(' + cased + ')' : /ParenR$/.test(type) ? cased + ')' : /Plain$/.test(type) ? cased : cased + '.';
}
function words(body, look, part, styles, base) {
  if (!body) return null;
  const chain = (level) => Object.assign({}, ...styles.map((s) => paragraphLook(child(s, 'lvl' + (level + 1) + 'pPr'), look, part)));
  const counts = [];
  const paragraphs = children(body, 'p').map((p) => {
    const own = child(p, 'pPr'), level = Math.min(8, num(own?.attrs.lvl));
    const whole = { size: 18, face: look.fonts.minor, colour: base.colour, ...chain(level), ...(base.forced && { colour: base.colour }), ...paragraphLook(own, look, part) };
    const runs = [];
    for (const r of children(p)) {
      if (r.name === 'br') runs.push({ text: '\n', ...whole, ...runLook(child(r, 'rPr'), look, part) });
      else if (r.name === 'r' || r.name === 'fld') {
        const it = { ...whole, ...runLook(child(r, 'rPr'), look, part) },
          text = r.name === 'fld' && r.attrs.type === 'slidenum' ? String(base.number) : textOf(child(r, 't')).replace(/\u000b/g, '\n');
        if (text) runs.push({ ...it, text: it.caps ? text.toUpperCase() : text });
      }
    }
    let bullet = '';
    if (runs.some((r) => r.text.trim()) && whole.bullet) {
      if (whole.bullet.numbers) bullet = listNumber(whole.bullet.numbers, (counts[level] = (counts[level] ?? whole.bullet.from - 1) + 1));
      else bullet = whole.bullet.sign;
    }
    if (!whole.bullet?.numbers) counts.length = level;
    else counts.length = level + 1;
    const end = { ...whole, ...runLook(child(p, 'endParaRPr'), look, part) };
    return { align: whole.align || 'left', left: whole.left || 0, indent: whole.indent || 0, spacing: whole.spacing, before: whole.before, after: whole.after, rtl: !!whole.rtl, bullet, bulletColour: whole.bulletColour || runs[0]?.colour, size: end.size, runs };
  });
  return paragraphs;
}

// ── A file ──
const folderOf = (path) => path.slice(0, path.lastIndexOf('/') + 1);
export function joinPath(from, target) {
  if (target.startsWith('/')) return target.slice(1);
  const out = folderOf(from).split('/').filter(Boolean);
  for (const p of target.split('/')) p === '..' ? out.pop() : p !== '.' && out.push(p);
  return out.join('/');
}

/** `entries` are { name, blob } of the opened zip. Gives { width, height, slides, pictures: name → blob }; sizes are in EMU, 914400 to an inch. */
export async function readSlides(entries) {
  const files = new Map(entries.map((e) => [e.name.replace(/^\/+/, ''), e.blob])),
    parts = new Map();
  async function open(path) {
    if (!path || !files.has(path)) return null;
    if (parts.has(path)) return parts.get(path);
    const read = async (name) => (files.has(name) ? xmlTree(decodeText(await files.get(name).arrayBuffer())) : { nodes: [] });
    const links = new Map();
    for (const r of within(await read(folderOf(path) + '_rels/' + path.slice(folderOf(path).length) + '.rels'), 'Relationship'))
      if (r.attrs.TargetMode !== 'External') links.set(r.attrs.Id, { path: joinPath(path, r.attrs.Target || ''), type: (r.attrs.Type || '').replace(/^.*\//, '') });
    const part = { path, root: children(await read(path))[0], links, target: (id) => links.get(id)?.path || '', of: (type) => [...links.values()].find((l) => l.type === type)?.path };
    parts.set(path, part);
    return part;
  }
  const top = xmlTree(files.has('_rels/.rels') ? decodeText(await files.get('_rels/.rels').arrayBuffer()) : ''),
    main = within(top, 'Relationship').find((r) => /\/officeDocument$/.test(r.attrs.Type || ''))?.attrs.Target || 'ppt/presentation.xml',
    show = await open(joinPath('', main));
  if (show?.root?.name !== 'presentation') throw new Error('This is not a presentation. Save it as .pptx first.');
  const size = child(show.root, 'sldSz')?.attrs || {},
    [width, height] = [num(size.cx, 12192000) || 12192000, num(size.cy, 6858000) || 6858000],
    ids = children(child(show.root, 'sldIdLst'), 'sldId').slice(0, MAX_SLIDES);
  const used = new Set(),
    looks = new Map(),
    slides = [];

  async function lookOf(master) {
    if (looks.has(master?.path)) return looks.get(master?.path);
    const theme = (await open(master?.of('theme')))?.root,
      scheme = within(theme, 'clrScheme')[0],
      fonts = within(theme, 'fontScheme')[0],
      colours = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' };
    for (const c of children(scheme)) {
      const v = children(c)[0]?.attrs;
      if (v?.lastClr || /^[\da-f]{6}$/i.test(v?.val || '')) colours[c.name] = v.lastClr || v.val;
    }
    const face = (k) => child(fonts, k, 'latin')?.attrs.typeface || 'Calibri';
    const look = { colours, map: { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2', ...child(master?.root, 'clrMap')?.attrs }, fonts: { major: face('majorFont'), minor: face('minorFont') }, fills: children(within(theme, 'fillStyleLst')[0]), grounds: children(within(theme, 'bgFillStyleLst')[0]) };
    looks.set(master?.path, look);
    return look;
  }
  const kindOf = (sp) => child(children(sp).find((n) => /^nv/.test(n.name)), 'nvPr', 'ph')?.attrs;
  const shapesOf = (part) => child(part?.root, 'cSld', 'spTree');
  // The placeholder of a layout or master that a slide's one stands in for.
  function standsFor(part, ph, loose = false) {
    if (!ph) return undefined;
    const same = (a, b) => a === b || [a, b].every((t) => /^(body|obj|undefined|subTitle)$/.test(String(t))) || [a, b].every((t) => /^(title|ctrTitle)$/.test(String(t)));
    const all = within(shapesOf(part), 'sp').map((sp) => [sp, kindOf(sp)]).filter(([, k]) => k);
    return (all.find(([, k]) => !loose && ph.idx !== undefined && k.idx === ph.idx) || all.find(([, k]) => same(k.type, ph.type)))?.[0];
  }

  for (const [i, id] of ids.entries()) {
    const slide = await open(show.target(id.attrs['r:id']));
    if (!slide?.root) continue;
    const layout = await open(slide.of('slideLayout')),
      master = await open(layout?.of('slideMaster')),
      plain = await lookOf(master),
      swap = within(slide.root, 'overrideClrMapping')[0]?.attrs || within(layout?.root, 'overrideClrMapping')[0]?.attrs,
      look = swap ? { ...plain, map: { ...plain.map, ...swap } } : plain,
      items = [];
    let background = null;
    for (const part of [slide, layout, master]) {
      const bg = child(part?.root, 'cSld', 'bg');
      if (!bg) continue;
      const ref = child(bg, 'bgRef');
      if (ref) {
        const c = colour(ref, look), own = look.grounds[num(ref.attrs.idx) - 1001];
        background = (own && fill({ nodes: [own] }, look, await open(master?.of('theme')), c)) || (c && { kind: 'solid', colour: css(c) });
      } else background = fill(child(bg, 'bgPr'), look, part);
      break;
    }
    const styles = (sp, ph) => {
      const type = ph?.type, master_ = child(master?.root, 'txStyles'),
        above = standsFor(layout, ph), top_ = standsFor(master, ph && { ...ph, type: kindOf(above)?.type ?? type }, true);
      return {
        above, top: top_,
        list: [child(show.root, 'defaultTextStyle'), !ph ? null : child(master_, /^(title|ctrTitle)$/.test(type || '') ? 'titleStyle' : /^(dt|ftr|sldNum)$/.test(type || '') ? 'otherStyle' : 'bodyStyle'), child(top_, 'txBody', 'lstStyle'), child(above, 'txBody', 'lstStyle'), child(sp, 'txBody', 'lstStyle')].filter(Boolean),
      };
    };
    const walk = (tree, part, from, inner, depth = 0) => {
      if (depth > 20) return;
      for (const raw of children(tree)) {
        const n = raw.name === 'AlternateContent' ? children(child(raw, 'Fallback'))[0] || children(child(raw, 'Choice'))[0] : raw;
        if (!n) continue;
        if (n.name === 'grpSp') {
          const x = child(n, 'grpSpPr', 'xfrm'), at = place(x, inner), o = child(x, 'chOff')?.attrs, e = child(x, 'chExt')?.attrs;
          if (at && o && e) {
            const sx = num(e.cx) ? at.w / num(e.cx) : 1, sy = num(e.cy) ? at.h / num(e.cy) : 1;
            const was = items.length;
            walk(n, part, from, { x: at.x - num(o.x) * sx, y: at.y - num(o.y) * sy, sx, sy }, depth + 1);
            // A turned group turns each of its shapes about the middle of the group.
            if (at.turn) for (const it of items.slice(was)) {
              const a = (at.turn * Math.PI) / 180, [cx, cy] = [at.x + at.w / 2, at.y + at.h / 2], [dx, dy] = [it.at.x + it.at.w / 2 - cx, it.at.y + it.at.h / 2 - cy];
              it.at = { ...it.at, x: cx + dx * Math.cos(a) - dy * Math.sin(a) - it.at.w / 2, y: cy + dx * Math.sin(a) + dy * Math.cos(a) - it.at.h / 2, turn: it.at.turn + at.turn };
            }
          } else walk(n, part, from, inner, depth + 1);
          continue;
        }
        if (/^(sp|pic|cxnSp)$/.test(n.name)) {
          const ph = kindOf(n);
          // What layouts and masters hold for the slide to fill in is not shown by itself.
          if (from !== slide && ph) continue;
          const hidden = child(children(n).find((c) => /^nv/.test(c.name)), 'cNvPr')?.attrs.hidden;
          if (flag(hidden)) continue;
          const pr = child(n, 'spPr'), { above, top: over, list } = styles(n, ph),
            at = place(child(pr, 'xfrm'), inner) || place(child(above, 'spPr', 'xfrm')) || place(child(over, 'spPr', 'xfrm'));
          if (!at) continue;
          const style = child(n, 'style'), ref = child(style, 'fillRef'), refColour = colour(ref, look),
            themed = ref && num(ref.attrs.idx) > 0 ? fill({ nodes: [look.fills[num(ref.attrs.idx) - 1]].filter(Boolean) }, look, part, refColour) || (refColour && { kind: 'solid', colour: css(refColour) }) : null;
          const own = n.name === 'pic' ? fill(n, look, part) : fill(pr, look, part) ?? fill(child(above, 'spPr'), look, layout) ?? fill(child(over, 'spPr'), look, master) ?? themed;
          if (own?.kind === 'picture') used.add(own.name);
          const bodyLook = Object.assign({}, ...[over, above, n].map((s) => {
            const b = child(s, 'txBody', 'bodyPr'), a = b?.attrs || {};
            return { ...Object.fromEntries(['lIns', 'tIns', 'rIns', 'bIns', 'anchor', 'wrap', 'vert'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]])), ...(b && child(b, 'normAutofit') && { shrink: num(child(b, 'normAutofit').attrs.fontScale, 100000) / 100000, tight: num(child(b, 'normAutofit').attrs.lnSpcReduction) / 100000 }) };
          }));
          const fontRef = colour(child(style, 'fontRef'), look),
            text = words(child(n, 'txBody'), look, part, list, { colour: css(fontRef) || css({ rgb: rgbOf(look.colours[look.map.tx1] || '000000'), alpha: 1 }), forced: !!fontRef && !ph, number: i + 1 });
          items.push({
            at, shape: child(pr, 'custGeom') ? 'path' : child(pr, 'prstGeom')?.attrs.prst || (n.name === 'cxnSp' ? 'line' : 'rect'),
            adjust: Object.fromEntries(children(child(pr, 'prstGeom', 'avLst'), 'gd').map((g) => [g.attrs.name, num((g.attrs.fmla || '').replace('val ', '')) / 100000])),
            ...(child(pr, 'custGeom') && { paths: paths(child(pr, 'custGeom')) }), fill: own === 'none' ? null : own, line: line(child(pr, 'ln'), look, child(style, 'lnRef')),
            ...(text?.some((p) => p.runs.length) && {
              text, body: { left: num(bodyLook.lIns, 91440), top: num(bodyLook.tIns, 45720), right: num(bodyLook.rIns, 91440), bottom: num(bodyLook.bIns, 45720), anchor: bodyLook.anchor || 't', wrap: bodyLook.wrap !== 'none', vert: bodyLook.vert || 'horz', shrink: bodyLook.shrink || 1, tight: bodyLook.tight || 0 },
            }),
          });
        } else if (n.name === 'graphicFrame') {
          const at = place(child(n, 'xfrm'), inner), table = within(n, 'tbl')[0];
          if (at && table) items.push(...tableItems(table, at, look, part, i + 1));
          else if (at) items.push({ at, shape: 'rect', fill: null, line: null, missing: within(n, 'graphicData')[0]?.attrs.uri?.replace(/^.*\//, '') || 'object' });
        }
      }
    };
    const shown = (part) => !/^(0|false)$/.test(part?.root?.attrs.showMasterSp || '');
    if (shown(slide)) {
      if (shown(layout)) walk(shapesOf(master), master, master, IDENTITY);
      walk(shapesOf(layout), layout, layout, IDENTITY);
    }
    walk(shapesOf(slide), slide, slide, IDENTITY);
    if (background?.kind === 'picture') used.add(background.name);
    const notes = await open(slide.of('notesSlide')),
      said = within(shapesOf(notes), 'sp').filter((sp) => kindOf(sp)?.type === 'body').map((sp) => children(child(sp, 'txBody'), 'p').map((p) => within(p, 't').map(textOf).join('')).join('\n')).join('\n').trim(),
      after = within(slide.root, 'transition').map((t) => num(t.attrs.advTm, NaN)).find(Number.isFinite),
      title = within(shapesOf(slide), 'sp').find((sp) => /^(title|ctrTitle)$/.test(kindOf(sp)?.type || ''));
    slides.push({
      items, background, notes: said, hidden: /^(0|false)$/.test(slide.root.attrs.show || ''), ...(after > 0 && { seconds: after / 1000 }),
      title: title ? within(title, 't').map(textOf).join(' ').replace(/\s+/g, ' ').trim().slice(0, 100) : '',
    });
  }
  if (!slides.length) throw new Error('This presentation has no slides.');
  return { width, height, slides, pictures: new Map([...used].map((n) => [n, files.get(n)]).filter(([, b]) => b)) };
}

function tableItems(table, at, look, part, number) {
  const cols = children(child(table, 'tblGrid'), 'gridCol').map((c) => num(c.attrs.w)), rows = children(table, 'tr'),
    wide = cols.reduce((a, b) => a + b, 0) || 1, high = rows.reduce((a, r) => a + num(r.attrs.h), 0) || 1, out = [],
    header = flag(child(table, 'tblPr')?.attrs.firstRow), bands = flag(child(table, 'tblPr')?.attrs.bandRow), themed = !!child(table, 'tblPr', 'tableStyleId');
  const accent = { rgb: rgbOf(look.colours.accent1), alpha: 1 }, pale = (k) => css({ rgb: accent.rgb.map((v) => gamma(linear(v) * k + 1 - k)), alpha: 1 });
  let y = 0;
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of children(row, 'tc')) {
      const span = Math.max(1, num(cell.attrs.gridSpan, 1)), down = Math.max(1, num(cell.attrs.rowSpan, 1));
      if (!flag(cell.attrs.hMerge) && !flag(cell.attrs.vMerge)) {
        const pr = child(cell, 'tcPr'), left = cols.slice(0, c).reduce((a, b) => a + b, 0), own = fill(pr, look, part), top = header && r === 0;
        const h = rows.slice(r, r + down).reduce((a, x) => a + num(x.attrs.h), 0),
          text = words(child(cell, 'txBody'), look, part, [], { colour: top && themed ? '#ffffff' : css({ rgb: rgbOf(look.colours[look.map.tx1] || '000000'), alpha: 1 }), number });
        if (top) for (const p of text || []) for (const run of p.runs) run.bold ??= true;
        out.push({
          at: { x: at.x + (left / wide) * at.w, y: at.y + (y / high) * at.h, w: (cols.slice(c, c + span).reduce((a, b) => a + b, 0) / wide) * at.w, h: (h / high) * at.h, turn: 0 },
          shape: 'rect', adjust: {}, fill: own === 'none' ? null : own || (themed ? { kind: 'solid', colour: top ? css(accent) : pale(bands && r % 2 === (header ? 1 : 0) ? 0.4 : 0.2) } : null),
          line: line(child(pr, 'lnB') || child(pr, 'lnR'), look) || (themed ? { width: 12700, colour: '#ffffff', dash: '', head: '', tail: '' } : { width: 9525, colour: css({ rgb: rgbOf(look.colours[look.map.tx1] || '000000'), alpha: 1 }), dash: '', head: '', tail: '' }),
          ...(text?.some((p) => p.runs.length) && { text, body: { left: num(pr?.attrs.marL, 91440), top: num(pr?.attrs.marT, 45720), right: num(pr?.attrs.marR, 91440), bottom: num(pr?.attrs.marB, 45720), anchor: pr?.attrs.anchor || 't', wrap: true, vert: 'horz', shrink: 1, tight: 0 } }),
        });
      }
      c += span;
    }
    y += num(row.attrs.h);
  });
  return out;
}
function paths(geometry) {
  // Points may be named by formulas; those without a plain number are worked out as far as they are simple.
  const guides = new Map();
  const value = (v, w, h) => {
    if (/^-?\d+(\.\d+)?$/.test(v ?? '')) return Number(v);
    return guides.get(v) ?? { l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, wd2: w / 2, hd2: h / 2 }[v] ?? 0;
  };
  return children(child(geometry, 'pathLst'), 'path').map((p) => {
    const w = num(p.attrs.w), h = num(p.attrs.h);
    for (const g of [...children(child(geometry, 'avLst'), 'gd'), ...children(child(geometry, 'gdLst'), 'gd')]) {
      const [op, a, b, c] = (g.attrs.fmla || '').split(' '), [x, y, z] = [a, b, c].map((v) => value(v, w, h));
      guides.set(g.attrs.name, op === 'val' ? x : op === '*/' ? (z ? (x * y) / z : 0) : op === '+-' ? x + y - z : op === '+/' ? (z ? (x + y) / z : 0) : op === 'min' ? Math.min(x, y) : op === 'max' ? Math.max(x, y) : 0);
    }
    const steps = children(p).map((s) => ({
      do: { moveTo: 'move', lnTo: 'line', cubicBezTo: 'cubic', quadBezTo: 'quad', arcTo: 'arc', close: 'close' }[s.name],
      points: children(s, 'pt').map((q) => [value(q.attrs.x, w, h), value(q.attrs.y, w, h)]),
      ...(s.name === 'arcTo' && { arc: ['wR', 'hR', 'stAng', 'swAng'].map((k) => value(s.attrs[k], w, h)) }),
    })).filter((s) => s.do);
    return { w, h, steps, filled: p.attrs.fill !== 'none', lined: !/^(0|false)$/.test(p.attrs.stroke || '') };
  });
}
export { EMU };
