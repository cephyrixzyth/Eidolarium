// Runs song-split.js away from the page, so the show keeps its frame rate.
import { splitSong } from './song-split.js';
import { wavFile } from './wav-file.js';

onmessage = ({ data: { channels, sampleRate, keep } }) => {
  try {
    const sound = {};
    const levels = splitSong(channels, sampleRate, {
      onProgress: (done) => postMessage({ done }),
      onPart: keep
        ? (part, planes) => (sound[part] ||= []).push(planes)
        : null,
    });
    const files = {};
    for (const [part, blocks] of Object.entries(sound)) files[part] = wavFile(blocks, sampleRate);
    postMessage({ levels, files });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
