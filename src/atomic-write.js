import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Replaces a file without ever leaving it half written: the content goes to a
// temporary file in the same folder, then a rename swaps it in. An existing
// file keeps its mode and a symbolic link is written through, not replaced
// (dotfile managers link agent files). No locking: single-user CLI.
/** The text of a file that will be rewritten. Anything that is not UTF-8 is refused, not mangled. */
export function readUtf8(file) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  } catch (error) {
    if (error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error;
    throw new Error(file + ' is not UTF-8 text. Nothing was written.');
  }
}

export function writeFileAtomic(file, content, { mode } = {}) {
  let target = file;
  let keep = mode;
  try {
    target = fs.realpathSync(file);
    keep = fs.statSync(target).mode & 0o777;
  } catch { /* A new file. */ }
  const temporary = path.join(path.dirname(target), '.' + path.basename(target) + '.' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, content, { flag: 'wx', mode: keep });
    fs.renameSync(temporary, target);
  } finally { fs.rmSync(temporary, { force: true }); }
}
