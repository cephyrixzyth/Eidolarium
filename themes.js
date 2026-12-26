// The colour themes (Settings › Interface › Theme). Their colours are in
// theme.css under the same ids, and ui-boot.js puts the chosen one on the page.
export const DEFAULT_THEME = 'prism';
export const THEMES = [
  { id: 'prism', name: 'Prism', about: 'Warm amber on neutral graphite.' },
  { id: 'aurora', name: 'Aurora', about: 'Green on night blue, the look Oneirodex starts with.' },
  { id: 'tape-room', name: 'Tape Room', about: 'Copper on walnut, the look Audiotheca starts with.' },
  { id: 'patch-bay', name: 'Patch Bay', about: 'A mint trace on dark green.' },
  { id: 'listening-room', name: 'Listening Room', about: 'Pale blue in a midnight room.' },
  { id: 'afterglow', name: 'Afterglow Arcade', about: 'Marquee pink on plum.' },
  { id: 'deep-space', name: 'Deep Space Media', about: 'Silver blue on near black.' },
  { id: 'mosslight', name: 'Mosslight', about: 'Moss green in a dim glasshouse.' },
  { id: 'graphite', name: 'Graphite Studio', about: 'Paper white on concrete, with no colour of its own.' },
  { id: 'true-black', name: 'True Black', about: 'The amber on pure black, for a dark booth.' },
  { id: 'daylight', name: 'Daylight', about: 'Dark ink on paper, for setting up with the house lights on.' },
];
export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
export const themePicture = (id) => 'thumbs/theme-' + themeById(id).id + '.webp';
