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
