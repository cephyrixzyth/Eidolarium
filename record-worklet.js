// Copies the recorded input in blocks of 2048 frames and posts them to the
// page with the audio-context frame index of their first sample, so the live
// recorder can place them on the same clock as the video frames.
class RecordTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 2048;
    this.planes = null;
    this.fill = 0;
    this.first = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input?.length) return true;
    const channels = Math.min(2, input.length);
    if (!this.planes || this.planes.length !== channels) {
      this.planes = Array.from({ length: channels }, () => new Float32Array(this.size));
      this.fill = 0;
    }
    const n = input[0].length;
    if (this.fill === 0) this.first = currentFrame;
    for (let c = 0; c < channels; c++) this.planes[c].set(input[c], this.fill);
    this.fill += n;
    if (this.fill + n > this.size) {
      this.port.postMessage({ frame: this.first, planes: this.planes.map((p) => p.slice(0, this.fill)) });
      this.fill = 0;
    }
    return true;
  }
}
registerProcessor('eidolarium-record-tap', RecordTap);
