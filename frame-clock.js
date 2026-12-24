// Drives the studio's render loop. While the studio is visible it follows the
// display (requestAnimationFrame). When the browser hides it (minimized, behind
// another window, or covered by a full-screen projector window on the same
// display), animation frames stop, so a worker timer takes over: projector
// windows, recording and network outputs keep receiving frames.
// The worker waits for each frame to be drawn before it asks for the next. Frames
// that take longer than their turn would otherwise pile up, and the page would
// answer nothing else while it is hidden.
const DRAWN = -1;
const WORKER = `let timer=0,waiting=false;onmessage=(e)=>{waiting=false;if(e.data===${DRAWN})return;clearInterval(timer);if(e.data>0)timer=setInterval(()=>{if(!waiting){waiting=true;postMessage(0)}},1000/e.data)}`;

export function createFrameClock(tick, { hiddenFps = 60, doc = globalThis.document, enabled = () => true } = {}) {
  let running = false,
    raf = 0,
    worker = null,
    url = '',
    hiddenTicks = 0,
    last = -Infinity;
  function onFrame(stamp) {
    raf = 0;
    if (!running) return;
    last = performance.now();
    tick(stamp);
    schedule();
  }
  function schedule() {
    if (running && !raf && !doc.hidden) raf = requestAnimationFrame(onFrame);
  }
  function startWorker() {
    try {
      if (!worker) {
        url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
        worker = new Worker(url);
        worker.onmessage = () => {
          try {
            if (!running || !doc.hidden || !enabled()) return;
            hiddenTicks++;
            last = performance.now();
            tick(performance.now());
          } finally {
            worker?.postMessage(DRAWN);
          }
        };
      }
      worker.postMessage(hiddenFps);
    } catch {
      /* Without workers the loop simply pauses while hidden, as before. */
    }
  }
  function stopWorker() {
    worker?.postMessage(0);
  }
  function sync() {
    if (!running) return;
    if (doc.hidden && enabled()) startWorker();
    else if (doc.hidden) stopWorker();
    else {
      stopWorker();
      schedule();
    }
  }
  doc.addEventListener('visibilitychange', sync);
  return {
    start() {
      running = true;
      sync();
      schedule();
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
      raf = 0;
      stopWorker();
    },
    /** Called on every frame of a VR or AR session. A headset can stop the page's
        own animation frames while it shows one, so draw here if none came. */
    drive(quietMs = 40) {
      const now = performance.now();
      if (!running || now - last < quietMs) return;
      last = now;
      tick(now);
    },
    /** Frames delivered by the worker while hidden (for diagnostics and tests). */
    get hiddenTicks() {
      return hiddenTicks;
    },
    dispose() {
      this.stop();
      doc.removeEventListener('visibilitychange', sync);
      worker?.terminate();
      worker = null;
      if (url) URL.revokeObjectURL(url);
    },
  };
}
