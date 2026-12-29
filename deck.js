import { stageContext } from './fine-colour.js';
import { drawTransition } from './transitions.js';
import { createArtworkPlayer } from './artwork.js';
import { createDistancePlayer, DISTANCE_PRESET } from './distance-field.js';
import { createSynth } from './synth.js';
import { createFlamePlayer } from './flame-import.js';
import { createMilkPlayer } from './milk.js';

// liveParams() gives the values set on the stage for this scene, by layer id.
export function makeDeck(scene, size, controls, liveMacros, liveParams) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = size;
  let player, startTime, locatedAt;
  if (scene.kind === 'artwork') player = createArtworkPlayer(canvas, scene.descriptor, { liveMacros, liveParams });
  else if (scene.id === DISTANCE_PRESET.id) player = createDistancePlayer(canvas);
  else if (scene.kind === 'flame') player = createFlamePlayer(canvas, scene.descriptor);
  else if (scene.kind === 'milk') {
    const milk = createMilkPlayer(canvas, scene.descriptor);
    player = {
      render: (t, c, a) => milk.render(t, c, a, 1, liveParams?.()?.['']),
      dispose: milk.dispose,
    };
  }
  else {
    const synth = createSynth(canvas);
    player = {
      render(t, c, a) {
        synth.render(scene.id, t, c, a);
      },
      dispose() {
        synth.dispose?.();
      },
    };
  }
  return {
    scene,
    canvas,
    // The same composition with edits: layers that did not change, and shaders
    // that still compile, carry on from where they are. Throws and changes
    // nothing when the edit does not work.
    update:
      scene.kind === 'artwork'
        ? function (next) {
            player.update(next.descriptor);
            this.scene = next;
          }
        : null,
    controls: { ...controls },
    clips: () => player.clips?.() || [],
    locate(t, elapsed) {
      locatedAt = t - elapsed;
    },
    render(t, a) {
      startTime ??= t;
      const origin = locatedAt ?? (scene.kind === 'artwork' ? startTime : 0);
      player.render(Math.max(0, t - origin), this.controls, a);
    },
    dispose() {
      player.dispose?.();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

// onSceneError(deck, error) is called once when a scene throws while drawing.
// The program then holds the last good picture instead of stopping the show.
export function createMixer(program, { onSceneError } = {}) {
  const ctx = stageContext(program);
  const mix = document.createElement('canvas');
  const brush = stageContext(mix);
  let active = null,
    outgoing = null,
    elapsed = 0,
    fadeLength = 0,
    style = { transition: 'fade', curve: 'linear' };
  function clearOutgoing() {
    outgoing?.dispose();
    outgoing = null;
  }
  // style: { transition, curve } from the cue being taken (see transitions.js).
  function take(next, seconds, nextStyle = {}) {
    style = { transition: nextStyle.transition || 'fade', curve: nextStyle.curve || 'linear' };
    if (outgoing) {
      const frozen = document.createElement('canvas');
      frozen.width = mix.width;
      frozen.height = mix.height;
      stageContext(frozen).drawImage(mix, 0, 0);
      clearOutgoing();
      active?.dispose();
      outgoing = {
        canvas: frozen,
        render() {},
        dispose() {
          frozen.width = 1;
        },
      };
    } else outgoing = active;
    active = next;
    elapsed = 0;
    fadeLength = seconds;
    if (!seconds) clearOutgoing();
    if (program.width !== next.canvas.width || program.height !== next.canvas.height) {
      program.width = next.canvas.width;
      program.height = next.canvas.height;
    }
    if (mix.width !== program.width || mix.height !== program.height) {
      mix.width = program.width;
      mix.height = program.height;
    }
  }
  function render(t, dt, audio, black) {
    if (!active) return;
    if (!active.failed) {
      try {
        active.render(t, audio);
      } catch (e) {
        active.failed = e || new Error('Unknown error');
        onSceneError?.(active, active.failed);
      }
    }
    elapsed += dt;
    if (elapsed >= fadeLength) clearOutgoing();
    if (outgoing) {
      try {
        outgoing.render(t, audio);
      } catch {
        // The scene being faded out has nothing left to show; finish the fade at once.
        clearOutgoing();
      }
    }
    if (outgoing && active.failed) brush.drawImage(outgoing.canvas, 0, 0, mix.width, mix.height);
    else if (outgoing)
      drawTransition(brush, outgoing.canvas, active.canvas, elapsed / fadeLength, style.transition, style.curve, mix.width, mix.height);
    else if (!active.failed) brush.drawImage(active.canvas, 0, 0, mix.width, mix.height);
    // A failed scene leaves the last good picture in the mix.
    display(black);
  }
  function display(black) {
    if (black) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, program.width, program.height);
    } else ctx.drawImage(mix, 0, 0);
  }
  return {
    take,
    render,
    display,
    get active() {
      return active;
    },
    clips: () => active?.clips?.() || [],
    // Seconds left in the running transition (0 when none).
    get fadeRemaining() {
      return outgoing ? Math.max(0, fadeLength - elapsed) : 0;
    },
    dispose() {
      clearOutgoing();
      active?.dispose();
    },
  };
}
