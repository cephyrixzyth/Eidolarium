// Text for PDF pages: how wide the PDF's own Helvetica sets it, how it breaks into
// lines, and the letters Helvetica does not have (Greek, Cyrillic, Arabic, Chinese
// and so on). Those are drawn once by the browser and put in the file as a font of
// small pictures with their meaning beside them, so the text can still be searched
// and copied.

const MM = 72 / 25.4;
// Thousandths of the letter size, from space (32) to ÿ (255).
const WIDTHS = {
  plain: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 350 556 350 222 556 333 1000 556 556 333 1000 667 333 1000 350 611 350 350 222 222 333 333 350 556 1000 333 1000 500 333 944 350 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500',
  bold: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 350 556 350 278 556 500 1000 556 556 333 1000 667 333 1000 350 611 350 350 278 278 500 500 350 556 1000 333 1000 556 333 944 350 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556',
};
for (const k of Object.keys(WIDTHS)) WIDTHS[k] = WIDTHS[k].split(' ').map(Number);
// Windows' own letters in the places Latin-1 leaves empty.
const EXTRA = Object.fromEntries([...'€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ'].map((c, i) => [c, 128 + i]).filter(([c]) => c !== ' '));
const codeOf = (c) => EXTRA[c] || (c.length === 1 && c >= ' ' && c.charCodeAt(0) < 256 && !(c >= '\x7f' && c < '\xa0') ? c.charCodeAt(0) : 0);
/** Text inside the brackets of a PDF string; a letter Helvetica lacks becomes "?". */
export const winText = (s) => [...String(s)].map((c) => String.fromCharCode(codeOf(c) || 63)).join('').replace(/[\\()]/g, '\\$&');

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
// Letters that change shape beside each other have to be drawn together.
const JOINED = /[\u0900-\u109f\u1780-\u18af\u200c\u200d]/;
const cutter = globalThis.Intl?.Segmenter && new Intl.Segmenter();
const segments = (text) => (cutter && !/^[ -~]*$/.test(text) ? [...cutter.segment(text)].map((s) => s.segment) : [...text]);
/** Text as runs: { plain: true, text } for Helvetica, { plain: false, text } for one drawn piece. */
export function runsOf(text) {
  const all = String(text).normalize('NFC').replace(/[\u0000-\u001f]/g, ' ');
  if (/^[ -~]+$/.test(all)) return [{ plain: true, text: all }];
  if (RIGHT_TO_LEFT.test(all)) return [{ plain: false, text: all }];
  const out = [];
  for (const c of segments(all)) {
    const plain = [...c].every((x) => codeOf(x)), last = out.at(-1);
    if (last && ((plain && last.plain) || (!plain && !last.plain && JOINED.test(c) && JOINED.test(last.text)))) last.text += c;
    else out.push({ plain, text: c });
  }
  return out;
}
/** Width in millimetres. letters(text, bold) gives a drawn piece's width in `wide`, in letter sizes. */
export function textWidth(text, points, bold = false, letters = null) {
  const table = WIDTHS[bold ? 'bold' : 'plain'];
  let sum = 0;
  for (const r of runsOf(text)) sum += r.plain ? [...r.text].reduce((n, c) => n + table[codeOf(c) - 32], 0) / 1000 : letters ? letters(r.text, bold).wide : [...r.text].length * 0.8;
  return (sum * points) / MM;
}
/**
 * Text broken between words to fit `width` millimetres: [{ text, join }], where join
 * is what stood before the line in the original: a line end, a space, or nothing
 * inside a word that is too long for a line of its own.
 */
export function breakText(text, width, points, bold = false, letters = null) {
  const out = [], fits = (t) => textWidth(t, points, bold, letters) <= width;
  for (const line of String(text).replace(/\s+$/, '').split(/\r?\n/)) {
    let now = '', join = '\n';
    const put = (next, how) => {
      out.push({ text: now, join });
      now = next;
      join = how;
    };
    // Chinese and Japanese break between any two letters.
    for (const word of line.match(/ *(?:[\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]|[^ \u3000-\u9fff\uf900-\ufaff\uff00-\uffef]+)| +$/g) || []) {
      if (fits(now + word)) {
        now += word;
        continue;
      }
      let rest = word.trimStart();
      if (now) put('', rest === word ? '' : ' ');
      while (rest && !fits(rest)) {
        const letters1 = segments(rest);
        let n = 1;
        while (n < letters1.length && fits(letters1.slice(0, n + 1).join(''))) n++;
        now = letters1.slice(0, n).join('');
        rest = letters1.slice(n).join('');
        if (rest) put('', '');
      }
      now += rest;
    }
    out.push({ text: now, join });
  }
  return out.length === 1 && !out[0].text ? [] : out;
}

// ---- Drawn letters ----
const EM = 128;
/** For the browser: letters(text, bold) draws a piece and gives its size and its dots. */
export function drawnLetters(family = 'Helvetica, Arial, system-ui, sans-serif') {
  const known = new Map();
  let ctx = null;
  return (text, bold = false) => {
    const key = (bold ? 'b' : 'p') + text;
    if (known.has(key)) return known.get(key);
    ctx ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const font = (px) => (bold ? 'bold ' : '') + px + 'px ' + family;
    ctx.font = font(EM);
    let m = ctx.measureText(text);
    // A long line of joined letters is drawn a little coarser.
    const px = Math.max(24, Math.round(EM * Math.min(1, 6000 / Math.max(1, m.width))));
    ctx.font = font(px);
    m = ctx.measureText(text);
    const left = Math.ceil(Math.max(0, m.actualBoundingBoxLeft)) + 2, down = Math.ceil(Math.max(0, m.actualBoundingBoxDescent)) + 2;
    const w = left + Math.ceil(Math.max(m.width, m.actualBoundingBoxRight)) + 2, h = down + Math.ceil(Math.max(1, m.actualBoundingBoxAscent)) + 2;
    [ctx.canvas.width, ctx.canvas.height] = [w, h];
    ctx.font = font(px);
    ctx.fillText(text, left, h - down);
    const dots = ctx.getImageData(0, 0, w, h).data, row = Math.ceil(w / 8), bits = new Uint8Array(row * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dots[(y * w + x) * 4 + 3] > 127) bits[y * row + (x >> 3)] |= 128 >> (x & 7);
    const piece = { wide: m.width / px, left: left / px, down: down / px, w, h, px, bits };
    known.set(key, piece);
    return piece;
  };
}
/** Run lengths, the plainest packing a PDF reader knows. */
export function packRuns(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length;) {
    let n = 1;
    while (n < 128 && i + n < bytes.length && bytes[i + n] === bytes[i]) n++;
    if (n > 1) out.push(257 - n, bytes[i]);
    else {
      while (n < 128 && i + n < bytes.length && bytes[i + n] !== bytes[i + n - 1]) n++;
      out.push(n - 1, ...bytes.subarray(i, i + n));
    }
    i += n;
  }
  out.push(128);
  return Uint8Array.from(out);
}
export const utf16Hex = (s) => [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
