// Reads printed text from a picture with Tesseract (vendor/tesseract), in a
// worker on this computer. The reader (about 7 MB) loads the first time it is
// needed; no picture leaves the computer.
const HOME = new URL('./vendor/tesseract/', import.meta.url);
const WIDEST = 1100;
const SURE = 55;

/** The words the reader is sure of, line by line, from Tesseract's blocks. */
export function sureText(blocks, sure = SURE) {
  return (blocks || [])
    .flatMap((b) => b.paragraphs)
    .flatMap((p) => p.lines)
    .map((l) => l.words.filter((w) => w.confidence >= sure && /[\p{L}\p{N}]/u.test(w.text)).map((w) => w.text).join(' '))
    .filter(Boolean)
    .join('\n')
    .slice(0, 400);
}
/** Is the word or phrase in the text? Case, accents, line ends and double spaces do not matter. */
export function hasText(text, want) {
  const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
  return !!plain(want) && plain(text).includes(plain(want));
}

export function createTextReader({ load = () => import('./vendor/tesseract/tesseract.esm.min.js') } = {}) {
  let worker = null,
    busy = false,
    error = '',
    gone = false,
    canvas = null;
  async function start() {
    const { default: tesseract } = await load();
    const made = await tesseract.createWorker('eng', 1, {
      workerPath: new URL('worker.min.js', HOME).href,
      corePath: new URL('tesseract-core-simd-lstm.wasm.js', HOME).href,
      langPath: HOME.href.replace(/\/$/, ''),
      workerBlobURL: false,
      cacheMethod: 'none',
      errorHandler: () => {},
    });
    // Text spread over a picture, not a page.
    await made.setParameters({ tessedit_pageseg_mode: '11' });
    if (gone) return void made.terminate();
    worker = made;
  }
  return {
    get error() {
      return error;
    },
    /** Reads the part zone [x, y, width, height] (shares, from the top left) of a video or picture. null while it is busy. */
    async read(source, zone = [0, 0, 1, 1]) {
      if (busy || error || gone) return null;
      busy = true;
      try {
        if (!worker) await start();
        if (gone) return null;
        const w = source.videoWidth || source.width,
          h = source.videoHeight || source.height;
        if (!w || !h) return null;
        const sw = zone[2] * w,
          sh = zone[3] * h,
          scale = Math.min(3, WIDEST / Math.max(sw, sh));
        canvas ||= document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(sw * scale));
        canvas.height = Math.max(1, Math.round(sh * scale));
        canvas.getContext('2d').drawImage(source, zone[0] * w, zone[1] * h, sw, sh, 0, 0, canvas.width, canvas.height);
        const { data } = await worker.recognize(canvas, {}, { text: false, blocks: true });
        return gone ? null : sureText(data.blocks);
      } catch (e) {
        if (!gone) error = 'Text could not be read: ' + (e?.message || e || 'the reader did not start') + '.';
        return null;
      } finally {
        busy = false;
      }
    },
    dispose() {
      gone = true;
      worker?.terminate();
      worker = null;
    },
  };
}
