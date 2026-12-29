// The voices of a picture on the audio thread (picture-sound.js).
import { PictureVoices } from './picture-sound.js';

class PictureSound extends AudioWorkletProcessor {
  constructor() {
    super();
    this.voices = new PictureVoices(sampleRate);
    this.on = true;
    this.port.onmessage = ({ data }) => (data === 'stop' ? (this.on = false) : this.voices.set(data));
  }
  process(_, [output]) {
    this.voices.fill(output[0], output[1] || output[0]);
    return this.on || this.voices.sounding.size > 0;
  }
}
registerProcessor('picture-sound', PictureSound);
