import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Replaces a file without ever leaving it half written: the content goes to a
// temporary file in the same folder, then a rename swaps it in. An existing
// file keeps its mode and a symbolic link is written through, not replaced
// (dotfile managers link agent files). No locking: single-user CLI.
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
