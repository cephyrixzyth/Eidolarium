// Runs the song analysis off the page's own thread.
import { analyseTrack } from './track-analysis.js';

self.onmessage = ({ data }) => {
  try {
    const result = analyseTrack(data.samples, data.rate, { ...data.options, progress: (progress) => self.postMessage({ progress }) });
    self.postMessage({ result });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
