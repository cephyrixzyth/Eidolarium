// What a lighting desk sees of the show over CITP (citp.py): the cues and the clip layers
// as libraries, with pictures.
const MAX_BYTES = 60000;

/** Cues first, then each clip layer. A number is also the DMX value that picks it. */
export function deskLibraries({ cues, layers, rows, protocol }) {
  const dmx = (to) => {
    const row = rows.find((r) => r.to === to && r.from === 'dmx');
    if (!row) return '';
    return protocol === 'sacn' ? 'BSRE1.31/' + row.universe + '/' + row.channel : 'ArtNet/' + (row.universe >> 8) + '/' + (row.universe & 255) + '/' + row.channel;
  };
  return [
    { name: 'Cues', dmx: dmx('cue'), items: cues.slice(0, 255).map((name, i) => ({ n: i + 1, name })) },
    ...layers.map((slots, l) => ({ name: 'Clips ' + (l + 1), dmx: dmx('clip.' + (l + 1)), items: slots.slice(0, 255).flatMap((name, i) => (name ? [{ n: i + 1, name }] : [])) })),
  ];
}
/** The largest size with this shape that fits, and as raw pixels into one message. */
export function pictureSize(w, h, maxW, maxH, raw) {
  let k = Math.min(maxW / w, maxH / h);
  if (raw) k = Math.min(k, Math.sqrt(MAX_BYTES / 3 / (w * h)));
  return [Math.max(1, Math.floor(w * k)), Math.max(1, Math.floor(h * k))];
}

/** find(library, n) resolves to an image source (a URL or a canvas), library 0 being the program. */
export function createDeskLibrary({ list, find }) {
  return async function answer(q) {
    if (q.kind === 'library') return { libraries: deskLibraries(list()) };
    let source = await find(q.library, q.n);
    if (!source) return {};
    if (typeof source === 'string') {
      const img = new Image();
      img.src = source;
      await img.decode();
      source = img;
    }
    const raw = q.format === 'RGB8';
    const [w, h] = pictureSize(source.naturalWidth || source.width, source.naturalHeight || source.height, q.width, q.height, raw);
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }),
      ctx = canvas.getContext('2d', { willReadFrequently: raw });
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    if (!raw) return { width: w, height: h, data: canvas.toDataURL('image/jpeg', 0.75).split(',')[1] };
    const { data } = ctx.getImageData(0, 0, w, h);
    let text = '';
    for (let i = 0; i < data.length; i += 4) text += String.fromCharCode(data[i], data[i + 1], data[i + 2]);
    return { width: w, height: h, data: btoa(text) };
  };
}
