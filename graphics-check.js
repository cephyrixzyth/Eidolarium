// Says in plain words why effects are missing: a browser without WebGL 2, one
// that draws on the processor, or a page opened over plain http.

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;

/** '' | 'missing' | 'software' | 'insecure', the first thing that needs doing. */
export function graphicsProblem(renderer, secure = true) {
  if (renderer === 'No WebGL') return 'missing';
  if (SOFTWARE.test(renderer)) return 'software';
  return secure ? '' : 'insecure';
}

const TURN_ON =
  'In Chrome or Edge, open Settings, System, turn on "Use graphics acceleration when available" and restart the browser. ' +
  'If it is already on, restart the browser and update the graphics driver.';
export const MESSAGES = {
  missing: 'This browser is not letting the studio use the graphics card (no WebGL 2), so most presets and effects cannot be drawn. If they worked before, reload this page first. ' + TURN_ON,
  software: 'This browser is drawing without the graphics card, so presets and effects run slowly or stall. ' + TURN_ON,
  insecure:
    'This page was opened over plain http. The browser then blocks the camera, microphone, MIDI, screen capture, stored video clips and depth effects on the graphics card. ' +
    'Open the studio over https, or as http://127.0.0.1 on the computer that runs it.',
};

const KEY = 'eidolarium.graphics-note.v1';
let shown = '';
export function showGraphicsBar(problem) {
  if (!MESSAGES[problem] || shown === problem || shown === 'missing') return;
  document.getElementById('graphics-bar')?.remove();
  shown = problem;
  const bar = document.createElement('div');
  bar.id = 'graphics-bar';
  bar.className = 'safe-mode-bar';
  bar.setAttribute('role', 'alert');
  const text = document.createElement('span');
  text.textContent = MESSAGES[problem];
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'secondary';
  close.textContent = 'Close';
  close.onclick = () => {
    bar.remove();
    // Missing graphics is told again at each start: nothing works until it is fixed.
    try {
      if (problem !== 'missing') localStorage.setItem(KEY, problem);
    } catch {}
  };
  bar.append(text, close);
  document.body.prepend(bar);
}

// At the start. Automated browsers draw on the processor on purpose, so only
// missing graphics is reported there.
export function checkGraphics(renderer, { secure = globalThis.isSecureContext, automated = globalThis.navigator?.webdriver } = {}) {
  const problem = graphicsProblem(renderer, secure);
  let closed = '';
  try {
    closed = localStorage.getItem(KEY);
  } catch {}
  if (problem && closed !== problem && (problem === 'missing' || !automated)) showGraphicsBar(problem);
  return problem;
}
