// A small animated GIF writer for LED matrices, whose controllers (WLED and
// many panels) play GIF files. Each frame has its own palette of 256 colours.

/** Up to 256 colours for RGBA pixels, and the index of each pixel. */
export function palette(rgba) {
  const n = rgba.length / 4;
  const key = (i, bits) => ((rgba[i * 4] >> bits) << 16) | ((rgba[i * 4 + 1] >> bits) << 8) | (rgba[i * 4 + 2] >> bits);
  const index = new Uint8Array(n);
  // Exact colours when there are few enough; otherwise coarser ones until they fit.
  for (let bits = 0; bits < 8; bits++) {
    const seen = new Map(); // key -> [index, r, g, b, pixels]
    let fits = true;
    for (let i = 0; i < n; i++) {
      const k = key(i, bits);
      let c = seen.get(k);
      if (!c) {
        if (seen.size === 256) {
          fits = false;
          break;
        }
        seen.set(k, (c = [seen.size, 0, 0, 0, 0]));
      }
      index[i] = c[0];
      for (let j = 0; j < 3; j++) c[1 + j] += rgba[i * 4 + j];
      c[4]++;
    }
    if (!fits) continue;
    const table = new Uint8Array(768);
    for (const [at, r, g, b, count] of seen.values()) table.set([r, g, b].map((v) => Math.round(v / count)), at * 3);
    return { table, index };
  }
  throw new Error('This picture has no colours.');
}

/** LZW as GIF wants it, for 8-bit pixels. */
export function lzw(index) {
  const out = [];
  let bits = 0,
    held = 0,
    size = 9,
    next = 258,
    codes = new Map();
  const put = (code) => {
    held |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(held & 255);
      held >>>= 8;
      bits -= 8;
    }
  };
  put(256);
  let run = index[0];
  for (let i = 1; i < index.length; i++) {
    const key = run * 256 + index[i];
    const known = codes.get(key);
    if (known !== undefined) {
      run = known;
      continue;
    }
    put(run);
    if (next === 4096) {
      put(256);
      codes = new Map();
      next = 258;
      size = 9;
    } else {
      if (next === 1 << size) size++;
      codes.set(key, next++);
    }
    run = index[i];
  }
  put(run);
  put(257);
  if (bits) out.push(held & 255);
  return out;
}

export function createGif(width, height) {
  const word = (v) => [v & 255, v >> 8];
  const parts = [...'GIF89a'].map((c) => c.charCodeAt(0));
  parts.push(...word(width), ...word(height), 0x70, 0, 0);
  // Loops for ever.
  parts.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);
  const chunks = [new Uint8Array(parts)];
  return {
    /** delay in hundredths of a second; players treat less than 2 as slow. */
    frame(rgba, delay) {
      const { table, index } = palette(rgba);
      chunks.push(new Uint8Array([0x21, 0xf9, 4, 0, ...word(Math.max(2, Math.round(delay))), 0, 0, 0x2c, 0, 0, 0, 0, ...word(width), ...word(height), 0x87]), table);
      const data = lzw(index);
      const body = [8];
      for (let i = 0; i < data.length; i += 255) {
        const part = data.slice(i, i + 255);
        body.push(part.length, ...part);
      }
      body.push(0);
      chunks.push(new Uint8Array(body));
    },
    blob: () => new Blob([...chunks, new Uint8Array([0x3b])], { type: 'image/gif' }),
  };
}
