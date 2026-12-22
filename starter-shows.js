// What the Start window offers: starter shows by genre, the example shows and
// a blank show. Starters are built from the factory looks when they are opened,
// so nothing extra is downloaded. Pure, so it is unit tested in Node.
import { validateOverlays } from './overlays.js';

export const EXAMPLES = [
  ['courtyard-at-dusk', 'Courtyard at Dusk', 'Single projector'],
  ['lantern-rehearsal', 'Lantern Rehearsal', 'Four cues'],
  ['twin-arch', 'Twin Arch', 'Two projectors'],
  ['signal-gallery', 'Signal Gallery', 'Four-output wall'],
  ['kinetic-score', 'Kinetic Score', 'Four-output wall'],
  ['five-windows', 'Five Windows', 'Staggered five-output wall'],
];

const words = (id, name, text, place) => ({ id, kind: 'text', name, on: false, x: 0.5, y: 0.5, size: 0.1, text, ...place });
const lower = (id, title, subtitle, on = false) => ({ id, kind: 'lower', name: 'Lower third: ' + title, on, x: 0.05, y: 0.82, size: 0.055, title, subtitle });

// looks: [bank and number of a factory look, bars it stays, transition].
export const STARTERS = [
  {
    id: 'techno', name: 'Techno', detail: 'Steel, hard edges, tunnels', bpm: 134, fade: 0.5, controls: { intensity: 0.75, motion: 0.55 },
    looks: [['receding-arcades-007', 8], ['iris-machines-111', 8, 'dip-black'], ['percussion-tesserae-119', 8, 'bars'], ['cathode-atlas-068', 8, 'blend-difference'], ['echo-forge-052', 8, 'luma-in'], ['kinetic-louvres-100', 8, 'blinds'], ['feedback-halls-063', 8, 'iris'], ['bandpass-arcade-111', 8, 'dip-black']],
  },
  {
    id: 'house', name: 'House', detail: 'Warm windows, weaves and tiles', bpm: 124, fade: 1.5, controls: { intensity: 0.7, motion: 0.5 },
    looks: [['lantern-frontage-035', 8], ['inlaid-courts-049', 8, 'wipe-left'], ['kinetic-louvres-059', 8, 'iris'], ['shuttle-loom-051', 8, 'blend-screen'], ['doppler-chart-022', 8], ['harmonic-loom-057', 8, 'checker'], ['resonant-knots-065', 8, 'blend-add']],
  },
  {
    id: 'ambient', name: 'Ambient', detail: 'Ink, stars and slow landscapes', bpm: 72, fade: 5, curve: 'smooth', cueFade: 8, controls: { intensity: 0.5, motion: 0.22 },
    looks: [['ink-currents-106', 16], ['sidereal-loom-012', 16], ['spectral-traverse-108', 16], ['petri-gardens-039', 16], ['ink-currents-127', 16], ['porcelain-currents-116', 16], ['terrace-atlas-120', 16]],
  },
  {
    id: 'band', name: 'Live band', detail: 'Curtain, fire and a set to step through', bpm: 118, fade: 1.5, advance: 'manual', controls: { intensity: 0.7, motion: 0.45 },
    looks: [['proscenium-silks-110', 16, 'fade', 'Walk-in'], ['bandpass-arcade-094', 16, 'dip-black', 'Opener'], ['kinetic-studies-018', 16, 'fade', 'Verse'], ['echo-forge-110', 16, 'luma-in', 'Chorus'], ['spectral-traverse-070', 16, 'fade', 'Slow song'], ['orbital-engraving-009', 16, 'blend-add', 'Closer'], ['proscenium-silks-040', 16, 'fade', 'Bows']],
    overlays: [words('oband0name', 'Band name', 'YOUR BAND', { y: 0.45, size: 0.16, font: 'Impact, Haettenschweiler, sans-serif' }), lower('oband0song', '{cue}', '{show}')],
  },
  {
    id: 'stream', name: 'Stream', detail: 'Quiet backgrounds with starting, break and name cards', bpm: 96, fade: 1.5, advance: 'manual', controls: { intensity: 0.45, motion: 0.25 },
    looks: [['terrace-atlas-067', 16, 'fade', 'Starting soon'], ['spectral-traverse-091', 16, 'fade', 'Main'], ['receding-arcades-040', 16, 'fade', 'Guest'], ['crossing-wavefronts-074', 16, 'fade', 'Break'], ['proscenium-silks-040', 16, 'fade', 'Ending']],
    overlays: [
      words('ostream0soon', 'Starting soon', 'Starting soon', { y: 0.45, size: 0.13, on: true }),
      words('ostream0back', 'Break', 'Back in a moment', { y: 0.45, size: 0.13 }),
      lower('ostream0name', 'Your name', 'What you do'),
      { id: 'ostream0clock', kind: 'clock', name: 'Clock', on: true, x: 0.9, y: 0.08, size: 0.05 },
    ],
  },
  {
    id: 'wedding', name: 'Wedding', detail: 'Soft gold, petals and your names', bpm: 90, fade: 3, curve: 'smooth', controls: { intensity: 0.5, motion: 0.28 },
    looks: [['julia-jewels-017', 16], ['ink-currents-051', 16], ['fern-archives-097', 16], ['porcelain-currents-025', 16], ['crossing-wavefronts-033', 16], ['terrace-atlas-009', 16]],
    overlays: [words('owedding0name', 'Names', 'Alex & Sam', { y: 0.82, size: 0.1, font: 'Georgia, serif', on: true })],
  },
];

export const lookId = (look) => 'factory-v1-' + look;
const BASE_CONTROLS = { intensity: 0.65, scale: 0.5, motion: 0.4, hue: 0 };

// The venue belongs to the room, so a new show keeps the projector set-up,
// the program size and the network settings that are there now.
const shell = (name, { projection, network, resolution = 'hd' }) => ({
  format: 'eidolarium', version: 1, name, resolution, projection, ...(network && { network }), assets: [],
});

export function blankShow(room) {
  return { ...shell('Untitled show', room), fade: 1.5, scene: 'tidal-knot', controls: { ...BASE_CONTROLS }, cues: [] };
}

export function starterShow(id, room) {
  const s = STARTERS.find((x) => x.id === id);
  if (!s) throw new Error('That starter show does not exist.');
  const controls = { ...BASE_CONTROLS, ...s.controls };
  const bar = 240 / s.bpm;
  const cues = s.looks.map(([look, bars, transition, label]) => ({
    scene: lookId(look),
    controls: { ...controls },
    seconds: Math.max(1, Math.round(bars * bar)),
    ...(label && { label }),
    ...(transition && transition !== 'fade' && { transition }),
    ...(s.cueFade && { fade: s.cueFade }),
    ...(s.curve && { curve: s.curve }),
    ...(s.advance && { advance: s.advance }),
  }));
  return {
    ...shell(s.name + ' starter', room),
    fade: s.fade,
    scene: cues[0].scene,
    controls,
    cues,
    ...(s.overlays && { overlays: validateOverlays(s.overlays) }),
  };
}

// The show texts to offer under Recent shows: the newest copy of each show
// name, without the one that is open now. list: revisions, newest first.
export function recentShows(list, openName, limit = 6) {
  const seen = new Set([openName]);
  const out = [];
  for (const r of list) {
    const name = r.show || 'Studio session';
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({ id: r.id, name, at: r.at });
    if (out.length === limit) break;
  }
  return out;
}
