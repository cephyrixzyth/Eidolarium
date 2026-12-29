// Movable panels on the Scene workshop and the Cue list: the same Layout button,
// grips, widths and saved layouts as the Live stage (stage-layout.js).
import { mountStageLayout } from './stage-layout.js';

const order = (blocks) => blocks.map(([id]) => id);

const WORKSHOP_BLOCKS = [
  ['preview', 'Composition preview', '.ws-monitor'],
  ['layers', 'Layers', '.ws-stack'],
  ['controls', 'Layer controls', '.ws-inspector'],
];
export const WORKSHOP = {
  page: 'workshop',
  key: 'eidolarium.layout.workshop.v1',
  ids: 'workshop-',
  blocks: WORKSHOP_BLOCKS,
  presets: {
    Standard: { order: order(WORKSHOP_BLOCKS), widths: { preview: 4, layers: 2 } },
    'Controls beside': { order: ['preview', 'controls', 'layers'], widths: { preview: 3, controls: 3 } },
    'Large preview': { order: order(WORKSHOP_BLOCKS), widths: { layers: 2, controls: 4 } },
  },
  // The picture stays, and so does the panel with Take live.
  always: ['preview', 'layers'],
  fullWidth: [],
  minWidth: { preview: 3, controls: 3 },
  popOut: [],
};

const CUE_BLOCKS = [
  ['flow-order', 'Running order', '#flow-order'],
  ['stage-display', 'Stage display', '#stage-display'],
  ['prompter', 'Teleprompter', '#prompter'],
  ['timers', 'Stage timers', '#stage-timers'],
  ['run-through', 'Run-through check', '#run-through'],
  ['schedule', 'Schedule', '#schedule'],
  ['play-log', 'Play log', '#play-log-panel'],
  ['nested', 'Nested timelines', '#nested-timelines'],
  ['sounds', 'Cue sounds', '#cue-sounds'],
  ['clock', 'Show clock', '.cue-show-clock'],
  ['rehearsal', 'Rehearsal log', '#cue-rehearsal'],
  ['timeline', 'Timeline', '#cue-timeline'],
  ['cues', 'Cues', '#cue-list-block'],
];
const TOOLS = order(CUE_BLOCKS).filter((id) => !['timeline', 'cues'].includes(id));
export const CUES = {
  page: 'cues',
  key: 'eidolarium.layout.cues.v1',
  ids: 'cues-',
  blocks: CUE_BLOCKS,
  presets: {
    Standard: { order: order(CUE_BLOCKS) },
    'Cues first': { order: ['timeline', 'cues', ...TOOLS] },
    'Tools in two columns': { order: ['timeline', 'cues', ...TOOLS], widths: Object.fromEntries(TOOLS.map((id) => [id, 3])) },
    'Just the cues': { order: ['cues', 'timeline', ...TOOLS], hidden: ['timeline', ...TOOLS] },
  },
  always: ['cues'],
  fullWidth: [],
  minWidth: { timeline: 3, cues: 4, schedule: 3 },
  popOut: [],
};

export function mountPageLayouts({ workshop, cuePanel, notify }) {
  return [
    mountStageLayout({ page: workshop.querySelector('.ws-desk'), spec: WORKSHOP, notify, placeBar: (bar) => workshop.querySelector('.ws-toolbar').after(bar) }),
    mountStageLayout({ page: cuePanel, spec: CUES, notify, placeBar: (bar) => cuePanel.querySelector('.cue-settings').append(bar), after: cuePanel.querySelector('#show-flow-host') }),
  ];
}
