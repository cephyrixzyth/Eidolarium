// A scene that starts in Ableton Live takes a cue or a clip column here. The
// script in ableton/Eidolarium sends its number and name (/eidolarium/live/scene).
export const SCENE_TAKES = [
  ['both', 'The cue with the same name, or else the same number'],
  ['name', 'The cue with the same name'],
  ['number', 'The cue with the same number'],
  ['column', 'The clip column with the same number'],
  ['off', 'Nothing'],
];
const fold = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** { cue } or { column }, counted from 0, or null when nothing here belongs to the scene. */
export function sceneTakes(how, { index, name }, cueNames) {
  if (how === 'column') return { column: index };
  if (how === 'name' || how === 'both') {
    // Live shows a tempo or time signature typed into the name: "Chorus 128 BPM".
    const wanted = [fold(name), fold(String(name ?? '').replace(/\b\d+(\.\d+)?\s*bpm\b|\b\d+\/\d+\b/gi, ''))].filter(Boolean);
    for (const w of wanted) {
      const cue = cueNames.findIndex((n) => fold(n) === w);
      if (cue >= 0) return { cue };
    }
  }
  return (how === 'number' || how === 'both') && index < cueNames.length ? { cue: index } : null;
}
