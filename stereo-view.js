// 3D pictures that hold one picture for each eye, side by side or one over the other:
// taken apart, and shown to one eye, for coloured glasses or for a 3D screen.
export const PACKINGS = [
  ['mono', 'Ordinary, one picture'],
  ['sbs-half', '3D side by side, squeezed (half)'],
  ['sbs', '3D side by side, full width'],
  ['tb-half', '3D over and under, squeezed (half)'],
  ['tb', '3D over and under, full height'],
];
export const EYES = [
  ['left', 'The left picture, in 2D'],
  ['right', 'The right picture, in 2D'],
  ['anaglyph', 'Red and cyan glasses, in colour'],
  ['grey', 'Red and cyan glasses, in grey'],
  ['sbs', '3D screen: side by side'],
  ['tb', '3D screen: over and under'],
  ['lines', '3D screen: line by line'],
];
/** The part [x, y, w, h] of a packed picture that belongs to an eye: 0 left, 1 right. */
export function eyePart(packing, eye) {
  if (packing.startsWith('sbs')) return [eye * 0.5, 0, 0.5, 1];
  if (packing.startsWith('tb')) return [0, eye * 0.5, 1, 0.5];
  return [0, 0, 1, 1];
}
/** The size one eye's picture is meant to have, from the size of the whole. */
export function eyeSize(packing, w, h) {
  if (packing === 'sbs') return [w / 2, h];
  if (packing === 'tb') return [w, h / 2];
  return [w, h];
}
const canvases = new Map();
function sheet(name, w, h) {
  let c = canvases.get(name);
  if (!c) canvases.set(name, (c = document.createElement('canvas')));
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  if (c.width !== w || c.height !== h) Object.assign(c, { width: w, height: h });
  const ctx = c.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

/**
 * What `source` looks like as `s` ({ packing, eyes, eyeShift, eyeSwap, fit }) asks, in a
 * shared canvas to be copied straight away. `whole` says that it already fills w x h.
 * `look(picture, w, h)` may look around in each eye's picture before they are put together.
 */
export function stereoView(source, s, w, h, look = null) {
  const sw = source.videoWidth || source.naturalWidth || source.width,
    sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return { picture: source, whole: false };
  const [ew, eh] = eyeSize(s.packing, sw, sh);
  // An eye's picture, no larger than it is shown.
  const small = Math.min(1, Math.max(w / ew, h / eh) * (look ? 2 : 1));
  const eye = (n) => {
    const [x, y, pw, ph] = eyePart(s.packing, s.eyeSwap ? 1 - n : n),
      c = sheet('eye' + n, ew * small, eh * small);
    c.drawImage(source, x * sw, y * sh, pw * sw, ph * sh, 0, 0, c.canvas.width, c.canvas.height);
    return c.canvas;
  };
  if (s.eyes === 'left' || s.eyes === 'right') {
    const one = eye(s.eyes === 'left' ? 0 : 1);
    return look ? { picture: look(one, w, h), whole: true } : { picture: one, whole: false };
  }
  // Each eye as it fills the layer, moved apart or together to set the depth.
  const full = (n) => {
    let p = eye(n);
    if (look) p = look(p, w, h);
    const c = sheet('full' + n, w, h),
      ratio = s.fit === 'cover' ? Math.max(w / p.width, h / p.height) : Math.min(w / p.width, h / p.height),
      dw = s.fit === 'stretch' || look ? w : p.width * ratio,
      dh = s.fit === 'stretch' || look ? h : p.height * ratio;
    c.drawImage(p, (w - dw) / 2 + (n ? 1 : -1) * s.eyeShift * w * 0.5, (h - dh) / 2, dw, dh);
    return c.canvas;
  };
  const left = full(0),
    right = full(1),
    out = sheet('both', w, h);
  if (s.eyes === 'sbs') {
    out.drawImage(left, 0, 0, w / 2, h);
    out.drawImage(right, w / 2, 0, w / 2, h);
  } else if (s.eyes === 'tb') {
    out.drawImage(left, 0, 0, w, h / 2);
    out.drawImage(right, 0, h / 2, w, h / 2);
  } else if (s.eyes === 'lines') {
    out.drawImage(left, 0, 0);
    // Every other line is the right eye's.
    for (let y = 1; y < h; y += 2) {
      out.clearRect(0, y, w, 1);
      out.drawImage(right, 0, y, w, 1, 0, y, w, 1);
    }
  } else {
    // Red for the left eye, green and blue for the right one, added up.
    [[left, '#ff0000'], [right, '#00ffff']].forEach(([p, ink], n) => {
      const c = sheet('ink' + n, w, h);
      if (s.eyes === 'grey') c.filter = 'grayscale(1)';
      c.drawImage(p, 0, 0);
      c.filter = 'none';
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = ink;
      c.fillRect(0, 0, w, h);
      // The colour lies only where the picture is.
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(p, 0, 0);
      out.globalCompositeOperation = n ? 'lighter' : 'source-over';
      out.drawImage(c.canvas, 0, 0);
    });
    out.globalCompositeOperation = 'source-over';
  }
  return { picture: out.canvas, whole: true };
}
