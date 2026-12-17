import { curveAt } from './cue-timing.js';
import { createGlTransitions } from './gl-transition.js';

// One shared WebGL canvas runs GL Transitions and luma wipes for every deck.
let shaderTransitions = null;
const usesShader = (type) => typeof type === 'string' && (type.startsWith('gl:') || type.startsWith('luma-'));

// 2D canvas composite operations for the blend transitions.
export const BLEND_MODES = {
  'blend-add': 'lighter',
  'blend-screen': 'screen',
  'blend-multiply': 'multiply',
  'blend-difference': 'difference',
  'blend-overlay': 'overlay',
};

// For a blend transition at eased progress k: which image is the base, which
// is blended over it, and how strongly. Up to half way the incoming image
// rises over the outgoing one; after it, the outgoing one sinks out of the
// incoming one. Both images are fully present at the midpoint.
export function blendStep(k) {
  return k < 0.5 ? { base: 'from', over: 'to', amount: k * 2 } : { base: 'to', over: 'from', amount: (1 - k) * 2 };
}

// Staggered wipes: band i of n starts a little after band i-1 and every band
// finishes by the end. Returns how far band i has changed (0..1) at progress k.
export const STAGGER = 0.6;
export function staggerAt(k, i, n, spread = STAGGER) {
  const start = n > 1 ? (spread * i) / (n - 1) : 0;
  return Math.min(1, Math.max(0, k * (1 + spread) - start));
}

// Draws one transition frame into `brush` (a 2D context of size w×h):
// `from` is the outgoing image, `to` the incoming one, p runs 0 → 1.
export function drawTransition(brush, from, to, p, type = 'fade', curve = 'linear', w, h) {
  const k = curveAt(curve, p);
  if (usesShader(type) && typeof document !== 'undefined') {
    shaderTransitions ||= createGlTransitions();
    if (shaderTransitions.draw(brush, from, to, k, type, w, h)) return;
    type = 'fade'; // still loading or unavailable: crossfade instead
  }
  brush.save();
  switch (type) {
    case 'dip-black':
    case 'dip-white': {
      brush.fillStyle = type === 'dip-black' ? '#000' : '#fff';
      brush.fillRect(0, 0, w, h);
      brush.globalAlpha = k < 0.5 ? 1 - k * 2 : (k - 0.5) * 2;
      brush.drawImage(k < 0.5 ? from : to, 0, 0, w, h);
      break;
    }
    case 'wipe-left':
    case 'wipe-right':
    case 'wipe-down': {
      brush.drawImage(from, 0, 0, w, h);
      brush.beginPath();
      if (type === 'wipe-left') brush.rect(w * (1 - k), 0, w * k, h);
      else if (type === 'wipe-right') brush.rect(0, 0, w * k, h);
      else brush.rect(0, 0, w, h * k);
      brush.clip();
      brush.drawImage(to, 0, 0, w, h);
      break;
    }
    case 'iris': {
      brush.drawImage(from, 0, 0, w, h);
      brush.beginPath();
      brush.arc(w / 2, h / 2, Math.hypot(w, h) * 0.5 * k, 0, Math.PI * 2);
      brush.clip();
      brush.drawImage(to, 0, 0, w, h);
      break;
    }
    case 'blinds':
    case 'bars':
    case 'checker': {
      brush.drawImage(from, 0, 0, w, h);
      brush.beginPath();
      if (type === 'checker') {
        const cols = 8,
          rows = Math.max(1, Math.round((8 * h) / w)),
          cw = w / cols,
          ch = h / rows;
        for (let y = 0; y < rows; y++)
          for (let x = 0; x < cols; x++) {
            // Two passes: the dark squares, then the light ones.
            const t = staggerAt(k, (x + y) % 2, 2, 0.8);
            brush.rect(x * cw + (cw * (1 - t)) / 2, y * ch + (ch * (1 - t)) / 2, cw * t, ch * t);
          }
      } else {
        const n = 10,
          across = type === 'blinds',
          band = (across ? w : h) / n;
        for (let i = 0; i < n; i++) {
          const t = staggerAt(k, i, n);
          if (across) brush.rect(i * band, 0, band * t, h);
          else brush.rect(0, i * band, w, band * t);
        }
      }
      brush.clip();
      brush.drawImage(to, 0, 0, w, h);
      break;
    }
    case 'slide': {
      brush.drawImage(from, -w * k, 0, w, h);
      brush.drawImage(to, w * (1 - k), 0, w, h);
      break;
    }
    case 'blend-add':
    case 'blend-screen':
    case 'blend-multiply':
    case 'blend-difference':
    case 'blend-overlay': {
      const step = blendStep(k);
      const image = { from, to };
      brush.drawImage(image[step.base], 0, 0, w, h);
      brush.globalCompositeOperation = BLEND_MODES[type];
      brush.globalAlpha = step.amount;
      brush.drawImage(image[step.over], 0, 0, w, h);
      break;
    }
    default: {
      brush.drawImage(from, 0, 0, w, h);
      brush.globalAlpha = k;
      brush.drawImage(to, 0, 0, w, h);
    }
  }
  brush.restore();
}
