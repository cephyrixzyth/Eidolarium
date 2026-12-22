// Masks strong language in scene names. Many community presets carry names that
// do not belong on a screen a client or a school can see. Pure logic.
const WORDS = [
  'motherf\\w*', '\\w*fuck\\w*', 'fck\\w*', '\\w*shit\\w*', 'cunt\\w*', 'bitch\\w*', 'bastard\\w*', 'asshole\\w*', 'arsehole\\w*', 'dick(?:head|s)?', 'cock(?:s|suck\\w*)?',
  'puss(?:y|ies)', 'tits?', 'boobs?', 'wank\\w*', 'whore\\w*', 'slut\\w*', 'porn\\w*', 'orgasm\\w*', 'penis\\w*', 'vagina\\w*', 'nigg\\w*', 'fag(?:s|got\\w*)?', 'retard(?:s|ed)?', 'rape[sd]?', 'cocaine', 'heroin',
];
const PATTERN = new RegExp('(?<![a-z])(?:' + WORDS.join('|') + ')(?![a-z])', 'gi');
/** The name with strong words shown as their first letter and dots. */
export const cleanName = (name) => String(name).replace(PATTERN, (w) => w[0] + '•'.repeat(Math.min(6, w.length - 1)));

/** Shows or hides the real names of imported scenes. The real name stays with the scene and is what a show saves. */
export function tidyNames(scenes, on) {
  let changed = false;
  for (const s of scenes) {
    const real = s.realName ?? s.name;
    const shown = on ? cleanName(real) : real;
    if (shown !== s.name) {
      s.name = shown;
      changed = true;
    }
    if (shown !== real) s.realName = real;
    else delete s.realName;
  }
  return changed;
}
