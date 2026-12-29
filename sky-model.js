// Where the sun, the moon, the planets and the stars stand, worked out from the
// moment and the place. Good to a tenth of a degree or so between 1900 and 2100,
// which is a fifth of the width of the moon. Angles in degrees unless said.
const RAD = Math.PI / 180;
const DAY = 86400000;
const J2000 = Date.UTC(2000, 0, 1, 12);
const sin = (d) => Math.sin(d * RAD),
  cos = (d) => Math.cos(d * RAD);
/** Centuries since the start of 2000, for a time in milliseconds. */
export const century = (ms) => (ms - J2000 + 69000) / DAY / 36525; // 69 s: clocks run behind the planets
const TILT = 23.43928;

// Keplerian elements of JPL for 1800 to 2050: a, e, i, L, long. perihelion, node, and their change in a century.
const ORBITS = {
  Mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593, 0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  Venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255, 0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  Earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0, 0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  Mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891, 0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  Jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909, -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  Saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448, -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  Uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503, -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
  Neptune: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574, 0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
};
export const PLANETS = {
  Mercury: { color: '#d9cbb8', mag: 0.2 },
  Venus: { color: '#fff6dc', mag: -4.1 },
  Mars: { color: '#ff9a62', mag: 0.6 },
  Jupiter: { color: '#ffe9c4', mag: -2.3 },
  Saturn: { color: '#f5dfa6', mag: 0.6 },
  Uranus: { color: '#b6f0f2', mag: 5.7 },
  Neptune: { color: '#8fb4ff', mag: 7.8 },
};
// Place around the sun, in the plane of the earth's way.
function around(name, t) {
  const o = ORBITS[name],
    [a, e, i, l, w, n] = [0, 1, 2, 3, 4, 5].map((k) => o[k] + o[k + 6] * t);
  const m = ((((l - w) % 360) + 540) % 360) - 180;
  let big = m + (e / RAD) * sin(m);
  for (let k = 0; k < 6; k++) big += (m - (big - (e / RAD) * sin(big))) / (1 - e * cos(big));
  const x = a * (cos(big) - e),
    y = a * Math.sqrt(1 - e * e) * sin(big),
    p = w - n;
  return [
    (cos(p) * cos(n) - sin(p) * sin(n) * cos(i)) * x + (-sin(p) * cos(n) - cos(p) * sin(n) * cos(i)) * y,
    (cos(p) * sin(n) + sin(p) * cos(n) * cos(i)) * x + (-sin(p) * sin(n) + cos(p) * cos(n) * cos(i)) * y,
    sin(p) * sin(i) * x + cos(p) * sin(i) * y,
  ];
}
const toEquator = ([x, y, z]) => [x, y * cos(TILT) - z * sin(TILT), y * sin(TILT) + z * cos(TILT)];
const unit = (v) => {
  const n = Math.hypot(...v);
  return v.map((c) => c / n);
};
/** A direction in the sky from right ascension and declination. */
export const direction = (ra, dec) => [cos(dec) * cos(ra), cos(dec) * sin(ra), sin(dec)];
export const angleBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / RAD;

export function sunAt(t) {
  return unit(toEquator(around('Earth', t).map((c) => -c)));
}
export function planetAt(name, t) {
  const e = around('Earth', t);
  let p = around(name, t);
  // Seen where it was when its light left.
  const far = Math.hypot(...p.map((c, k) => c - e[k]));
  p = around(name, t - (far * 0.0057755) / 36525);
  return unit(toEquator(p.map((c, k) => c - e[k])));
}
// The larger terms of the moon's way: degrees, with D, M, M', F.
const MOON_LONG = [[6.288774, 0, 0, 1, 0], [1.274027, 2, 0, -1, 0], [0.658314, 2, 0, 0, 0], [0.213618, 0, 0, 2, 0], [-0.185116, 0, 1, 0, 0], [-0.114332, 0, 0, 0, 2], [0.058793, 2, 0, -2, 0], [0.057066, 2, -1, -1, 0], [0.053322, 2, 0, 1, 0], [0.045758, 2, -1, 0, 0], [-0.040923, 0, 1, -1, 0], [-0.03472, 1, 0, 0, 0], [-0.030383, 0, 1, 1, 0], [0.015327, 2, 0, 0, -2], [0.01098, 0, 0, 1, -2], [0.010675, 4, 0, -1, 0], [0.010034, 0, 0, 3, 0]];
const MOON_LAT = [[5.128122, 0, 0, 0, 1], [0.280602, 0, 0, 1, 1], [0.277693, 0, 0, 1, -1], [0.173237, 2, 0, 0, -1], [0.055413, 2, 0, -1, 1], [0.046271, 2, 0, -1, -1], [0.032573, 2, 0, 0, 1], [0.017198, 0, 0, 2, 1]];
export function moonAt(t) {
  const long = 218.3164477 + 481267.88123421 * t,
    d = 297.8501921 + 445267.1114034 * t,
    m = 357.5291092 + 35999.0502909 * t,
    a = 134.9633964 + 477198.8675055 * t,
    f = 93.272095 + 483202.0175233 * t;
  const sum = (list) => list.reduce((s, [c, i, j, k, l]) => s + c * sin(i * d + j * m + k * a + l * f), 0);
  // Counted from the equinox of the day; the stars here from that of 2000.
  const l = long + sum(MOON_LONG) - 1.39697 * t,
    b = sum(MOON_LAT);
  return toEquator([cos(b) * cos(l), cos(b) * sin(l), sin(b)]);
}
/** How much of the moon is lit (0 to 1), and whether it grows. */
export function moonPhase(t) {
  const [m, s] = [moonAt(t), sunAt(t)];
  const later = angleBetween(moonAt(t + 0.02 / 36525), sunAt(t + 0.02 / 36525)),
    now = angleBetween(m, s);
  return { lit: (1 - cos(now)) / 2, grows: later > now };
}
/** The turning of the sky over a place: which right ascension stands in the south, in degrees. */
export const siderealAngle = (ms, lon) => {
  const days = (ms - J2000) / DAY;
  return (((280.46061837 + 360.98564736629 * days - 1.2812 * (days / 36525) + lon) % 360) + 360) % 360;
};
/** Turns a direction among the stars into [east, north, up] at the place. */
export function horizon(ms, { lat, lon }) {
  const a = siderealAngle(ms, lon),
    [ca, sa, cl, sl] = [cos(a), sin(a), cos(lat), sin(lat)];
  return ([x, y, z]) => {
    const south = ca * x + sa * y;
    return [ca * y - sa * x, cl * z - sl * south, sl * z + cl * south];
  };
}
export const altitude = ([, , up]) => Math.asin(Math.max(-1, Math.min(1, up))) / RAD;
export const azimuth = ([e, n]) => ((Math.atan2(e, n) / RAD) + 360) % 360;

