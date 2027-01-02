import fs from 'node:fs';
import path from 'node:path';
import { renameFolder } from './rename.js';

/** Applies exact text replacements, { id, file, find, replace }; each must match once. */
export function patcher(patches) {
  const pending = new Set(patches);
  return {
    apply(file, text) {
      for (const patch of patches.filter((p) => p.file === file)) {
        const parts = text.split(patch.find);
        if (parts.length !== 2) throw new Error(`Patch "${patch.id}" must match once in ${file}, found ${parts.length - 1} times. Nothing was built.`);
        text = parts.join(patch.replace);
        pending.delete(patch);
      }
      return text;
    },
    touches: (file) => patches.some((p) => p.file === file),
    finish() {
      for (const patch of pending) throw new Error(`Patch "${patch.id}" names ${patch.file}, which is not part of the build. Nothing was built.`);
    },
  };
}

export function writeFiles(stage, files) {
  for (const [file, content] of files) {
    const target = path.join(stage, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

// The build that works stays reachable until the new one has taken its place.
export function replaceBuild(stage, { current, previous }) {
  if (fs.existsSync(current)) {
    fs.rmSync(previous, { recursive: true, force: true, maxRetries: 5 });
    renameFolder(current, previous);
  }
  try {
    renameFolder(stage, current);
  } catch (error) {
    if (fs.existsSync(previous)) renameFolder(previous, current);
    throw error;
  }
  fs.rmSync(previous, { recursive: true, force: true, maxRetries: 5 });
}
