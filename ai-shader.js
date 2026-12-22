// Writes an ISF shader from a description with the language model set under
// Settings, AI assistants. A shader that does not compile goes back to the model
// with its error, up to MAX_TRIES times.

export const MAX_TRIES = 4;
export const SYSTEM_PROMPT = `You write ISF 2 fragment shaders for Eidolarium, a live visuals program. Answer with one complete shader in a single code block and nothing else.
Rules:
- Start with a /*{ ... }*/ JSON header: "ISFVSN":"2", "DESCRIPTION", "INPUTS" (at most 8), and "PASSES" only when needed. Input types: float (with MIN, MAX, DEFAULT), long, bool, color (four numbers 0 to 1), point2D, audioFFT.
- GLSL ES 3.00 without #version, precision or uniform lines. Write void main() and set gl_FragColor. Use texture(), not texture2D().
- Available: isf_FragNormCoord (0 to 1), RENDERSIZE, TIME, TIMEDELTA, FRAMEINDEX, PASSINDEX, IMG_NORM_PIXEL(image, uv), IMG_THIS_NORM_PIXEL(image).
- vec4 eidolariumAudio is bass, mid, treble, level (0 to 1). vec4 eidolariumBeat is beat phase, bar phase, BPM, hit (1 on a beat, then falling).
- Earlier passes need a "TARGET" name and "PERSISTENT":true to keep the last frame; the last pass has no TARGET.
- Correct for the aspect ratio with RENDERSIZE. Keep loops under 100 steps. No full-screen flashing.`;

/** The shader in a model's reply: the longest code block, or the reply itself. */
export function codeFrom(text) {
  const blocks = [...String(text || '').matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const code = (blocks.sort((a, b) => b.length - a.length)[0] ?? String(text || '')).trim();
  const start = code.search(/\/\*\s*\{/);
  return start > 0 ? code.slice(start) : code;
}

/**
 * chat(messages) resolves to { ok, text } or { ok: false, error }; compile(source)
 * throws with the compiler's message. current, when given, is changed rather than replaced.
 */
export async function writeShader({ wish, current = '', chat, compile, onTry = () => {}, stopped = () => false }) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: current ? 'Change this shader: ' + wish + '\n\n```glsl\n' + current + '\n```' : 'Write a shader: ' + wish },
  ];
  let problem = '';
  for (let n = 1; n <= MAX_TRIES; n++) {
    onTry(n, problem);
    const reply = await chat(messages);
    if (stopped()) return null;
    if (!reply?.ok) throw new Error(reply?.error || 'The model server did not answer.');
    const source = codeFrom(reply.text);
    try {
      await compile(source);
      return { source, tries: n };
    } catch (e) {
      problem = e.message;
      // Only the latest attempt is kept, so small models do not run out of room.
      messages.splice(2, messages.length, { role: 'assistant', content: '```glsl\n' + source + '\n```' }, { role: 'user', content: 'It does not compile. Fix it and answer with the whole shader again.\n' + problem.slice(0, 1500) });
    }
  }
  throw new Error('The model could not write a working shader in ' + MAX_TRIES + ' tries. The last problem: ' + problem);
}

let service = null;
/** app.js gives the settings and the launcher's request function. */
export const setModelService = (next) => (service = next);
export const modelReady = () => !!(service?.available() && service.settings.get('ai.model').trim() && service.settings.get('ai.url'));
export async function askModel(messages) {
  const { settings, post } = service;
  const r = await post('/api/llm', JSON.stringify({ url: settings.get('ai.url'), model: settings.get('ai.model'), key: settings.get('ai.key'), messages }));
  if (!r.ok) return { ok: false, error: 'The launcher answered ' + r.status + '. Restart it if it is older than the studio.' };
  return r.json();
}
