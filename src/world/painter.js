import { signPixels } from './signpaint.js';
import { stonePixels } from './stonepaint.js';

// Most computers and phones have processor cores to spare while the village is
// being built, so the slowest painting is done on one of those. The result is
// the same pixel for pixel; a browser that can't do it paints here instead.

const JOBS = { signPixels, stonePixels };

/** Run a painting job in the background. @param {'signPixels'|'stonePixels'} job */
export function paint(job, args) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./paint.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { worker.terminate(); resolve(e.data); };
    worker.onerror = worker.onmessageerror = (e) => { worker.terminate(); reject(new Error(e.message || 'no background painting')); };
    worker.postMessage({ job, args });
  }).catch((e) => {
    console.info(`Painting in the foreground: ${e.message}`);
    return JOBS[job](args);
  });
}
