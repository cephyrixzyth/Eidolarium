// Finer colour, as an option: the canvases a scene passes on its way out keep
// half floats instead of 256 levels a colour, so slow fades and dark gradients
// lose nothing between layers, cues and the output. Set once, at the start.
let fine = false;
export function setFineColour(on) {
  fine = !!on;
}
/** The 2D context of an opaque canvas on the way to the screen. */
export const stageContext = (canvas, finer = fine) => canvas.getContext('2d', finer ? { alpha: false, colorType: 'float16' } : { alpha: false });
/** Whether a canvas really keeps more than 256 levels; older browsers do not. */
export const isFine = (canvas) => canvas.getContext('2d')?.getContextAttributes?.().colorType === 'float16';
