// Cover art of the track that is on: where the picture comes from, the three
// colours it lends to the "Cover art" colour theme, and drawing it. Everything
// but createCoverArt is pure.

export const COVER_STYLES = [
  ['square', 'Square'],
  ['round', 'Round'],
  ['vinyl', 'Turning record'],
  ['disc', 'Turning CD'],
  ['sleeve', 'Record half out of its sleeve'],
  ['backdrop', 'Blurred over the whole picture, with the cover in front'],
];
const SIDE = 640; // Covers are kept at this size at most.

// ── The picture inside an audio file ──

/** Frames of an ID3v2 tag, as { id, bytes }. */
export function* id3Frames(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return;
  const major = bytes[3];
  const syncsafe = (at) => (bytes[at] << 21) | (bytes[at + 1] << 14) | (bytes[at + 2] << 7) | bytes[at + 3];
  const end = Math.min(bytes.length, 10 + syncsafe(6));
  const old = major === 2,
    head = old ? 6 : 10;
  let at = 10;
  if (!old && bytes[5] & 64) at += major === 4 ? syncsafe(10) : view.getUint32(10) + 4;
  while (at + head < end && bytes[at]) {
    const id = String.fromCharCode(...bytes.subarray(at, at + (old ? 3 : 4)));
    const size = old ? (bytes[at + 3] << 16) | (bytes[at + 4] << 8) | bytes[at + 5] : major === 4 ? syncsafe(at + 4) : view.getUint32(at + 4);
    const from = at + head;
    if (size < 1 || from + size > end) return;
    yield { id, bytes: bytes.subarray(from, from + size) };
    at = from + size;
  }
}
const pictureType = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0x52 && b[8] === 0x57 ? 'image/webp' : '');

/** The front cover in an MP3, WAV, AIFF or FLAC file as { type, bytes }, else null. */
export function readCover(bytes) {
  let found = null;
  const take = (kind, data) => {
    const type = pictureType(data);
    // Kind 3 is the front cover; any other picture will do without one.
    if (type && (!found || (kind === 3 && found.kind !== 3))) found = { kind, type, bytes: data };
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
    for (let at = 4; at + 4 <= bytes.length; ) {
      const type = bytes[at] & 127,
        last = bytes[at] & 128,
        size = view.getUint32(at) & 0xffffff;
      at += 4;
      if (type === 6 && size >= 32 && at + size <= bytes.length) {
        let p = at + 8 + view.getUint32(at + 4);
        if (p + 4 <= at + size) p += 4 + view.getUint32(p) + 16;
        if (p + 4 <= at + size) take(view.getUint32(at), bytes.subarray(p + 4, Math.min(at + size, p + 4 + view.getUint32(p))));
      }
      if (last) break;
      at += size;
    }
  } else {
    for (const { id, bytes: b } of id3Frames(bytes)) {
      if (id !== 'APIC' && id !== 'PIC') continue;
      // Encoding, picture type as text, kind, description, and then the picture.
      const wide = b[0] === 1 || b[0] === 2;
      let p = 4;
      if (id === 'APIC') {
        p = b.indexOf(0, 1) + 1;
        if (!p) continue;
      }
      const kind = b[p++];
      if (wide) while (p + 1 < b.length && (b[p] || b[p + 1])) p += 2;
      else while (p < b.length && b[p]) p++;
      take(kind, b.subarray(p + (wide ? 2 : 1)));
    }
  }
  return found && { type: found.type, bytes: found.bytes };
}
export async function coverOfFile(file) {
  try {
    const cover = readCover(new Uint8Array(await file.slice(0, 12 * 1048576).arrayBuffer()));
    return cover && new Blob([cover.bytes], { type: cover.type });
  } catch {
    return null;
  }
}

// ── Its colours ──

const lightness = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const vividness = (c) => Math.max(...c) - Math.min(...c);
/** Brings a colour to a lightness (0 to 255) and keeps its hue, washing it out only as far as it must. */
export function atLightness(c, want) {
  const l = lightness(c) || 1;
  const scaled = c.map((v) => (v * want) / l);
  const top = Math.max(...scaled);
  if (top <= 255) return scaled.map(Math.round);
  const k = (255 - want) / (top - want);
  return scaled.map((v) => Math.round(Math.min(255, want + (v - want) * k)));
}
/** Shadows, midtones and highlights ([r, g, b] each) from RGBA pixels. */
export function coverColours(pixels) {
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const key = ((pixels[i] >> 5) << 6) | ((pixels[i + 1] >> 5) << 3) | (pixels[i + 2] >> 5);
    const bin = bins.get(key) || [0, 0, 0, 0];
    bin[0] += pixels[i];
    bin[1] += pixels[i + 1];
    bin[2] += pixels[i + 2];
    bin[3]++;
    bins.set(key, bin);
  }
  const list = [...bins.values()].map(([r, g, b, n]) => ({ c: [r / n, g / n, b / n], n }));
  if (!list.length) return null;
  const total = list.reduce((a, b) => a + b.n, 0);
  const best = (score) => list.reduce((a, b) => (score(b) > score(a) ? b : a)).c;
  const share = (b) => Math.sqrt(b.n / total);
  // The colour people would name the cover by: vivid, neither black nor white, and not a speck.
  const mid = best((b) => share(b) * (0.05 + vividness(b.c) / 255) * (1 - Math.abs(lightness(b.c) - 128) / 160));
  const far = (c) => Math.hypot(c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]) / 441;
  const dark = best((b) => share(b) * (1 - lightness(b.c) / 255) ** 2);
  const light = best((b) => share(b) * (0.15 + lightness(b.c) / 255) * (0.3 + far(b.c)));
  return [atLightness(dark, Math.min(16, lightness(dark))), atLightness(mid, Math.min(150, Math.max(70, lightness(mid)))), atLightness(light, Math.max(215, lightness(light)))];
}

