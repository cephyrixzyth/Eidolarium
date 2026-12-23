// Orders the splats of one layer back to front, off the main thread.
import { sortSplats } from './splat-file.js';
let positions = null;
self.onmessage = ({ data }) => {
  if (data.positions) positions = data.positions;
  if (!data.dir || !positions) return;
  const order = sortSplats(positions, data.dir);
  self.postMessage({ order, dir: data.dir }, [order.buffer]);
};
