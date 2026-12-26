// Colour contrast checks (WCAG 2.x relative luminance).

// WCAG contrast ratio of two #rrggbb colours (1 to 21).
export function contrastRatio(a, b) {
  const lum = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    if (!m) return null;
    const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const x = lum(a),
    y = lum(b);
  if (x === null || y === null) return null;
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// The ink that reads best on a colour, for words on an accent button.
export const inkOn = (colour) => (contrastRatio(colour, '#000000') >= contrastRatio(colour, '#ffffff') ? '#000000' : '#ffffff');

// A warning when the accent colour is hard to see on the studio background:
// focus rings, selected states and sliders use it, so it needs 3:1 (WCAG 1.4.11).
export const STUDIO_BACKGROUND = '#101214';
export function accentWarning(accent, background = STUDIO_BACKGROUND) {
  // A theme may write its background short, as #rgb.
  background = background.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
  const ratio = contrastRatio(accent, background);
  if (ratio === null || ratio >= 3) return '';
  return 'Contrast ' + ratio.toFixed(1) + ':1 against the background. Focus rings and selected controls need at least 3:1 to stay visible; pick a ' + (contrastRatio(background, '#ffffff') > contrastRatio(background, '#000000') ? 'lighter' : 'darker') + ' colour.';
}
