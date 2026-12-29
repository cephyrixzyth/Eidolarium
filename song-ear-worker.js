// The slow part of knowing songs by ear, away from the picture.
import { createEar, songIndex, songPrint } from './song-ear.js';

const ear = createEar();
let index = songIndex([]);
onmessage = ({ data }) => {
  try {
    if (data.hear) ear.push(data.hear, data.rate);
    else if (data.songs) {
      index = songIndex(data.songs);
      ear.clear();
    } else if (data.clear) ear.clear();
    else if (data.look) postMessage({ id: data.look, found: ear.look(index), ready: ear.ready });
    else if (data.print) {
      const print = songPrint(data.planes, data.rate);
      postMessage({ id: data.print, print }, [print.keys.buffer, print.times.buffer]);
    }
  } catch (e) {
    postMessage({ id: data.look || data.print || 0, error: e.message });
  }
};
