// Where each part of the studio is explained, and what its main controls do.
// Pure data and lookups, so the links are unit tested against docs/ in Node.

/** The anchor of a manual heading, as manual.js writes it. */
export const slug = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

// [selector, manual chapter, section heading or '']. The nearest match around
// a control wins; the order only matters for two matches on one element.
export const TOPICS = [
  ['#start-window', 'start', ''],
  ['#walkthrough', 'start', 'Walkthrough'],
  ['#first-run-host', 'start', 'Getting started checklist'],
  ['.audio-block', 'performing', 'Audio input'],
  ['.inspector', 'performing', 'Sliders'],
  ['.monitor', 'single-machine', 'Present here'],
  ['.library', 'preset-library', 'Find a look'],
  ['#scene-marks-host', 'performing', 'Scene marks and playlists'],
  ['#scene-params-host', 'performing', 'Scene parameters'],
  ['#performance-host', 'single-machine', 'Performance panel'],
  ['#clip-grid-host', 'performing', 'Clip layers'],
  ['#fx-looks-host', 'performing', 'Master effects'],
  ['#surface-host', 'performing', 'Control surface'],
  ['#scopes-host', 'performing', 'Performance and quality'],
  ['#now-playing-host', 'performing', 'Now playing'],
  ['#seq-host', 'performing', 'Tempo'],
  ['#moves-host', 'control-bridge', 'Control recorder'],
  ['#overlays-host', 'performing', 'Overlays'],
  ['#prompter', 'control-bridge', 'Teleprompter'],
  ['#stage-timers', 'control-bridge', 'Stage timers'],
  ['#stream-chat', 'performing', 'The chat of your stream takes part'],
  ['#captions-host', 'performing', 'Captions'],
  ['#karaoke-host', 'performing', 'Karaoke'],
  ['#time-left-host', 'performing', 'Time left'],
  ['#sent-host', 'control-bridge', 'What is sent out'],
  ['#sounds-host', 'performing', 'Sounds from code and pictures'],
  ['#play-host', 'performing', 'Play by hand'],
  ['#guests-host', 'performing', 'The audience joins in'],
  ['#paint-host', 'performing', 'Touch painting'],
  ['#ai-pictures-host', 'performing', 'AI pictures'],
  ['#ai-video-host', 'performing', 'AI video'],
  ['#data-host', 'performing', 'Live data'],
  ['#scripts-host', 'performing', 'Scripts'],
  ['#text-overlay-host', 'performing', 'Text and lyrics'],
  ['#performance-midi', 'midi', ''],
  ['details.capture-settings:has(#show-preflight-check)', 'performing', 'Show preflight'],
  ['details.capture-settings:has(#record-program)', 'performing', 'Recording'],
  ['.stage-layout-bar', 'performing', 'Live stage layout'],
  ['#live-panel', 'together', 'Edit a show together'],
  ['#live-people', 'together', 'Edit a show together'],
  ['#library-window', 'together', 'Shared library'],
  ['#nested-timelines', 'cue-performance', 'Put cues inside a cue'],
  ['#timeline-bar', 'cue-performance', 'Put cues inside a cue'],
  ['#cue-timeline', 'cue-performance', 'Work on the timeline'],
  ['#cue-list', 'performing', 'Cue timing'],
  ['#schedule', 'cue-performance', 'Open and close on a schedule'],
  ['#flow-order', 'cue-performance', 'Decide what happens at the end'],
  ['#stage-display', 'control-bridge', 'Stage display'],
  ['.plan-rig', 'projection-calibration', 'Plan the rig'],
  ['.connections', 'control-bridge', ''],
  ['#settings-page', 'single-machine', 'Settings page'],
  ['#mapping-page', 'projection-calibration', ''],
  ['#venue-page', 'plan', ''],
  ['#cues-page', 'cue-performance', ''],
  ['#presets-page', 'preset-library', ''],
  ['#workshop-page', 'workshop', ''],
  ['#editor-page', 'flame-lab', ''],
  ['#stage-page', 'performing', ''],
  ['body', 'single-machine', ''],
];

/** The manual page for the element: { url, title }. */
export function topicFor(el) {
  for (let node = el; node?.matches; node = node.parentElement)
    for (const [selector, doc, heading] of TOPICS) if (node.matches(selector)) return topic(doc, heading);
  return topic('single-machine', '');
}
export const topic = (doc, heading = '') => ({ url: 'manual.html#' + doc + (heading ? '/' + slug(heading) : ''), heading });

// What a control does, for the ones whose own label does not say it.
export const CONTROL_HELP = {
  '#play': 'Starts and pauses the picture. Outputs keep showing the last frame while paused.',
  '#blackout': 'Turns every output black at once. The show keeps running underneath.',
  '#still': 'Saves the program picture as an image. Format and size are under Settings, Stills and recording.',
  '#resolution': 'The size of the picture that is drawn and sent to every output.',
  '#audio-source': 'What the looks listen to: a microphone, a tab, this computer, a file or a stream.',
  '#open-output': 'Opens the picture in its own window. Drag it to the projector screen and double-click it for full screen.',
  '#show-name': 'The name of this show. It is used for exported files and saved revisions.',
  '#fade': 'How long one look takes to change into the next, unless a cue has its own time.',
  '#save': 'Saves this show to a file, with its video clips inside, to keep or to open elsewhere.',
  '#open': 'Opens a show file. The show that is open now is kept under Restore previous.',
  '#recover': 'Goes back to the show that was open before this one.',
  '#ui-depth': 'Simple view hides the workshop, lighting and advanced panels. Nothing is turned off.',
  '#quick-find-open': 'Finds any page, action, setting, cue or look by name.',
  '.scene-card': 'Puts this look on the stage, using the crossfade time.',
  '[data-axis]': 'Moves the chosen corner. Use small steps for fine alignment.',
  '[data-pin]': 'Drag this corner until the picture meets the edge of the real surface.',
  '[data-edge]': 'Fades this edge so it blends with the projector beside it.',
  'a[data-page="stage"]': 'Choose looks, shape them and send them to the outputs.',
  'a[data-page="presets"]': 'More than four thousand ready-made looks, with a private preview.',
  'a[data-page="workshop"]': 'Build your own look from layers.',
  'a[data-page="editor"]': 'Edit flame fractals and MilkDrop presets.',
  'a[data-page="cues"]': 'Put looks in order and step or run through them.',
  'a[data-page="mapping"]': 'Fit the picture to projectors, screens and objects.',
  'a[data-page="venue"]': 'Plan projectors, screens and lights in a 3D room.',
  'a[data-page="settings"]': 'Preferences for this computer.',
};
export function controlHelp(el) {
  for (const [selector, text] of Object.entries(CONTROL_HELP)) if (el.matches?.(selector)) return text;
  return '';
}

/** Joins a control's name and its help into one line, without saying a thing twice. */
export function helpText(name, ...details) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const parts = [];
  for (const part of [name, ...details].map(clean)) {
    if (!part) continue;
    const low = part.toLowerCase();
    if (parts.some((p) => p.toLowerCase().startsWith(low))) continue;
    // "Blackout" then "Blackout (B)": keep the longer one.
    const i = parts.findIndex((p) => low.startsWith(p.toLowerCase()));
    if (i >= 0) parts[i] = part;
    else parts.push(part);
  }
  if (!parts.length) return '';
  const [head, ...rest] = parts;
  return rest.length ? head.replace(/[.:…]+$/, '') + ': ' + rest.map((p) => (/[.!?…]$/.test(p) ? p : p + '.')).join(' ') : head;
}
