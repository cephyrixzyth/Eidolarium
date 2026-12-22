// Turns fragment shaders written for other sites and tools into ISF: Shadertoy
// (shadertoy-import.js), GLSL Sandbox and The Book of Shaders, and Bonzomatic.
import { fromShadertoy, isShadertoy } from './shadertoy-import.js';

const strip = (code) => code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
const isIsf = (code) => /^\s*\/\*\s*\{/.test(code);

/** 'Shadertoy', 'GLSL Sandbox', 'Bonzomatic' or '' (ISF, or something unknown). */
export function shaderOrigin(source) {
  if (typeof source !== 'string') return '';
  if (isShadertoy(source)) return 'Shadertoy';
  if (isIsf(source)) return '';
  const code = strip(source);
  if (!/\bvoid\s+main\s*\(/.test(code)) return '';
  if (/\b(fGlobalTime|v2Resolution|texFFT\w*|texPreviousFrame)\b/.test(code)) return 'Bonzomatic';
  if (/\buniform\s+(?:\w+\s+)?(?:float|vec2)\s+(u_)?(time|resolution)\b/.test(code) || /\bgl_FragCoord\b/.test(code)) return 'GLSL Sandbox';
  return '';
}

// Lines that declare what the shader layer already supplies are emptied, not
// removed, so the author's code keeps its line spacing.
const blank = (code, pattern) => code.replace(pattern, (m) => m.replace(/[^\n]+/g, ''));
const COMMON = [/^[ \t]*#[ \t]*version[^\n]*/gm, /^[ \t]*#[ \t]*extension[^\n]*/gm, /^[ \t]*precision\s+\w+\s+\w+\s*;/gm];

function wrap({ code, title, credit, inputs = [], defines, previous }) {
  const header = { ISFVSN: '2', DESCRIPTION: title, CREDIT: credit, INPUTS: inputs };
  if (previous) header.PASSES = [{ TARGET: previous, PERSISTENT: true }, {}];
  return (
    '/*' + JSON.stringify(header) + '*/\n' + defines +
    code.replace(/\bvoid\s+main\s*\(\s*(?:void)?\s*\)/, 'void importedMain()').trim() +
    '\nvoid main() {\n' +
    (previous ? '  if (PASSINDEX == 1) {\n    gl_FragColor = vec4(IMG_THIS_NORM_PIXEL(' + previous + ').rgb, 1.0);\n    return;\n  }\n' : '') +
    '  importedMain();\n  gl_FragColor.a = 1.0;\n}\n'
  );
}

function fromSandbox(source) {
  let code = source;
  for (const p of COMMON) code = blank(code, p);
  const known = '(?:u_)?(?:time|resolution|mouse|backbuffer|frame|delta)|surfaceSize|surfacePosition|bb|fragColor';
  code = blank(code, new RegExp('^[ \\t]*(?:layout\\s*\\([^)]*\\)\\s*)?(?:uniform|varying|in|out)\\s+(?:(?:lowp|mediump|highp)\\s+)?\\w+\\s+(?:' + known + ')\\s*;', 'gm'));
  const uses = (name) => new RegExp('\\b' + name + '\\b').test(strip(code));
  const previous = ['backbuffer', 'u_backbuffer', 'bb'].find((n) => uses(n) && new RegExp('texture2?D?\\s*\\(\\s*' + n + '\\b').test(code));
  // Only names the shader uses are defined, so its own "frame" or "delta" stay its own.
  const defines = Object.entries({
    time: 'TIME', u_time: 'TIME', resolution: 'RENDERSIZE', u_resolution: 'RENDERSIZE', mouse: 'mousePoint', u_mouse: '(mousePoint * RENDERSIZE)',
    surfaceSize: '(vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0) * 2.0)', surfacePosition: '((isf_FragNormCoord - 0.5) * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0))',
    u_frame: 'FRAMEINDEX', u_delta: 'TIMEDELTA', texture2D: 'texture', fragColor: 'gl_FragColor',
  }).filter(([n]) => uses(n)).map(([n, v]) => '#define ' + n + ' ' + v + '\n').join('');
  return wrap({
    code, defines, previous, title: 'GLSL Sandbox import', credit: 'Imported from GLSL Sandbox; keep the original author credit and licence.',
    inputs: uses('mouse') || uses('u_mouse') ? [{ NAME: 'mousePoint', LABEL: 'Mouse', TYPE: 'point2D', DEFAULT: [0.5, 0.5] }] : [],
  });
}

function fromBonzomatic(source) {
  let code = source;
  for (const p of COMMON) code = blank(code, p);
  code = blank(code, /^[ \t]*uniform\s+(?:(?:lowp|mediump|highp)\s+)?(?:float|vec[234]|sampler[123]D)\s+(?:fGlobalTime|fFrameTime|v2Resolution|tex\w+|fMidi\w*)(?:\s*,\s*\w+)*\s*;/gm);
  code = blank(code, /^[ \t]*(?:layout\s*\([^)]*\)\s*)?(?:in|out)\s+(?:(?:lowp|mediump|highp)\s+)?vec[24]\s+\w+\s*;/gm);
  const out = /\bout\s+vec4\s+(\w+)\s*;/.exec(strip(source))?.[1];
  const coord = /\bin\s+vec2\s+(\w+)\s*;/.exec(strip(source))?.[1];
  // WebGL has no one-row textures, so the spectrum is read through a function.
  code = code.replace(/\btexture\s*\(\s*texFFT\w*\s*,/g, 'importedSpectrum(').replace(/\btexelFetch\s*\(\s*texFFT\w*\s*,\s*([^,()]+(?:\([^()]*\))?[^,()]*)\s*,\s*0\s*\)/g, 'importedSpectrum(float($1) / 1024.0)');
  const plain = strip(code);
  const previous = /\btexPreviousFrame\b/.test(plain) ? 'texPreviousFrame' : '';
  const pictures = [...new Set(plain.match(/\btex(?:Noise|Checker|Tex\d*|Lynn\w*|Revision\w*|Amiga|Acorn\d*|Leafs)\b/g) || [])];
  const midi = [...new Set(plain.match(/\bfMidi\w+/g) || [])].slice(0, 16);
  const defines =
    '#define fGlobalTime TIME\n#define fFrameTime TIMEDELTA\n#define v2Resolution RENDERSIZE\n' +
    pictures.map((n) => '#define ' + n + ' eidolariumBlack\n').join('') +
    (out && out !== 'gl_FragColor' ? '#define ' + out + ' gl_FragColor\n' : '') +
    (coord ? '#define ' + coord + ' isf_FragNormCoord\n' : '') +
    (/\bimportedSpectrum\b/.test(plain) ? 'vec4 importedSpectrum(float x) { float v = texture(spectrum, vec2(clamp(x, 0.0, 1.0), 0.5)).r; return vec4(v * v * 0.5); }\n' : '');
  return wrap({
    code, defines, previous, title: 'Bonzomatic import', credit: 'Imported from Bonzomatic; keep the original author credit and licence.',
    inputs: [...(/\bimportedSpectrum\b/.test(plain) ? [{ NAME: 'spectrum', TYPE: 'audioFFT' }] : []), ...midi.map((NAME) => ({ NAME, TYPE: 'float', DEFAULT: 0.5 }))],
  });
}

/** ISF source for any shader this can read; ISF comes back unchanged. */
export function toIsf(source) {
  const from = shaderOrigin(source);
  return from === 'Shadertoy' ? fromShadertoy(source) : from === 'GLSL Sandbox' ? fromSandbox(source) : from === 'Bonzomatic' ? fromBonzomatic(source) : source;
}
