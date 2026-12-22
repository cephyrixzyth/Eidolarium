// Finds black bars round a picture (letterboxed films, 4:3 feeds in a 16:9
// signal) so camera, NDI, Spout and video layers can crop them away.
const DARK = 20; // brightest a bar may be, 0 to 255
// [x, y, w, h] of the picture as fractions, or null when the frame is too dark
// to tell. A row or column is a bar only when all of it is dark, apart from a
// little noise.
export function pictureBounds(d, w, h) {
  const dark = (x, y) => {
    const i = (y * w + x) * 4;
    return Math.max(d[i], d[i + 1], d[i + 2]) <= DARK;
  };
  const row = (y) => {
    let n = 0;
    for (let x = 0; x < w; x++) if (!dark(x, y)) n++;
    return n <= w * 0.01;
  };
  const column = (x) => {
    let n = 0;
    for (let y = 0; y < h; y++) if (!dark(x, y)) n++;
    return n <= h * 0.01;
  };
  let top = 0, bottom = h, left = 0, right = w;
  while (top < bottom && row(top)) top++;
  if (top === bottom) return null;
  while (row(bottom - 1)) bottom--;
  while (left < right && column(left)) left++;
  while (right > left && column(right - 1)) right--;
  // A night scene with one lit window is not letterboxed: bars come in pairs
  // of about the same size, and leave most of the picture.
  const pair = (a, b, size) => (Math.abs(a - b) <= size * 0.04 && a + b <= size * 0.6 ? [a, b] : [0, 0]);
  [top, bottom] = pair(top, h - bottom, h);
  [left, right] = pair(left, w - right, w);
  return [left / w, top / h, (w - left - right) / w, (h - top - bottom) / h];
}
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.012);
// Follows a moving picture. Growing back to show more happens at once, so
// nothing is cut off for long; cropping further waits until it has held still.
export function createLetterbox({ every = 250, settle = 1500 } = {}) {
  let known = false, // the first clear frame decides at once
    shown = [0, 0, 1, 1],
    next = null,
    since = 0,
    last = -Infinity,
    ctx = null;
  function see(found, now) {
    if (found && !known) {
      known = true;
      shown = found;
    }
    if (!found || same(found, shown)) {
      next = null;
      return shown;
    }
    const wider = found[0] <= shown[0] + 0.012 && found[1] <= shown[1] + 0.012 && found[0] + found[2] >= shown[0] + shown[2] - 0.012 && found[1] + found[3] >= shown[1] + shown[3] - 0.012;
    if (!next || !same(found, next)) {
      next = found;
      since = now;
    }
    if (wider || now - since >= settle) {
      shown = found;
      next = null;
    }
    return shown;
  }
  return {
    see,
    update(source, now) {
      if (now - last < every) return shown;
      last = now;
      if (!ctx) {
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 90;
        ctx = c.getContext('2d', { willReadFrequently: true });
      }
      ctx.drawImage(source, 0, 0, 160, 90);
      return see(pictureBounds(ctx.getImageData(0, 0, 160, 90).data, 160, 90), now);
    },
  };
}
