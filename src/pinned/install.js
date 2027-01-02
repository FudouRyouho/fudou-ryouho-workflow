import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from '../backup.js';
import { loadConfig } from '../config.js';
import { createJournal } from '../journal.js';
import { claudeDir } from '../targets.js';
import { cliVersion } from '../version.js';

const read = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
const skillsDir = (where) => path.join(claudeDir(where), 'skills');

function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort();
}

// Every installed file carries the mark, so what is ours can be told apart
// without a list, even after the build that made it is gone.
const ownFiles = (dir, mark) => filesIn(dir).filter((name) => name.endsWith('.md') && read(path.join(dir, name)).includes(mark));

const removed = (dir, names) => names.map((name) => path.join(dir, name)).map((file) => ({ file, before: read(file), status: 'removed' }));

/** What installing the skills of the folder `from` would do in Claude Code; they hold only Markdown. */
export function skillRows(from, skills, mark, where) {
  return skills.flatMap((skill) => {
    const source = path.join(from, skill);
    const to = path.join(skillsDir(where), skill);
    const names = filesIn(source);
    const own = new Set(ownFiles(to, mark));
    if (names.some((name) => fs.existsSync(path.join(to, name)) && !own.has(name))) return [{ file: to, status: 'skipped' }];
    return [
      ...names.map((name) => {
        const file = path.join(to, name);
        const before = read(file);
        const after = `${read(path.join(source, name)).trimEnd()}\n\n${mark}\n`;
        return { file, before, after, status: before === null ? 'created' : before === after ? 'unchanged' : 'updated' };
      }),
      ...removed(to, [...own].filter((name) => !names.includes(name))),
    ];
  });
}

export function skillRemovalRows(skills, mark, where) {
  return skills.map((skill) => path.join(skillsDir(where), skill)).flatMap((dir) => removed(dir, ownFiles(dir, mark)));
}

// Only empty folders go: whatever else the user put there stays.
function prune(file, root) {
  for (let dir = path.dirname(file); dir !== root && dir.startsWith(root); dir = path.dirname(dir)) {
    try {
      // A link is the user's own arrangement.
      if (fs.lstatSync(dir).isSymbolicLink()) return;
      fs.rmdirSync(dir);
    } catch { return; }
  }
}

/** Writes the planned rows with a backup; `first` names the file written before the others. */
export function applyRows(rows, { dir, home, env, dryRun, first, journal = createJournal() }) {
  const changed = rows.filter((row) => ['created', 'updated', 'removed'].includes(row.status));
  if (!dryRun && changed.length) {
    const keep = resolveKeep(loadConfig(dir) ?? {});
    const existing = changed.map((row) => row.file).filter((file) => fs.existsSync(file));
    journal.expect(changed.map((row) => row.file));
    if (existing.length) journal.snapshot(createSnapshot({ dir, files: existing, cliVersion: cliVersion() }).id);
    // Nothing is written over a file that is not what was planned.
    changed.sort((a, b) => (b.file === first) - (a.file === first));
    const moved = changed.find((row) => read(row.file) !== row.before);
    if (moved) throw new Error(`${moved.file} changed meanwhile. Nothing was changed; run the command again.`);
    for (const row of changed) {
      journal.write(row.file, row.status, () => {
        if (row.after === undefined) {
          fs.rmSync(row.file);
          prune(row.file, skillsDir({ home, env }));
        } else {
          fs.mkdirSync(path.dirname(row.file), { recursive: true });
          writeFileAtomic(row.file, row.after);
        }
      });
    }
    if (existing.length) pruneSnapshots(dir, keep);
  }
  return rows.map(({ file, status }) => ({ file, status }));
}
