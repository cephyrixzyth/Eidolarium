import {
  registerShaderTextures,
  missingTexturesError,
  setShaderTextureSizes,
} from './milk-textures.js';
import {
  guardCompiledLoops,
  withLoopBudget,
  initLoopLimit,
  frameLoopLimit,
} from './milk-eel-budget.js';
import { createBurner } from './milk-burn.js';
import { attachSpriteFeedback } from './milk-sprite-feedback.js';
import { hasClassicBody } from './milk-lab-format.js';
import { createShaderSpectrum } from './milk-spectrum.js';
import { createMilkLive } from './milk-inputs.js';
import { createProjectMPlayer, loadProjectM, projectMReady, readForProjectM } from './milk-projectm.js';
import { makeRoom, sendManyQ } from './milk-more.js';
let library;
// How finely the picture is bent: points across. More makes smoother swirls and
// costs processor time for every point's equation. Presets opened later use it.
let mesh = 32;
export function setMilkMesh(value) {
  mesh = [32, 48, 64, 96].includes(Number(value)) ? Number(value) : 32;
}
export function loadMilkLibrary() {
  if (!library)
    library = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './vendor/butterchurn-2.6.7.min.js';
      script.onload = () => resolve(window.butterchurn.default || window.butterchurn);
      script.onerror = () => {
        library = null;
        reject(new Error('The local Butterchurn renderer could not be loaded.'));
      };
      document.head.append(script);
    });
  return library;
}
export async function parseMilk(raw) {
  if (typeof raw !== 'string' || raw.length > 1048576 || !hasClassicBody(raw))
    throw new Error('Choose a classic .milk preset up to 1 MiB.');
  if (/^\s*\[preset0[1-9]\]/im.test(raw))
    throw new Error('This importer accepts one classic MilkDrop preset per file.');
  await loadMilkLibrary();
  return new Promise((resolve, reject) => {
    const worker = new Worker('./milk-worker.js');
    const finish = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    // Building shaders can hold this page for longer than the converter takes. The
    // answer is then waiting in line behind the clock, so it gets a moment to be read.
    let timer = setTimeout(() => {
      timer = setTimeout(() => {
        finish();
        reject(Object.assign(new Error('MilkDrop conversion exceeded 12 seconds.'), { slow: true }));
      }, 2000);
    }, 12000);
    worker.onerror = (e) => {
      finish();
      reject(new Error('MilkDrop converter: ' + e.message));
    };
    worker.onmessage = ({ data }) => {
      finish();
      if (data.error) reject(new Error('MilkDrop converter: ' + data.error));
      else {
        try {
          data.preset.budgetedLoops = guardCompiledLoops(data.preset);
          resolve(data.preset);
        } catch (error) {
          reject(error);
        }
      }
    };
    // MD3 accepts versioned bodies without an INI section. Adapt only the
    // conversion copy: the editor and pair exporter keep the source as read.
    const source = raw.replace(/\r/g, '');
    worker.postMessage(
      /^\[preset00\]\s*$/im.test(source)
        ? source.replace(/^\[preset00\]\s*$/im, '[preset00]')
        : '[preset00]\n' + source,
    );
  });
}
// The picture on the scene's canvas, with the stage's size, brightness and hue.
function present(context, gpu, canvas, controls) {
  context.fillStyle = 'black';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const z = 0.65 + 0.7 * controls.scale;
  context.filter =
    'brightness(' + controls.intensity / 0.65 + ') hue-rotate(' + controls.hue * 360 + 'deg)';
  context.drawImage(
    gpu,
    ((1 - z) * canvas.width) / 2,
    ((1 - z) * canvas.height) / 2,
    z * canvas.width,
    z * canvas.height,
  );
  context.filter = 'none';
}
const silence = new Uint8Array(1024).fill(128);
// The preset's own clock follows the Motion control.
const frameTime = (time, previous) =>
  previous === null ? 1 / 30 : Math.min(0.15, Math.max(0.001, time - previous));
