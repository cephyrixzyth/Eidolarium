// The walkthrough: a tour of the whole studio, a second one about running the
// server or this computer, and the window that offers both the first time.
// The notes themselves are shown by createGuide in first-run.js.
import { icon } from './icons.js';

// Each stop: id, part (its chapter), page, target, title, say. Optional:
// scene opens a window for the stop, when says who gets it, and text(who) gives
// other words for some people. Stops whose target is not on show are passed over.
const signedIn = (who) => who.signedIn;
// The Simple view takes these pages out of the menu, though their address still works.
const full = (who) => !who.simple;

export const STUDIO_TOUR = [
  { id: 'rail', part: 'Finding your way', page: 'stage', target: '.rail nav', title: 'The pages', say: 'Every page is here. Changing page never touches the picture your audience sees.' },
  { id: 'show-name', part: 'Finding your way', page: 'stage', target: '#show-name', title: 'Your show', say: 'One show is open at a time. Give it a name here. It is saved in this browser as you work.' },
  { id: 'depth', part: 'Finding your way', page: 'stage', target: '#ui-depth', title: 'Simple or Full', say: 'Simple view hides the advanced pages and panels. Nothing is turned off, and you can switch back at any time.' },
  { id: 'find', part: 'Finding your way', page: 'stage', target: '#quick-find-open', title: 'Quick find', say: 'Press Ctrl+K and type what you want: a look, a page, a setting or an action.' },

  { id: 'program', part: 'Live stage', page: 'stage', target: '.monitor', title: 'The program', say: 'This is the picture your audience sees. Everything you do lands here first.' },
  { id: 'blackout', part: 'Live stage', page: 'stage', target: '#blackout', title: 'Blackout', say: 'Turns every output black at once, and back again. The B key does the same.' },
  { id: 'looks', part: 'Live stage', page: 'stage', target: '.library', title: 'Looks', say: 'Click a look to put it on the stage. It crossfades from the one before.' },
  { id: 'shape', part: 'Live stage', page: 'stage', target: '#parameters', title: 'Shape it', say: 'These sliders change the look while it plays. Right-click one to animate it or to tie it to the music.' },
  { id: 'sound', part: 'Live stage', page: 'stage', target: '.audio-block', title: 'Sound', say: 'Looks move with the sound you choose here: a microphone, a browser tab, a file or a stream. The internal pulse stands in until you do.' },
  { id: 'performance', part: 'Live stage', page: 'stage', target: '#performance-host', title: 'Performance', say: 'Macros, snapshots and movement for playing the picture by hand.' },
  { id: 'midi', part: 'Live stage', page: 'stage', target: '#performance-midi', title: 'Controllers', say: 'Connect a MIDI controller, press Learn beside a control and move a knob.' },
  { id: 'overlays', part: 'Live stage', page: 'stage', target: '#overlays-host', title: 'Overlays', say: 'Put titles, logos, clocks and countdowns over any look.' },
  { id: 'record', part: 'Live stage', page: 'stage', target: '.capture-settings:has(#record-program)', title: 'Record and go live', say: 'Open this to record the program to a video file, or to stream it.' },

  { id: 'presets', part: 'Making looks', page: 'presets', target: '#presets-page', title: 'Preset library', say: 'More than four thousand looks to browse. The preview here is private until you send one to the stage.' },
  { id: 'workshop', part: 'Making looks', page: 'workshop', target: '#workshop-page', when: full, title: 'Scene workshop', say: 'Make looks of your own from pictures, video, 3D models, shaders, text and more.' },
  { id: 'editor', part: 'Making looks', page: 'editor', target: '#editor-page', when: full, title: 'Preset editor', say: 'Take a flame look apart and change how it is built.' },

  { id: 'add-cue', part: 'Building a show', page: 'cues', target: '#add-cue', title: 'Add cues', say: 'Set up a look on the Live stage, then add it here. A show is a list of these cues.' },
  { id: 'go', part: 'Building a show', page: 'cues', target: '#cue-next', title: 'Go', say: 'Takes the next cue with a crossfade. Run sequence beside it plays the list on its own times.' },
  { id: 'cue-list', part: 'Building a show', page: 'cues', target: '#cue-list', title: 'The cue list', say: 'Change the order, the length and the fade of each cue here.' },
  { id: 'lock', part: 'Building a show', page: 'cues', target: '#show-lock', title: 'Lock the show', say: 'Lock the list before the doors open, so a slip of the hand cannot change it.' },

  { id: 'mapping', part: 'On the screens', page: 'mapping', target: '.mp-stage', title: 'Projection', say: 'Drag the corners to fit the picture to a wall, a screen or a box. Use one output for each projector.' },
  { id: 'venues', part: 'On the screens', page: 'mapping', target: '#venue-layouts', title: 'Venue layouts', say: 'Start from a festival stage, a club, an arena or a building front instead of an empty map.' },
  { id: 'plan', part: 'On the screens', page: 'venue', target: '#venue-page', when: full, title: 'Plan', say: 'Draw the room in 3D and work out where projectors, screens and lights go before you are there.' },
  { id: 'output', part: 'On the screens', page: 'stage', target: '#open-output', title: 'Open an output', say: 'Opens the picture in its own window. Drag it to the projector screen and double-click it for full screen.' },
  { id: 'present', part: 'On the screens', page: 'stage', target: '#present-here', title: 'Only one screen?', say: 'Present here fills this screen with the show. Escape brings the studio back.' },

  { id: 'export', part: 'Keeping your work', page: 'stage', target: '#save', title: 'Export the show', say: 'Saves the show as a file, to keep for good or to open on another computer.' },
  { id: 'revisions', part: 'Keeping your work', page: 'stage', target: '#revisions-open', title: 'Revisions', say: 'Earlier versions of your show. Go back to one if something went wrong.' },
  { id: 'my-shows', part: 'Keeping your work', page: 'stage', target: '#account-shows', when: signedIn, title: 'My shows', say: 'The show you are working on follows you to any browser you sign in to. Save a show here to keep it on the server as well.' },
  { id: 'save-account', part: 'Keeping your work', page: 'stage', scene: 'shows', target: '.account-save', when: signedIn, title: 'Save, share, edit together', say: 'Save the open show with this button. Each saved show then has Share, and Edit together for working on it with others at the same time.' },
  { id: 'own-account', part: 'Keeping your work', page: 'stage', scene: 'shows', target: '#account-dialog footer', when: signedIn, title: 'Your account', say: 'Change your password, see which devices are signed in as you, and sign out.' },
  { id: 'library', part: 'Keeping your work', page: 'stage', target: '#library-open', title: 'Shared library', say: 'Keep looks and shows to use again, and take ones that other people offer.' },

  { id: 'settings', part: 'Settings and help', page: 'settings', target: '#settings-search', title: 'Settings', say: 'Every preference for this browser is here. Type a word to find a setting.' },
  { id: 'help', part: 'Settings and help', page: 'stage', target: '#help-line', title: 'Help as you work', say: 'This line says what the control under the pointer does. Hold Alt for more, or press F1 to open the manual there.' },
  { id: 'again', part: 'Settings and help', page: 'stage', target: '#start-open', title: 'Start here again', say: 'Starter shows, venue layouts, this walkthrough and your checklist are always under Start.' },
];

