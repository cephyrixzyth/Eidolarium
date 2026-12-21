// Wraps Shadertoy code as an ISF 2 shader so it runs in the shader layer with
// time, resolution and audio already connected.
// Single pass (a mainImage function): iChannel0 is the audio spectrum, iChannel1
// the waveform, iChannel2 the layer below (or the camera/media it is filtering)
// and iChannel3 the spectrum again.
// Multipass (a Shadertoy JSON export with Buffers A-D and Common): each buffer
// becomes a persistent float ISF pass, and each pass's channels follow the
// export: buffers read buffers, music and microphone read the spectrum, webcam,
// video and texture channels read the layer below, and empty or keyboard
// channels read black.

export function isShadertoy(source) {
  if (typeof source !== 'string') return false;
  if (shadertoyJson(source)) return true;
  return !/^\s*\/\*\s*\{/.test(source) && /\bvoid\s+mainImage\s*\(/.test(source);
}

// The shader object of a Shadertoy JSON export ({Shader: {info, renderpass}},
// [that], or {info, renderpass}), or null.
export function shadertoyJson(source) {
  if (typeof source !== 'string' || !/^\s*[[{]/.test(source) || source.length > 512000) return null;
  let data;
  try {
    data = JSON.parse(source);
  } catch {
    return null;
  }
  if (Array.isArray(data)) data = data[0];
  if (data?.Shader) data = data.Shader;
  return data && Array.isArray(data.renderpass) && data.renderpass.length ? data : null;
}

export function fromShadertoy(source, name = 'Shadertoy import') {
  const json = shadertoyJson(source);
  if (json) return fromShadertoyJson(json);
  if (!isShadertoy(source)) throw new Error('Paste Shadertoy code that defines mainImage.');
  if (/\bvoid\s+main\s*\(\s*(void)?\s*\)/.test(source))
    throw new Error('Remove the main() function; Eidolarium supplies one.');
  const header = {
    ISFVSN: '2',
    DESCRIPTION: String(name).slice(0, 80),
    CREDIT: 'Imported from Shadertoy; keep the original author credit and licence.',
    INPUTS: [
      { NAME: 'iChannel0', TYPE: 'audioFFT' },
      { NAME: 'iChannel1', TYPE: 'audio' },
      { NAME: 'iChannel2', TYPE: 'image' },
      { NAME: 'iChannel3', TYPE: 'audioFFT' },
    ],
  };
  return (
    '/*' +
    JSON.stringify(header) +
    '*/\n' +
    UNIFORMS +
    '#define iChannelResolution vec3[4](vec3(512.0, 1.0, 1.0), vec3(512.0, 1.0, 1.0), vec3(RENDERSIZE, 1.0), vec3(512.0, 1.0, 1.0))\n' +
    clean(source).trim() +
    '\nvoid main() {\n  vec4 eidolariumColor = vec4(0.0, 0.0, 0.0, 1.0);\n  mainImage(eidolariumColor, isf_FragNormCoord * RENDERSIZE);\n  gl_FragColor = vec4(eidolariumColor.rgb, 1.0);\n}\n'
  );
}

const UNIFORMS =
  '#define iTime TIME\n' +
  '#define iGlobalTime TIME\n' +
  '#define iTimeDelta TIMEDELTA\n' +
  '#define iFrame FRAMEINDEX\n' +
  '#define iFrameRate 60.0\n' +
  '#define iResolution vec3(RENDERSIZE, 1.0)\n' +
  '#define iMouse vec4(0.0)\n' +
  '#define iDate DATE\n' +
  '#define iSampleRate 44100.0\n' +
  '#define iChannelTime float[4](TIME, TIME, TIME, TIME)\n';

// Version and precision lines are already set by the shader layer.
function clean(code) {
  return String(code ?? '')
    .replace(/^\s*#version[^\n]*\n?/gm, '')
    .replace(/^\s*precision\s+\w+\s+\w+\s*;[^\n]*\n?/gm, '');
}

// Buffer output ids: the old string ids and the newer numeric ones.
const BUFFER_IDS = {
  '4dXGR8': 'A', XsXGR8: 'B', '4sXGR8': 'C', XdfGR8: 'D',
  257: 'A', 258: 'B', 259: 'C', 260: 'D',
};
const AUDIO = new Set(['music', 'musicstream', 'mic']);
const PICTURE = new Set(['webcam', 'video', 'texture']);

function bufferLetter(pass) {
  const out = pass.outputs?.[0]?.id;
  return BUFFER_IDS[out] || /buf(?:fer)?\s*([A-D])\b/i.exec(pass.name || '')?.[1]?.toUpperCase() || null;
}

// Top-level names a pass declares (functions, globals, structs) and its macros, so
// two passes can each have their own helper called, say, map().
function declaredNames(code) {
  const names = new Set(),
    macros = new Set();
  const plain = code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
  for (const m of plain.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)/gm)) macros.add(m[1]);
  let depth = 0,
    top = '';
  for (const ch of plain.replace(/^[ \t]*#[^\n]*$/gm, ' ')) {
    if (ch === '{') {
      if (depth === 0) top += '{';
      depth++;
    } else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0) top += ch;
  }
  for (const m of top.matchAll(/\b(\w+)\s*\([^()]*\)\s*\{/g)) names.add(m[1]);
  for (const m of top.matchAll(/\bstruct\s+(\w+)/g)) names.add(m[1]);
  // Globals: "type name = ...;" or "type a, b;" at the top level.
  for (const decl of top.split(/[;{]/)) {
    const m = /^\s*(?:(?:const|uniform|highp|mediump|lowp)\s+)*(\w+)\s+(\w+(?:\s*\[[^\]]*\])?(?:\s*=[^,]*)?(?:\s*,\s*\w+(?:\s*\[[^\]]*\])?(?:\s*=[^,]*)?)*)\s*$/.exec(decl);
    if (!m || m[1] === 'struct' || m[1] === 'return') continue;
    for (const part of m[2].split(',')) {
      const name = /^\s*(\w+)/.exec(part)?.[1];
      if (name) names.add(name);
    }
  }
  for (const builtin of ['mainImage', 'main']) names.delete(builtin);
  return { names, macros };
}

function fromShadertoyJson(shader) {
  const passes = shader.renderpass.filter((p) => p && typeof p === 'object');
  const kinds = new Set(passes.map((p) => p.type));
  if (kinds.has('cubemap')) throw new Error('Cubemap passes are not supported yet.');
  const image = passes.find((p) => p.type === 'image');
  if (!image) throw new Error('This Shadertoy export has no Image pass.');
  const common = passes.filter((p) => p.type === 'common').map((p) => clean(p.code)).join('\n');
  const buffers = passes
    .filter((p) => p.type === 'buffer')
    .map((p) => ({ pass: p, letter: bufferLetter(p) }))
    .sort((a, b) => (a.letter || 'Z').localeCompare(b.letter || 'Z'));
  if (buffers.length > 4) throw new Error('Use at most four buffers (A to D).');
  for (const b of buffers) if (!b.letter) throw new Error('A buffer pass is not one of Buffers A to D.');
  const order = [...buffers, { pass: image, letter: null }];
  for (const { pass } of order)
    if (!/\bvoid\s+mainImage\s*\(/.test(pass.code || ''))
      throw new Error((pass.name || 'A pass') + ' has no mainImage function.');
  const target = (letter) => 'buffer' + letter;
  const used = new Set(buffers.map((b) => b.letter));
  const info = shader.info || {};
  const title = String(info.name || 'Shadertoy import').slice(0, 80);
  const credit =
    (info.username ? 'By ' + info.username + ' on Shadertoy' : 'From Shadertoy') +
    (info.id ? ' (' + info.id + ')' : '') +
    '. Licence: CC BY-NC-SA 3.0 unless the author says otherwise; keep the credit.';
  const header = {
    ISFVSN: '2',
    DESCRIPTION: title,
    CREDIT: credit.slice(0, 240),
    INPUTS: [
      { NAME: 'eidolariumToySpectrum', TYPE: 'audioFFT' },
      { NAME: 'eidolariumToyLayer', TYPE: 'image' },
    ],
    PASSES: order.map(({ letter }) => (letter ? { TARGET: target(letter), PERSISTENT: true, FLOAT: true } : {})),
  };
  const channelSource = (input) => {
    if (!input) return null;
    if (input.ctype === 'buffer') {
      const letter = BUFFER_IDS[input.id];
      if (!letter || !used.has(letter)) throw new Error('A channel reads a buffer that is not in the export.');
      return { name: target(letter), size: 'vec3(RENDERSIZE, 1.0)' };
    }
    if (AUDIO.has(input.ctype)) return { name: 'eidolariumToySpectrum', size: 'vec3(512.0, 1.0, 1.0)' };
    if (PICTURE.has(input.ctype)) return { name: 'eidolariumToyLayer', size: 'vec3(RENDERSIZE, 1.0)' };
    if (input.ctype === 'cubemap') throw new Error('Cubemap channels are not supported yet.');
    return null;
  };
  let out = '/*' + JSON.stringify(header) + '*/\n' + UNIFORMS + clean(common).trim() + '\n';
  const calls = [];
  order.forEach(({ pass, letter }, k) => {
    const prefix = 'p' + (letter || 'Image') + '_';
    const code = clean(pass.code);
    const { names, macros } = declaredNames(code);
    const lines = [];
    const channels = [0, 1, 2, 3].map((c) => channelSource((pass.inputs || []).find((i) => i.channel === c)));
    // Empty and keyboard channels read black, as on Shadertoy with no key held.
    channels.forEach((src, c) => lines.push('#define iChannel' + c + ' ' + (src?.name || 'eidolariumBlack')));
    lines.push(
      '#define iChannelResolution vec3[4](' +
        channels.map((src) => src?.size || 'vec3(1.0, 1.0, 1.0)').join(', ') +
        ')',
    );
    lines.push('#define mainImage ' + prefix + 'mainImage');
    for (const n of names) lines.push('#define ' + n + ' ' + prefix + n);
    out += '\n// ---- ' + (pass.name || (letter ? 'Buffer ' + letter : 'Image')) + '\n' + lines.join('\n') + '\n';
    out += code.trim() + '\n';
    const undef = ['iChannel0', 'iChannel1', 'iChannel2', 'iChannel3', 'iChannelResolution', 'mainImage', ...names, ...macros];
    out += [...new Set(undef)].map((n) => '#undef ' + n).join('\n') + '\n';
    calls.push('  ' + (k ? 'else ' : '') + 'if (PASSINDEX == ' + k + ') ' + prefix + 'mainImage(eidolariumColor, fragCoord);');
  });
  out +=
    '\nvoid main() {\n  vec4 eidolariumColor = vec4(0.0, 0.0, 0.0, 1.0);\n  vec2 fragCoord = isf_FragNormCoord * RENDERSIZE;\n' +
    calls.join('\n') +
    '\n  gl_FragColor = PASSINDEX == ' + (order.length - 1) + ' ? vec4(eidolariumColor.rgb, 1.0) : eidolariumColor;\n}\n';
  return out;
}
