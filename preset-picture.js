// The preset library's pictures: sheets of 4 x 4 looks, 480 x 270 each, made by
// tools/render-preset-thumbnails.cjs. Small sheets, so that a page of looks from
// many collections loads little more than what it shows.
export const SHEET = { width: 480, height: 270, columns: 4, looks: 16 };
export const sheetFile = (bank, index) => bank + '-' + Math.floor(index / SHEET.looks) + '.avif';
export function paintPresetPicture(box, bank, index) {
  const k = index % SHEET.looks,
    steps = SHEET.columns - 1;
  Object.assign(box.style, {
    backgroundImage: 'url("preset-thumbs/' + sheetFile(bank, index) + '")',
    backgroundSize: SHEET.columns * 100 + '% ' + SHEET.columns * 100 + '%',
    backgroundPosition: ((k % SHEET.columns) / steps) * 100 + '% ' + (Math.floor(k / SHEET.columns) / steps) * 100 + '%',
  });
}
