// How large a picture embedded in a show may be: [longest side, bytes].
export const PICTURE_SIZES = [
  [1600, 256 * 1024],
  [2560, 640 * 1024],
  [3840, 1280 * 1024],
];
export const pictureBytes = (edge) => PICTURE_SIZES.find(([size]) => size === edge)[1];
export const MOST_EDGE = PICTURE_SIZES.at(-1)[0];
/** Characters of the largest picture as a data address. */
export const MOST_CHARS = Math.ceil(PICTURE_SIZES.at(-1)[1] / 3) * 4 + 100;
