import path from 'node:path';

/**
 * Everything the design module keeps in the data directory. "uninstall --purge"
 * deletes these by name, so a new folder has to be listed here.
 */
export function designFolders(dir) {
  const root = path.join(dir, 'design');
  const inside = (name) => path.join(root, name);
  return {
    root,
    contents: { source: inside('source.git'), current: inside('current'), previous: inside('current.previous'), work: inside('work') },
  };
}
