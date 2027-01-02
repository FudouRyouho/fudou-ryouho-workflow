import path from 'node:path';

/**
 * Everything kept in the data directory for a pinned release. "uninstall
 * --purge" deletes these by name, so a new folder has to be listed here.
 */
export function pinnedFolders(dir, name) {
  const root = path.join(dir, name);
  const inside = (folder) => path.join(root, folder);
  return {
    root,
    contents: { source: inside('source.git'), current: inside('current'), previous: inside('current.previous'), work: inside('work') },
  };
}
