// "Add slides": each slide of a presentation becomes a picture of its own and a cue that
// shows it, with the speaker's notes in the cue.
import { CUE_SECONDS } from './cue-timing.js';
import { newArt, newLayer } from './artwork.js';
import { readZip } from './show-package.js';
import { MOST_CHARS } from './picture-sizes.js';
import { drawSlide } from './slides-draw.js';
import { readSlides } from './slides-file.js';

export const SLIDE_FILES = '.pptx,.ppsx,.potx,.pptm,.ppsm';
const MOST_FILE = 400 * 1048576;

/** The cue of one slide: with a time of its own it moves on by itself, else it waits for Go. */
export const slideCue = (scene, slide, number, controls) => ({
  scene,
  controls: { ...controls },
  seconds: Math.min(CUE_SECONDS[1], Math.max(CUE_SECONDS[0], Math.round((slide.seconds || 10) * 100) / 100)),
  ...(!slide.seconds && { advance: 'manual' }),
  label: (slide.title || 'Slide ' + number).slice(0, 72),
  ...(slide.notes && { notes: slide.notes.slice(0, 500) }),
});

/** `room` is how many bytes the show has left for all of them, `most` how many slides fit.
 * Opens a file and paints its slides one after the other: for await (const { slide, number, count, model, name } of slideScenes(file)). */
export async function* slideScenes(file, { width = 1920, room = 6e6, most = 64 } = {}) {
  if (file.size > MOST_FILE) throw new Error('This presentation is too large.');
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('This is an old .ppt file, or one with a password. Save it as .pptx without a password first.');
  if (head[0] !== 0x50 || head[1] !== 0x4b) throw new Error('This is not a presentation. Choose a .pptx file.');
  const deck = await readSlides(await readZip(file, { inflate: true })),
    pictures = new Map(),
    missing = new Set();
  for (const [name, blob] of deck.pictures)
    try {
      // The browser tells an SVG by its type alone.
      const image = /\.svg$/i.test(name) ? await svgImage(blob) : await createImageBitmap(blob);
      pictures.set(name, image);
    } catch {
      missing.add('pictures of the kind .' + name.replace(/^.*\./, ''));
    }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(16, Math.round((width * deck.height) / deck.width));
  const shown = deck.slides.map((slide, i) => ({ slide, number: i + 1 })).filter(({ slide }) => !slide.hidden),
    base = file.name.replace(/\.[^.]+$/, '');
  // An even share each, so that the last slides fit as well as the first.
  const share = Math.min(MOST_CHARS, room / Math.max(1, Math.min(most, shown.length)));
  try {
    for (const { slide, number } of shown.slice(0, most)) {
      for (const item of slide.items) if (item.missing) missing.add({ chart: 'charts', diagram: 'SmartArt' }[item.missing] || 'embedded objects');
      drawSlide(canvas, deck, slide, pictures);
      const layer = await newLayer('media'),
        name = (base + ' ' + number).slice(0, 96);
      layer.name = name;
      Object.assign(layer.settings, { source: 'image', image: await packed(canvas, name, share), fit: 'contain' });
      yield { slide, number, count: shown.length, name, model: { ...newArt(), layers: [layer] }, missing };
    }
  } finally {
    for (const p of pictures.values()) p.close?.();
  }
}
// The sharpest picture within `share` letters of text: quality goes first, then size.
async function packed(canvas, name, share) {
  let from = canvas;
  for (const [scale, quality] of [[1, 0.92], [1, 0.8], [1, 0.65], [0.75, 0.75], [0.67, 0.6], [0.5, 0.6], [0.35, 0.6]]) {
    if (scale < 1) {
      from = document.createElement('canvas');
      from.width = Math.max(1, Math.round(canvas.width * scale));
      from.height = Math.max(1, Math.round(canvas.height * scale));
      const g = from.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(canvas, 0, 0, from.width, from.height);
    }
    // A browser that cannot write WebP answers with PNG, which the show takes as well.
    const data = from.toDataURL('image/webp', quality);
    if (data.length <= share) return { name: name + (data.startsWith('data:image/webp') ? '.webp' : '.png'), data, width: from.width, height: from.height };
  }
  throw new Error('There is no room left in this show for the pictures of these slides.');
}
async function svgImage(blob) {
  const url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const c = document.createElement('canvas');
    c.width = image.naturalWidth || 600;
    c.height = image.naturalHeight || 600;
    c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