/** Puts a direction [east, north, up] on the picture: [x, y] with 1 = half the height, or null. */
export function projector({ view, toward, height, field, turn }) {
  if (view === 'dome')
    return ([e, n, u]) => {
      if (u < -0.02) return null;
      const flat = Math.hypot(e, n),
        r = Math.atan2(flat, u) / (Math.PI / 2),
        // Looking up, east lies left of north.
        a = Math.atan2(-e, n) + turn * RAD;
      return flat < 1e-9 ? [0, 0] : [Math.sin(a) * r, -Math.cos(a) * r];
    };
  const f = [sin(toward) * cos(height), cos(toward) * cos(height), sin(height)],
    right = [cos(toward), -sin(toward), 0],
    up = [-sin(toward) * sin(height), -cos(toward) * sin(height), cos(height)];
  const k = 1 / Math.tan((field * RAD) / 4),
    [ct, st] = [cos(turn), sin(turn)];
  return (v) => {
    const dot = (a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
      deep = 1 + dot(f);
    if (deep < 0.12) return null;
    const x = (dot(right) / deep) * k,
      y = (-dot(up) / deep) * k;
    return [x * ct - y * st, x * st + y * ct];
  };
}
/** Showers of shooting stars: name, day of the year of the peak, days around it, most in an hour, where from. */
export const SHOWERS = [
  ['Quadrantids', 3, 2, 110, 230, 49], ['Lyrids', 112, 4, 18, 271, 34], ['Eta Aquariids', 126, 9, 50, 338, -1], ['Delta Aquariids', 211, 9, 25, 340, -16], ['Perseids', 224, 7, 100, 48, 58],
  ['Orionids', 294, 7, 20, 95, 16], ['Leonids', 321, 4, 15, 152, 22], ['Geminids', 348, 4, 150, 112, 33], ['Ursids', 356, 2, 10, 217, 76],
];
/** What falls at this moment: { rate in an hour, from: direction or null, name }. */
export function shower(ms) {
  const d = new Date(ms),
    day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1;
  let best = { rate: 6, from: null, name: '' };
  for (const [name, peak, wide, most, ra, dec] of SHOWERS) {
    const off = Math.min(Math.abs(day - peak), 365 - Math.abs(day - peak)),
      rate = most * Math.exp(-((off / wide) ** 2) * 2);
    if (rate > best.rate) best = { rate, from: direction(ra, dec), name };
  }
  return best;
}
/** The colour of a star by its B−V index, as [r, g, b]. */
export function starColour(bv) {
  const t = Math.max(-0.4, Math.min(2, bv));
  const k = 4600 * (1 / (0.92 * t + 1.7) + 1 / (0.92 * t + 0.62)); // Ballesteros: the heat of the star
  const h = k / 100;
  const fit = (v) => Math.max(0, Math.min(255, v));
  return h <= 66
    ? [255, fit(99.47 * Math.log(h) - 161.12), h <= 19 ? 0 : fit(138.52 * Math.log(h - 10) - 305.04)]
    : [fit(329.7 * (h - 60) ** -0.1332), fit(288.12 * (h - 60) ** -0.0755), 255];
}