const admin = (who) => who.admin;
const alone = (who) => who.owner;

// For an administrator, or for anybody where the studio runs without sign-in.
export const SERVER_TOUR = [
  { id: 'people', part: 'People', page: 'stage', scene: 'people', target: '.account-people form', when: admin, title: 'Add people', say: 'Type a name and a first password, then give them both. Tick Administrator only for someone who may add and remove people too.' },
  { id: 'people-list', part: 'People', page: 'stage', scene: 'people', target: '.account-people .account-list', when: admin, title: 'Who can sign in', say: 'If people may sign up themselves, let them in here. Give someone a new password, which also signs them out everywhere. Remove deletes a person together with their saved shows.' },
  { id: 'open-door', part: 'People', page: 'stage', target: '.workspace-status', when: alone, title: 'There is no sign-in here', say: 'Anyone who can open this address can use the studio, and shows stay in each browser. To give everyone their own name and saved shows, start it with --accounts, or EIDOLARIUM_ACCOUNTS=on in Docker.' },
  { id: 'server-library', part: 'People', page: 'stage', target: '#library-open', when: admin, title: 'The library of this server', say: 'People can offer looks and shows to everybody here. As administrator you can remove any of them.' },

  { id: 'version', part: 'Version and updates', page: 'settings', target: '#settings-version', title: 'Version',
    text: (who) => who.bridge
      ? 'This says which version runs and how this copy gets a newer one. An update goes in only when the studio starts, never during a show.'
      : 'This server runs without the control bridge, so the page cannot update it. Update it where it runs: in Docker, pull the newest image.' },
  { id: 'updates', part: 'Version and updates', page: 'settings', target: '#settings-updates', when: (who) => who.bridge, title: 'When to update', say: 'For the portable studio: be told about a new version, have it downloaded for the next start, or never look.' },

  { id: 'bridge', part: 'Connections', page: 'settings', target: '#settings-bridge-status', title: 'Connection status',
    text: (who) => who.bridge
      ? 'The control bridge talks to lights, controllers and other software. The address for a phone remote is here too.'
      : 'Lights, OSC, NDI and the phone remote need the control bridge, which is off here. It runs with launch.py on a computer, or in Docker with EIDOLARIUM_BRIDGE=lan and sign-in on.' },
  { id: 'remote', part: 'Connections', page: 'settings', target: '#settings-connections', when: (who) => who.bridge, title: 'Remote control and OSC', say: 'Choose what may control the studio from outside. Leave off what you do not use.' },
  { id: 'alerts', part: 'Connections', page: 'settings', target: '#settings-alerts', when: (who) => who.bridge, title: 'Alerts', say: 'For a show that runs by itself: get a message on your phone if the studio stops or the sound goes.' },

  { id: 'storage', part: 'Backups', page: 'settings', target: '#settings-storage', title: 'Storage and backup',
    text: (who) => 'See how full this browser is, and save the show with its clips as one file.' + (who.admin ? ' Accounts and saved shows are on the server, which backs them up by itself.' : '') },
  { id: 'auto-backups', part: 'Backups', page: 'settings', target: '#settings-backups', when: (who) => who.admin || (who.bridge && !who.signedIn), title: 'Automatic backups',
    text: (who) => (who.admin ? 'Copies of everybody’s accounts, shows and clips are made here by themselves.' : 'Copies of your show and rig are made here by themselves.') + ' Choose how often and how many to keep, make one now, or put one back.' },
  { id: 'rig', part: 'Backups', page: 'settings', target: '.st-toolbar', title: 'Rig file', say: 'Export rig file saves the settings, shortcuts, lights and controller mappings of this browser, ready for another computer.' },
  { id: 'server-again', part: 'Backups', page: 'stage', target: '#start-open', title: 'That is all of it', say: 'Both walkthroughs stay under Start, where you can also jump to one part.' },
];

