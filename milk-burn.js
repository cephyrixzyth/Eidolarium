// A picture burnt into whichever MilkDrop presets are running: it is drawn into
// the preset's own feedback for a moment, and the preset then pulls it apart
// with everything else. Presets in the second player only take the overlay.
import { attachSpriteFeedback } from './milk-sprite-feedback.js';

const SECONDS = 0.7;
let current = null,
  serial = 0;

/** Where the sprite stands for a picture at a place (fractions) and width on a deck. */
export function burnPose({ x, y, size }, picture, deck) {
  const largest = Math.max(deck.width, deck.height),
    side = Math.max(picture.width, picture.height);
  const scale = size * (side / picture.width) * (deck.width / largest);
  return { SpriteX: ((2 * x - 1) * deck.width) / largest, SpriteY: ((2 * y - 1) * deck.height) / largest, SpriteSX: scale - 1, SpriteSY: scale - 1 };
}

/** Burns a picture (a data URL) into the running presets, where its overlay lies. */
export async function burnPicture(url, { x, y, size }) {
  const mine = ++serial;
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (mine !== serial) return;
    const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth || 256, height: image.naturalHeight || 256 });
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    current = { id: mine, canvas, x, y, size, until: performance.now() + SECONDS * 1000 };
  } catch {
    /* The overlay itself still shows. */
  }
}

/** One player's side of it: call begin before a frame and end after it. */
export function createBurner(gl, renderer) {
  let id = 0,
    runtime = null;
  const drop = () => {
    runtime?.dispose();
    runtime = null;
  };
  return {
    begin(time) {
      const now = current && performance.now() < current.until ? current : null;
      if (!now) return drop();
      if (now.id !== id) {
        drop();
        id = now.id;
        const config = { SpriteColorKey: '0x000000', SpriteLayer: 3, SpriteBlend: 4, SpriteAlpha: 1, SpriteBurn: 1, SpriteRot: 0, SpriteSpeed: 0, SpriteRepeatX: 1, SpriteRepeatY: 1, ...burnPose(now, now.canvas, renderer) };
        runtime = attachSpriteFeedback(gl, renderer, { model: { config }, canvas: now.canvas });
      }
      runtime?.begin(time, 0);
    },
    end: () => runtime?.end(),
    dispose: drop,
  };
}
