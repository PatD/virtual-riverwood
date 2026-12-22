import { signPixels } from './signpaint.js';
import { stonePixels } from './stonepaint.js';

const JOBS = { signPixels, stonePixels };

self.onmessage = ({ data: { job, args } }) => {
  const out = JOBS[job](args);
  self.postMessage(out, Object.values(out).filter((v) => v.buffer).map((v) => v.buffer));
};
