// The second MilkDrop player: projectM (LGPL-2.1), built for the browser by
// tools/projectm/build.sh. It reads the preset's own text, equations and HLSL
// shaders, so it can open presets that the first player's converter cannot.
// milk.js picks the player; both draw and are steered in the same way.
import { missingTexturesError, namedTextureRefs } from './milk-textures.js';

// Loop passes a deck may run while it opens and in one frame, for all its equations together.
const OPEN_LOOPS = 4194304,
  FRAME_LOOPS = 262144;
// Stage values whose name differs in projectM.
const LIVE_NAMES = { gammaadj: 'gamma' };

let loading = null,
  library = null;
/** Loads the player once. After that createProjectMPlayer works at once. */
export function loadProjectM() {
  loading ??= (async () => {
    try {
      const { default: start } = await import('./vendor/projectm/projectm.js');
      const module = await start({ print() {}, printErr() {} });
      module.FS.mkdir('/textures');
      library = module;
    } catch (error) {
      loading = null;
      throw new Error('The second MilkDrop player could not be loaded: ' + (error?.message || error));
    }
  })();
  return loading;
}
export const projectMReady = () => !!library;

/** What the player needs of a preset: its text, and the images its shaders name. */
export async function readForProjectM(source) {
  await loadProjectM();
  const refs = namedTextureRefs(source);
  return { engine: 'projectm', source, ...(refs.length && { shaderTextureRefs: refs }) };
}

// An uncompressed TGA with alpha, rows from the top: the player reads images from files.
function tga(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  canvas.width = 1;
  const file = new Uint8Array(18 + pixels.length);
  file.set([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, width & 255, width >> 8, height & 255, height >> 8, 32, 0x28]);
  for (let i = 0; i < pixels.length; i += 4) file.set([pixels[i + 2], pixels[i + 1], pixels[i], pixels[i + 3]], 18 + i);
  return file;
}

/** Draws into `gpu`, a canvas of its own. Throws when the preset does not work. */
export function createProjectMPlayer(gpu, descriptor, textures, mesh) {
  const module = library;
  if (!module) throw new Error('The second MilkDrop player is not loaded yet.');
  const refs = descriptor.shaderTextureRefs || [];
  const missing = refs.filter((r) => !textures?.has(r.name.toLowerCase()));
  if (missing.length) throw missingTexturesError(missing.map((r) => r.name));
  const gl = gpu.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('MilkDrop playback needs WebGL 2. Turn on hardware acceleration or choose a native scene.');
  const context = module.GL.registerContext(gl, { majorVersion: 2, minorVersion: 0, enableExtensionsByDefault: true });
  let player = 0,
    sound = 0;
  // A crash inside the player leaves its memory in an unknown state: start afresh next time.
  const guard = (run) => {
    module.GL.makeContextCurrent(context);
    try {
      return run();
    } catch (error) {
      if (library === module) {
        library = null;
        loading = null;
        loadProjectM().catch(() => {});
      }
      player = 0;
      throw new Error('The second MilkDrop player stopped: ' + (error?.message || 'unknown error'));
    }
  };
  function dispose() {
    try {
      if (player) guard(() => module._player_destroy(player));
      if (sound) module._free(sound);
    } catch {
      // Nothing left to free.
    }
    player = sound = 0;
    module.GL.deleteContext(context);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const files = [];
  try {
    for (const ref of refs) {
      const { image, asset } = textures.get(ref.name.toLowerCase());
      const path = '/textures/' + ref.name.toLowerCase() + '.tga';
      module.FS.writeFile(path, tga(image, asset.width, asset.height));
      files.push(path);
    }
    player = guard(() => module._player_create(gpu.width, gpu.height, mesh, (mesh * 3) / 4, 0));
    if (!player) throw new Error('The second MilkDrop player could not start on this graphics card.');
    const problem = guard(() => module.ccall('player_load', 'string', ['number', 'string', 'number'], [player, descriptor.source, OPEN_LOOPS]));
    if (problem) throw new Error('The second MilkDrop player cannot open this preset: ' + problem.slice(0, 240));
    sound = module._malloc(1024);
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const path of files) module.FS.unlink(path);
  }
  let failure = null,
    clock = 0;
  return {
    // samples: 8-bit sound around 128. live: preset values set on the stage, by the first player's names.
    render(elapsed, samples, live) {
      if (failure) throw failure;
      clock += elapsed;
      const count = Math.min(1024, samples.length);
      const ok = guard(() => {
        module.ccall('player_live', null, ['number', 'number'], [0, 0]);
        for (const [id, value] of Object.entries(live || {}))
          if (typeof value === 'number' && Number.isFinite(value))
            module.ccall('player_live', null, ['string', 'number'], [LIVE_NAMES[id] || id, value]);
        module.HEAPU8.set(samples.subarray(0, count), sound);
        return module._player_render(player, sound, count, clock, 1 / elapsed, FRAME_LOOPS);
      });
      if (!ok) {
        failure = new Error('The preset ran more than ' + FRAME_LOOPS + ' loop passes in one frame.');
        throw failure;
      }
    },
    dispose,
  };
}
