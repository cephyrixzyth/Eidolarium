// What an AI assistant (eidolarium_mcp.py) may see and do. Reading the show and
// trying a scene or shader out of sight are always allowed. Changes follow the
// ai.control setting: straight through, asked first on a card here, or refused.

export const ASK_SECONDS = 25;
export const ALLOW_MINUTES = 10;
const CHANGES = new Set(['command', 'add_shader']);

const percent = (v) => Math.round(v * 100) + '%';
/** What a command would do, in the words of the card and the notice log. */
export function describeChange(msg, { actions = [], cues = [], sceneName = () => '' } = {}) {
  if (msg.kind === 'add_shader') return 'add the shader "' + String(msg.name || 'Untitled').slice(0, 96) + '" to this show';
  const c = msg.command || {};
  const named = (label, name) => label + (name ? ' (' + name + ')' : '');
  switch (c.type) {
    case 'action':
      return 'press "' + (actions.find((a) => a.id === c.id)?.label || c.id) + '"';
    case 'cue':
      return named('take cue ' + (c.index + 1), cues[c.index]);
    case 'song':
      return 'take song ' + (c.index + 1);
    case 'scene':
      return 'load the scene ' + (sceneName(c.id) || c.id);
    case 'macro':
      return 'move macro ' + (c.index + 1) + ' to ' + percent(c.value);
    case 'set':
      return 'set ' + c.target + ' to ' + (c.normalized === false ? c.value : percent(c.value));
    case 'text':
      return c.text ? 'show the text "' + c.text.slice(0, 80) + '"' : 'hide the text';
    case 'tempo':
      return 'set the tempo to ' + c.bpm + ' BPM';
    case 'param':
      return 'move scene parameter ' + (c.index + 1) + ' to ' + percent(c.value);
    case 'overlay':
      return c.hit ? 'throw overlay ' + (c.index + 1) + ' on for a moment' : c.field ? 'change overlay ' + (c.index + 1) : 'turn overlay ' + (c.index + 1) + (c.on ? ' on' : ' off');
    case 'clip':
      return Number.isInteger(c.column) ? 'start clip column ' + (c.column + 1) : Number.isInteger(c.slot) ? 'start clip ' + (c.slot + 1) + ' on layer ' + ((c.layer ?? 0) + 1) : 'stop clips';
    default:
      return 'send "' + (c.type || 'a command') + '"';
  }
}

/** Decides each change. ask(text) resolves to 'yes', 'while', 'no' or 'late'. */
export function createGate({ mode, ask, now = () => Date.now() }) {
  let openUntil = 0;
  return {
    async check(text) {
      const m = mode();
      if (m === 'off') return 'The operator lets assistants look at the show but not change it (Settings, AI assistants).';
      if (m !== 'ask' || now() < openUntil) return '';
      const reply = await ask(text);
      // The setting may have changed while the card was open.
      if (mode() === 'off' || reply === 'no') return 'The operator said no.';
      if (reply === 'late') return 'The operator did not answer in time, so nothing changed.';
      if (reply === 'while') openUntil = now() + ALLOW_MINUTES * 60000;
      return '';
    },
    close() {
      openUntil = 0;
    },
  };
}

/** The question card. One at a time; later ones wait their turn, on the same clock. */
export function createAskCard({ doc = document, seconds = ASK_SECONDS } = {}) {
  let queue = Promise.resolve();
  function show(text, deadline) {
    const left = deadline - Date.now();
    if (left <= 0) return Promise.resolve('late');
    return new Promise((resolve) => {
      const card = doc.createElement('div');
      card.id = 'ai-ask';
      card.className = 'ai-ask';
      card.setAttribute('role', 'alertdialog');
      card.setAttribute('aria-label', 'An assistant asks');
      const p = doc.createElement('p');
      p.textContent = 'The assistant wants to ' + text + '.';
      const row = doc.createElement('div');
      row.className = 'ws-buttons';
      const done = (reply) => {
        clearTimeout(timer);
        card.remove();
        resolve(reply);
      };
      for (const [label, reply, kind] of [['Allow', 'yes', 'primary'], ['Allow for ' + ALLOW_MINUTES + ' minutes', 'while', 'secondary'], ['No', 'no', 'secondary']]) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = kind;
        b.textContent = label;
        b.addEventListener('click', () => done(reply));
        row.append(b);
      }
      card.append(p, row);
      const timer = setTimeout(() => done('late'), left);
      doc.body.append(card);
    });
  }
  return (text) => {
    const deadline = Date.now() + seconds * 1000;
    const turn = queue.then(() => show(text, deadline));
    queue = turn;
    return turn;
  };
}

/** Answers one question from the bridge. `studio` supplies what app.js knows. */
export function createAssistant({ gate, studio, log = () => {} }) {
  const handlers = {
    command: (msg) => {
      const error = studio.run({ ...msg.command, source: 'api' });
      return error ? { error } : { done: true };
    },
    diagnostics: () => studio.diagnostics(),
    parameters: () => ({ parameters: studio.parameters() }),
    preview: (msg) => studio.preview(msg),
    add_shader: (msg) => studio.addShader(msg),
  };
  return async (msg) => {
    if (!Object.hasOwn(handlers, msg?.kind)) return { error: 'Unknown question.' };
    try {
      if (CHANGES.has(msg.kind)) {
        const text = describeChange(msg, studio.names());
        const refused = await gate.check(text);
        if (refused) {
          log('[AI] Not done: ' + text + '.');
          return { error: refused };
        }
        const answer = await handlers[msg.kind](msg);
        log('[AI] ' + (answer.error ? 'Failed to ' + text + ': ' + answer.error : text[0].toUpperCase() + text.slice(1) + '.'));
        return answer;
      }
      return await handlers[msg.kind](msg);
    } catch (e) {
      return { error: String(e?.message || e).slice(0, 2000) };
    }
  };
}
