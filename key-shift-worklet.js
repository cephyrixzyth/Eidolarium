// Changes the key of the song that plays without its speed, and takes the voice
// out of the middle of the stereo picture. Runs on the audio thread (audio.js).
const LENGTH = 16384; // samples kept, a third of a second

class KeyShift extends AudioWorkletProcessor {
  constructor() {
    super();
    this.key = 0;
    this.voice = 1; // how much of the middle stays
    this.lines = [new Float32Array(LENGTH), new Float32Array(LENGTH)];
    this.at = 0;
    this.phase = 0;
    this.low = [0, 0];
    this.port.onmessage = ({ data }) => Object.assign(this, data);
  }
  process([input], [output]) {
    if (!input.length) return true;
    const [l, r = l] = input,
      ratio = 2 ** (this.key / 12),
      wide = Math.round(sampleRate * 0.075),
      step = (1 - ratio) / wide,
      a = 1 - Math.exp((-2 * Math.PI * 170) / sampleRate);
    for (let i = 0; i < l.length; i++) {
      let [x, y] = [l[i], r[i]];
      if (this.voice < 1) {
        // Bass and drum sit in the middle too, so what is below the voice stays.
        const mid = (x + y) / 2;
        this.low[0] += (mid - this.low[0]) * a;
        this.low[1] += (this.low[0] - this.low[1]) * a;
        const cut = (mid - this.low[1]) * (1 - this.voice);
        x -= cut;
        y -= cut;
      }
      this.lines[0][this.at] = x;
      this.lines[1][this.at] = y;
      if (this.key) {
        // Two readers run through the last moment at another speed and take turns.
        this.phase = (this.phase + step + 1) % 1;
        const other = (this.phase + 0.5) % 1,
          fade = Math.sin(Math.PI * this.phase) ** 2;
        for (let c = 0; c < output.length; c++) output[c][i] = this.read(c, this.phase * wide + 1) * fade + this.read(c, other * wide + 1) * (1 - fade);
      } else {
        output[0][i] = x;
        if (output[1]) output[1][i] = y;
      }
      this.at = (this.at + 1) % LENGTH;
    }
    return true;
  }
  read(c, back) {
    const place = this.at - back + LENGTH,
      whole = Math.floor(place),
      line = this.lines[c];
    return line[whole % LENGTH] * (1 - place + whole) + line[(whole + 1) % LENGTH] * (place - whole);
  }
}
registerProcessor('key-shift', KeyShift);
