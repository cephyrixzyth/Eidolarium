// How the letters of an overlay stand off the picture: an outline, a glow and a
// shadow. Sizes are fractions of the letters' height, so they grow with the text.
const COLOR = /^#[0-9a-f]{6}$/i;
export const SHADOWS = [
  ['', 'Soft'],
  ['drop', 'To one side'],
  ['none', 'None'],
];
/** The kinds of overlay whose words can be styled. */
export const STYLED = new Set(['text', 'clock', 'countdown', 'lower', 'score', 'captions', 'karaoke', 'chat', 'keys', 'vote', 'wall', 'code', 'prize', 'breath']);
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 1e4) / 1e4)) : d);

/** The style kept with an overlay: only what differs from plain letters. */
export function cleanLetters(o) {
  const out = {};
  if (!STYLED.has(o.kind)) return out;
  const colour = (key, plain) => {
    if (COLOR.test(o[key]) && o[key].toLowerCase() !== plain) out[key] = o[key].toLowerCase();
  };
  const outline = num(o.outline, 0, 0.3, 0),
    glow = num(o.glow, 0, 1, 0);
  if (outline) {
    out.outline = outline;
    colour('outlineColor', '#000000');
  }
  if (glow) {
    out.glow = glow;
    colour('glowColor', '#ffffff');
  }
  if (o.shadow === 'none' || o.shadow === 'drop') out.shadow = o.shadow;
  if (out.shadow === 'drop') {
    colour('shadowColor', '#000000');
    if (num(o.shadowAngle, -180, 180, 45) !== 45) out.shadowAngle = num(o.shadowAngle, -180, 180, 45);
    if (num(o.shadowAway, 0, 1, 0.08) !== 0.08) out.shadowAway = num(o.shadowAway, 0, 1, 0.08);
    if (num(o.shadowSoft, 0, 1, 0.05) !== 0.05) out.shadowSoft = num(o.shadowSoft, 0, 1, 0.05);
  }
  return out;
}

/** The height of the letters a canvas font names, in pixels. */
export const fontSize = (font) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 16;

/**
 * Lets everything written on `ctx` carry the style of `o` while `work` runs.
 * Plain letters are left exactly as they are.
 */
export function withLetters(ctx, o, work) {
  if (!STYLED.has(o.kind) || !(o.outline || o.glow || o.shadow)) return work();
  const fill = ctx.fillText,
    own = Object.hasOwn(ctx, 'fillText');
  ctx.fillText = function (text, x, y, ...most) {
    const px = fontSize(ctx.font),
      line = (o.outline || 0) * px;
    const write = () => {
      if (line) ctx.strokeText(text, x, y, ...most);
      fill.call(ctx, text, x, y, ...most);
    };
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineWidth = line * 2;
    ctx.strokeStyle = o.outlineColor || '#000000';
    if (o.shadow) ctx.shadowColor = 'transparent';
    if (o.shadow === 'drop') {
      const angle = ((o.shadowAngle ?? 45) * Math.PI) / 180,
        away = (o.shadowAway ?? 0.08) * px;
      ctx.shadowColor = o.shadowColor || '#000000';
      ctx.shadowBlur = (o.shadowSoft ?? 0.05) * px;
      ctx.shadowOffsetX = Math.cos(angle) * away;
      ctx.shadowOffsetY = Math.sin(angle) * away;
      write();
    } else if (!o.glow) write();
    if (o.glow) {
      ctx.shadowColor = o.glowColor || '#ffffff';
      ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
      // Wide and faint first, then close and bright, as light spreads around a tube.
      for (const part of [1, 0.45]) {
        ctx.shadowBlur = o.glow * px * part;
        write();
      }
    }
    if (line || o.glow) {
      // Once more without any shade, so that nothing of it lies on the letters.
      ctx.shadowColor = 'transparent';
      write();
    }
    ctx.restore();
  };
  try {
    return work();
  } finally {
    if (own) ctx.fillText = fill;
    else delete ctx.fillText;
  }
}