// ── Drawing ──

/** Draws the cover as an overlay. `size` is its height in pixels. Returns true while it turns. */
export function drawCover(ctx, o, { x, y, w, h, size, art, stamp, still = false }) {
  const pic = art?.picture;
  if (!pic) return false;
  const half = size / 2,
    alpha = ctx.globalAlpha,
    side = Math.min(pic.width, pic.height);
  const square = (left, top, s) => ctx.drawImage(pic, (pic.width - side) / 2, (pic.height - side) / 2, side, side, left, top, s, s);
  const circle = (r) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  };
  // 33 1/3 turns a minute, as a record has.
  const angle = still ? 0 : ((stamp / 1000) * (100 / 3) * Math.PI * 2) / 60;
  const record = () => {
    ctx.save();
    ctx.fillStyle = '#0b0b0d';
    circle(half);
    ctx.fill();
    ctx.lineWidth = Math.max(0.5, size * 0.002);
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    for (let i = 0; i < 12; i++) {
      circle(half * (0.48 + i * 0.042));
      ctx.stroke();
    }
    // Light on the grooves stays where the lamp is; only the label turns.
    for (const at of [-0.9, Math.PI - 0.9]) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, half * 0.97, at, at + 0.42);
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fill();
    }
    ctx.rotate(angle);
    circle(half * 0.42);
    ctx.clip();
    square(-half * 0.42, -half * 0.42, half * 0.84);
    ctx.restore();
    ctx.fillStyle = '#0b0b0d';
    circle(half * 0.025);
    ctx.fill();
  };
  ctx.save();
  if (o.style === 'backdrop') {
    const scale = Math.max(w / pic.width, h / pic.height) * 1.2;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(art.blurred, (w - pic.width * scale) / 2, (h - pic.height * scale) / 2, pic.width * scale, pic.height * scale);
    ctx.globalAlpha = alpha * 0.35;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = alpha;
  }
  ctx.translate(x, y);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = size * 0.06;
  if (o.style === 'vinyl') record();
  else if (o.style === 'round' || o.style === 'disc') {
    ctx.fillStyle = '#000000';
    circle(half);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.save();
    if (o.style === 'disc') ctx.rotate(angle * 3);
    circle(half);
    ctx.clip();
    square(-half, -half, size);
    if (o.style === 'disc') {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      circle(half * 0.3);
      ctx.fill();
      ctx.fillStyle = '#101418';
      circle(half * 0.13);
      ctx.fill();
    }
    ctx.restore();
  } else {
    if (o.style === 'sleeve') {
      ctx.save();
      ctx.translate(half * 0.9, 0);
      ctx.scale(0.94, 0.94);
      record();
      ctx.restore();
    }
    square(-half, -half, size);
  }
  ctx.restore();
  return !still && ['vinyl', 'disc', 'sleeve'].includes(o.style);
}

// ── The cover that is on now ──

const FADE = 1200;
/** Loads covers, and hands out the newest with its colours. */
export function createCoverArt({ onChange = () => {}, now = () => performance.now() } = {}) {
  let art = null,
    turn = 0,
    from = null,
    since = -1e9;
  const theme = () => {
    if (!art) return null;
    const k = Math.min(1, (now() - since) / FADE);
    return art.colours.map((c, i) => (from ? from[i].map((v, j) => v + (c[j] - v) * k) : c));
  };
  return {
    get art() {
      return art;
    },
    /** Nine numbers from 0 to 1 for the colour theme, or null without a cover. Changes fade over. */
    theme: () => theme()?.flat().map((v) => v / 255) || null,
    /** Shows a Blob, an address, or nothing. A later call wins over a slower earlier one. */
    async show(source) {
      const mine = ++turn;
      let next = null;
      if (source) {
        try {
          const blob = source instanceof Blob ? source : await fetch(source).then((r) => (r.ok ? r.blob() : null));
          const image = blob && (await createImageBitmap(blob));
          if (image) {
            const k = Math.min(1, SIDE / Math.max(image.width, image.height));
            const picture = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(image.width * k)), height: Math.max(1, Math.round(image.height * k)) });
            picture.getContext('2d').drawImage(image, 0, 0, picture.width, picture.height);
            image.close();
            // Drawn small and large again, which blurs it without a filter on every frame.
            const blurred = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }),
              small = blurred.getContext('2d');
            small.imageSmoothingQuality = 'high';
            small.drawImage(picture, 0, 0, 24, 24);
            const colours = coverColours(small.getImageData(0, 0, 24, 24).data);
            const wide = Object.assign(document.createElement('canvas'), { width: picture.width, height: picture.height }),
              c = wide.getContext('2d');
            c.filter = 'blur(' + Math.round(picture.width / 30) + 'px)';
            c.imageSmoothingQuality = 'high';
            c.drawImage(blurred, 0, 0, wide.width, wide.height);
            if (colours) next = { picture, blurred: wide, colours };
          }
        } catch {
          next = null; // Not a picture, or gone from the launcher: no cover then.
        }
      }
      if (mine !== turn) return;
      from = theme();
      since = now();
      art = next;
      onChange(art);
    },
  };
}
