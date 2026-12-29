// Many small lights, balls, discs or squares at once: each colour is drawn once
// into a sheet of little pictures and stamped from there.
import { colorAt } from './lab-form.js';

export const LOOKS = { light: 'Lights', ball: 'Balls', disc: 'Discs', square: 'Squares' };
const CELL = 32,
  SIDE = 64; // little pictures in a row of the sheet: 64 × 64 colours of 4 bits each

const css = (n, a = 1) => 'rgba(' + [n >> 8, (n >> 4) & 15, n & 15].map((v) => v * 17).join() + ',' + a + ')';
export const pack = (r, g, b) => (Math.round(r / 17) << 8) | (Math.round(g / 17) << 4) | Math.round(b / 17);
// Turned around the grey axis by a share of the whole circle.
export function turnHue([r, g, b], hue) {
  if (!hue) return [r, g, b];
  const c = Math.cos(hue * Math.PI * 2),
    k = (1 - c) / 3,
    s = Math.sin(hue * Math.PI * 2) / Math.sqrt(3),
    fit = (v) => Math.max(0, Math.min(255, v));
  return [
    fit(r * (c + k) + g * (k - s) + b * (k + s)),
    fit(r * (k + s) + g * (c + k) + b * (k - s)),
    fit(r * (k - s) + g * (k + s) + b * (c + k)),
  ];
}
// 64 packed colours along a palette.
export const along = (palette, hue = 0) => Uint16Array.from({ length: 64 }, (_, i) => pack(...turnHue(colorAt(palette, i / 63), hue)));

// steady keeps the sheet in plain memory, where a hiccup of the graphics chip can't blank
// it: for pictures that are drawn once and kept, such as an export.
export function createDots({ steady = false } = {}) {
  const sheet = document.createElement('canvas'),
    g = sheet.getContext('2d', { willReadFrequently: steady }),
    drawn = new Uint8Array(SIDE * SIDE);
  let look = null;
  // After a reset of the graphics chip the sheet comes back blank.
  sheet.addEventListener?.('contextrestored', () => drawn.fill(0));
  sheet.width = sheet.height = CELL * SIDE;
  function make(n) {
    const x = (n % SIDE) * CELL + CELL / 2,
      y = Math.floor(n / SIDE) * CELL + CELL / 2,
      r = CELL / 2 - 1;
    drawn[n] = 1;
    if (look === 'square') {
      g.fillStyle = css(n);
      g.fillRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
      return;
    }
    const fill = g.createRadialGradient(x - (look === 'ball' ? r * 0.35 : 0), y - (look === 'ball' ? r * 0.35 : 0), 0, x, y, r);
    if (look === 'light') {
      fill.addColorStop(0, 'rgba(255,255,255,1)');
      fill.addColorStop(0.16, css(n, 0.95));
      fill.addColorStop(0.4, css(n, 0.3));
      fill.addColorStop(1, css(n, 0));
    } else if (look === 'ball') {
      fill.addColorStop(0, 'rgba(255,255,255,1)');
      fill.addColorStop(0.35, css(n));
      fill.addColorStop(1, css(((n >> 9) << 8) | (((n >> 5) & 7) << 4) | ((n >> 1) & 7)));
    } else fill.addColorStop(0, css(n));
    g.fillStyle = fill;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  return {
    begin(next) {
      if (next === look) return;
      look = next;
      g.clearRect(0, 0, sheet.width, sheet.height);
      drawn.fill(0);
    },
    // r is how far the dot reaches from its middle, glow included.
    put(to, n, x, y, r) {
      if (!drawn[n]) make(n);
      to.drawImage(sheet, (n % SIDE) * CELL, Math.floor(n / SIDE) * CELL, CELL, CELL, x - r, y - r, r * 2, r * 2);
    },
    dispose() {
      sheet.width = sheet.height = 1;
    },
  };
}

// What the last frame leaves behind: `trail` 0 clears it, 1 keeps nearly all.
export function fade(g, w, h, trail, dt) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  if (trail <= 0) return g.clearRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-out';
  // Never so weak that eight-bit pixels stop fading and leave a ghost.
  g.fillStyle = 'rgba(0,0,0,' + Math.max(0.02, 1 - Math.exp(-dt / (0.02 + trail * trail * 1.6))) + ')';
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
}
