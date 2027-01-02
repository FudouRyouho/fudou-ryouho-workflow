import fs from 'node:fs';

const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Renames a folder that was just written. On Windows an antivirus or the
 * search index can hold its new files for a moment, and the rename is refused
 * until they let go; anything still refused after about ten seconds is real.
 */
export function renameFolder(from, to, { rename = fs.renameSync, wait = pause } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return rename(from, to);
    } catch (error) {
      if (!BUSY.includes(error.code) || attempt === 14) throw error;
      wait(Math.min(50 * 2 ** (attempt - 1), 1000));
    }
  }
}