export const TOURS = { studio: STUDIO_TOUR, server: SERVER_TOUR };

/** The stops of a tour for one person. who: { signedIn, admin, owner, bridge, simple }. */
export const tourFor = (id, who) => TOURS[id].filter((s) => !s.when || s.when(who)).map((s) => (s.text ? { ...s, say: s.text(who) } : s));

/** The tours a person is offered. */
export const toursFor = (who) => ['studio', ...(who.admin || who.owner ? ['server'] : [])];

/** The parts of a tour in order: [{ part, at }], at being the first stop of it. */
export function partsOf(steps) {
  return steps.flatMap((s, i) => (i && steps[i - 1].part === s.part ? [] : [{ part: s.part, at: i }]));
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

// who() describes the person now; progress is the checklist, which stores how far they got.
export function mountWalkthrough({ guide, progress, who, name = () => '', notify }) {
  const dialog = el('dialog', { id: 'walkthrough', className: 'start-window walkthrough' });
  dialog.setAttribute('aria-labelledby', 'walk-title');
  document.body.append(dialog);
  let first = false, chosen = false;

  function run(id, stop = '') {
    chosen = true;
    dialog.close();
    const steps = tourFor(id, who());
    const other = toursFor(who()).find((t) => t !== id);
    return guide.start(steps, {
      from: Math.max(0, steps.findIndex((s) => s.id === stop)),
      onStep: (step) => progress.setWalk({ tour: id, at: step.id }),
      onEnd(finished) {
        if (!finished) return notify('The walkthrough is under Start. It can carry on from here.');
        progress.setWalk({});
        if (other) notify('That was this walkthrough. The other one is under Start.');
      },
    });
  }
  const names = (person) => ({
    studio: ['Show me the studio', 'Every page, from picking a look to opening it on a projector.'],
    server: person.admin
      ? ['Show me how to run the server', 'For administrators: people, updates, connections and backups.']
      : ['Show me how to look after this computer', 'Updates, connections, backups and who can open the studio.'],
  });
  function render() {
    const person = who(), label = names(person), walk = progress.walk;
    const close = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Close', onclick: () => dialog.close() });
    close.setAttribute('aria-label', 'Close the walkthrough window');
    const kids = [
      el('div', { className: 'rev-head' }, el('h2', { id: 'walk-title', textContent: first ? 'Welcome to Eidolarium' + (name() ? ', ' + name() : '') : 'Walkthrough' }), close),
      el('p', { textContent: 'Short notes point at each part of the studio in turn. You can use the studio while a note is open, and stop whenever you like. Nothing in your show changes.' }),
    ];
    const resume = walk.at && toursFor(person).includes(walk.tour) ? tourFor(walk.tour, person).findIndex((s) => s.id === walk.at) : -1;
    if (resume > 0) kids.push(el('button', { type: 'button', id: 'walk-resume', className: 'primary', textContent: 'Carry on where you stopped', onclick: () => run(walk.tour, walk.at) }));
    for (const id of toursFor(person)) {
      const steps = tourFor(id, person);
      const [title, detail] = label[id];
      const start = el('button', { type: 'button', id: 'walk-' + id, className: id === 'studio' && resume <= 0 ? 'primary' : 'secondary', innerHTML: icon('play') }, ' ' + title);
      start.onclick = () => run(id);
      const parts = el('div', { className: 'walk-parts' }, ...partsOf(steps).map(({ part, at }) => el('button', { type: 'button', className: 'secondary', textContent: part, onclick: () => run(id, steps[at].id) })));
      parts.setAttribute('role', 'group');
      parts.setAttribute('aria-label', 'Start at one part: ' + title);
      kids.push(el('section', {}, start, el('p', { textContent: detail }), parts));
    }
    if (first)
      kids.push(el('div', { className: 'walk-skip' },
        el('button', { type: 'button', id: 'walk-skip', className: 'secondary', textContent: 'Skip the walkthrough', onclick: () => dialog.close() }),
        el('small', { textContent: 'It stays under Start if you want it later.' })));
    dialog.replaceChildren(...kids);
  }
  function open({ welcome = false } = {}) {
    if (guide.running) guide.stop();
    first = welcome;
    chosen = false;
    render();
    dialog.showModal();
    dialog.querySelector('.primary').focus();
  }
  dialog.addEventListener('close', () => {
    // Closing the welcome in any way is an answer: it does not ask again.
    if (first) progress.setWalk(chosen ? progress.walk : {});
    if (first && !chosen) notify('Walkthrough skipped. It is under Start whenever you want it.');
    first = false;
  });
  return { open, get seen() { return progress.walkSeen; } };
}
