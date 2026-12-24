// Shows a clip at the moment the program asks for. While the program's clock runs
// on evenly, the clip plays by itself and is only held in step, because seeking to
// every picture shows no more than about half of them. Anything else (a jump, a
// loop, a pause, a clip run backwards) is a seek.

const STEADY = 4; // Even steps before the clip plays by itself.
const APART = 0.15; // Seconds out of step that need a seek.
const STILL_MS = 60; // Standing still this long is a pause, not a slow clock.
const GONE_MS = 250; // Not asked for this long: nobody is showing the clip.
const RATES = [0.1, 4];

export function createClipFollower(video, { now = () => performance.now(), onLeft = () => {} } = {}) {
  let target = NaN,
    movedAt = 0,
    askedAt = 0,
    rate = 0,
    steady = 0,
    playing = false,
    refused = false,
    watch = null;

  function stop() {
    steady = 0;
    if (!playing) return;
    playing = false;
    clearInterval(watch);
    video.pause();
  }
  function start() {
    playing = true;
    watch = setInterval(() => {
      if (now() - askedAt < GONE_MS) return;
      stop();
      onLeft();
    }, GONE_MS);
  }
  function play() {
    if (!video.paused) return;
    // A browser that will not play it leaves the seeks.
    video.play()?.catch((e) => {
      if (e?.name === 'AbortError' || !playing) return;
      refused = true;
      stop();
    });
  }

  return {
    // True when the clip has to be sought to `next`; false while it plays there by itself.
    follow(next) {
      const at = now(),
        step = next - target,
        gap = (at - movedAt) / 1000;
      askedAt = at;
      if (step === 0) {
        if (playing && at - movedAt > STILL_MS) stop();
        return !playing;
      }
      target = next;
      movedAt = at;
      const speed = step / gap;
      if (gap > 0.25 || !(speed > RATES[0] / 2 && speed < RATES[1] * 2)) {
        // A loop starts over: the clip goes on playing from there.
        if (!(step < 0 && gap <= 0.25)) stop();
        return true;
      }
      rate = steady ? rate + (speed - rate) * 0.1 : speed;
      steady++;
      if (!playing) {
        if (refused || steady < STEADY || rate < RATES[0] || rate > RATES[1]) return true;
        start();
      }
      const behind = next - video.currentTime;
      const pace = rate * (1 + Math.max(-0.2, Math.min(0.2, behind * 2)));
      if (Math.abs(video.playbackRate - pace) > rate * 0.02) video.playbackRate = pace;
      play();
      return Math.abs(behind) > APART;
    },
    stop,
    get playing() {
      return playing;
    },
  };
}