const pace = (controls) => 0.25 + 1.875 * controls.motion;
function createSecondPlayer(canvas, descriptor, sprite, shaderTextures) {
  if (sprite)
    throw new Error('A preset sprite needs the standard player. Choose it for deck B or remove the sprite.');
  const gpu = document.createElement('canvas');
  gpu.width = canvas.width;
  gpu.height = canvas.height;
  const player = createProjectMPlayer(gpu, descriptor, shaderTextures, mesh);
  const context = canvas.getContext('2d', { alpha: false });
  let previous = null;
  return {
    engine: 'projectm',
    spritePose() {},
    render(time, controls, audio, mix = 1, live = null) {
      player.render(frameTime(time, previous) * pace(controls), audio.waveform || silence, live);
      previous = time;
      present(context, gpu, canvas, controls);
    },
    dispose() {
      player.dispose();
      gpu.width = 1;
    },
  };
}
// descriptor.source lets the second player take over when a preset's shader
// turns out not to work in the first one.
/**
 * Reads a preset for the player that can show it: the standard one, or projectM
 * when the converter cannot read it. `engine` 'projectm' asks for projectM.
 * `slow` marks a preset that only ran out of time: try the standard player again.
 */
export async function openMilk(source, engine = '') {
  if (engine === 'projectm') return readForProjectM(source);
  const spare = loadProjectM().catch(() => null);
  try {
    const preset = await parseMilk(source);
    await spare;
    return { ...preset, source };
  } catch (error) {
    await spare;
    if (!projectMReady() || !hasClassicBody(String(source))) throw error;
    const second = await readForProjectM(source);
    return error.slow ? { ...second, slow: true } : second;
  }
}
export function createMilkPlayer(canvas, descriptor, sprite = null, shaderTextures = null) {
  if (descriptor.engine === 'projectm')
    return createSecondPlayer(canvas, descriptor, sprite, shaderTextures);
  try {
    return createFirstPlayer(canvas, descriptor, sprite, shaderTextures);
  } catch (error) {
    if (!descriptor.source || sprite || !projectMReady() || error.code) throw error;
    try {
      return createSecondPlayer(canvas, descriptor, null, shaderTextures);
    } catch {
      throw error;
    }
  }
}
function createFirstPlayer(canvas, descriptor, sprite, shaderTextures) {
  const refs = descriptor.shaderTextureRefs || [];
  const missing = refs.filter((r) => !shaderTextures?.has(r.name.toLowerCase()));
  if (missing.length) throw missingTexturesError(missing.map((r) => r.name));
  const gpu = document.createElement('canvas');
  gpu.width = canvas.width;
  gpu.height = canvas.height;
  const gl = gpu.getContext('webgl2', {
    alpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl)
    throw new Error(
      'Classic MilkDrop playback requires WebGL 2. Enable hardware acceleration or choose a native scene.',
    );
  let visualizer,
    spriteRuntime,
    burner,
    extraTextures = [];
  function dispose() {
    burner?.dispose();
    spriteRuntime?.dispose();
    spriteRuntime = null;
    for (const tex of extraTextures) gl.deleteTexture(tex);
    extraTextures = [];
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  try {
    const api = window.butterchurn.default || window.butterchurn;
    visualizer = api.createVisualizer(null, gpu, {
      width: gpu.width,
      height: gpu.height,
      meshWidth: mesh,
      meshHeight: (mesh * 3) / 4,
      pixelRatio: 1,
      textureRatio: 1,
    });
    extraTextures = registerShaderTextures(gl, visualizer.renderer, refs, shaderTextures);
    const preset = structuredClone(descriptor);
    delete preset.shaderTextureRefs;
    delete preset.source;
    const inline = preset.inlineShaders || {};
    delete preset.inlineShaders;
    const passes = ['warp', 'comp'];
    const namedPasses = new Set(refs.flatMap((r) => r.passes));
    for (const pass of passes) {
      if (namedPasses.has(pass) && !inline[pass])
        throw Error('Unsupported ' + pass + ' shader syntax for named textures.');
      if (inline[pass]) preset[pass] = inline[pass];
    }
    makeRoom(gl, visualizer.renderer, preset);
    withLoopBudget(descriptor.budgetedLoops, initLoopLimit, 'initialization', () =>
      visualizer.loadPreset(preset, 0),
    );
    // The pinned player does not throw when a WebGL shader fails to link.
    // Check both passes before replacing a working live scene.
    const failed = () =>
      passes.filter((pass) => {
        const program = visualizer.renderer[pass + 'Shader'].shaderProgram;
        return !gl.getProgramParameter(program, gl.LINK_STATUS);
      });
    let failures = failed();
    if (failures.some((p) => namedPasses.has(p)))
      throw Error(
        'Unsupported MilkDrop ' + failures.join(' and ') + ' shader with named texture bindings.',
      );
    if (failures.some((pass) => inline[pass])) {
      const retry = structuredClone(descriptor);
      for (const pass of passes) {
        if (inline[pass] && !failures.includes(pass)) retry[pass] = inline[pass];
      }
      withLoopBudget(descriptor.budgetedLoops, initLoopLimit, 'initialization', () =>
        visualizer.loadPreset(retry, 0),
      );
      failures = failed();
    }
    if (failures.length)
      throw new Error('Unsupported MilkDrop ' + failures.join(' and ') + ' shader on this renderer.');
    setShaderTextureSizes(gl, visualizer.renderer, refs, shaderTextures);
    sendManyQ(gl, visualizer.renderer, descriptor);
    if (sprite) spriteRuntime = attachSpriteFeedback(gl, visualizer.renderer, sprite);
    burner = createBurner(gl, visualizer.renderer);
  } catch (e) {
    dispose();
    throw e;
  }
  const context = canvas.getContext('2d', { alpha: false });
  const fftPrograms = ['warp', 'comp']
    .map((pass) => {
      const program = visualizer.renderer[pass + 'Shader'].shaderProgram;
      return {
        program,
        bins: gl.getUniformLocation(program, 'stageBins[0]'),
        rate: gl.getUniformLocation(program, 'stageNyquist'),
      };
    })
    .filter((item) => item.bins !== null);
  const spectrum = fftPrograms.length ? createShaderSpectrum() : null;
  let previous = null,
    loopFailure = null;
  const applyLive = createMilkLive();
  return {
    spritePose() {
      return spriteRuntime?.pose();
    },
    // live: preset values set on the stage, such as { zoom, q1 } (milk-inputs.js).
    render(time, controls, audio, mix = 1, live = null) {
      if (loopFailure) throw loopFailure;
      applyLive(visualizer.renderer.presetEquationRunner, live);
      const samples = audio.waveform || silence;
      if (spectrum) {
        const bins = spectrum(samples);
        for (const item of fftPrograms) {
          gl.useProgram(item.program);
          gl.uniform1fv(item.bins, bins);
          gl.uniform1f(item.rate, (audio.sampleRate || 44100) / 2);
        }
      }
      const elapsed = frameTime(time, previous);
      previous = time;
      spriteRuntime?.begin(time, mix);
      burner.begin(time);
      try {
        withLoopBudget(descriptor.budgetedLoops, frameLoopLimit, 'frame', () =>
          visualizer.render({
            elapsedTime: elapsed * pace(controls),
            audioLevels: {
              timeByteArray: samples,
              timeByteArrayL: samples,
              timeByteArrayR: samples,
            },
          }),
        );
      } catch (error) {
        if (descriptor.budgetedLoops && error.code === 'EIDOLARIUM_EEL_BUDGET')
          loopFailure = error;
        throw error;
      } finally {
        burner.end();
        spriteRuntime?.end();
      }
      present(context, gpu, canvas, controls);
    },
    dispose,
  };
}
