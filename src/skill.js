import fs from 'node:fs';
import path from 'node:path';
import { renderFile } from './render.js';
import { claudeDir, fileKey, resolveTarget } from './targets.js';
import { readUtf8 } from './atomic-write.js';
import { MODULES_DIR } from './paths.js';

const NAME = 'skill-workflow';
const MARKER = '<!-- fudou-ryouho-workflow:skill -->';

const source = path.join(MODULES_DIR, NAME);
const files = () => fs.readdirSync(source).filter(file => file.endsWith('.md')).sort();
// `where` is { home, env }: what decides the folder of Claude Code.
const destination = where => path.join(claudeDir(where), 'skills', NAME);
const read = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;

// The skill is for Claude Code only: it follows a target that writes its CLAUDE.md.
export function wantsSkill(targets, where) {
  const claude = fileKey(resolveTarget({ name: 'claude' }, where));
  return targets.some(target => fileKey(resolveTarget(target, where)) === claude);
}

const installed = where => read(path.join(destination(where), 'SKILL.md'))?.includes(MARKER) === true;

// Without our SKILL.md, any file with one of our names belongs to someone else.
function foreign(where) {
  return !installed(where) && files().some(name => fs.existsSync(path.join(destination(where), name)));
}

export function skillPlan({ targets, values, home, env, platform }) {
  const where = { home, env };
  if (!wantsSkill(targets, where)) return [];
  const dir = destination(where);
  if (foreign(where)) return [{ file: dir, status: 'skipped' }];
  return files().map(name => {
    const file = path.join(dir, name);
    const before = fs.existsSync(file) ? readUtf8(file) : null;
    const after = renderFile(path.join(source, name), path.join(MODULES_DIR, 'sync-bare', 'os'), values, platform) + '\n';
    return { file, exists: before !== null, after, status: after === before ? 'unchanged' : before === null ? 'created' : 'updated' };
  });
}

export function skillRemovalPlan(where) {
  if (foreign(where)) return [{ file: destination(where), status: 'skipped' }];
  if (!installed(where)) return [];
  return files().map(name => path.join(destination(where), name))
    .filter(file => fs.existsSync(file))
    .map(file => ({ file, status: 'removed', remove: true }));
}

// Only an empty directory goes: whatever else the user put there stays.
export function pruneSkillDirectory(where) {
  const dir = destination(where);
  try {
    // A link is the user's own arrangement.
    if (!fs.lstatSync(dir).isSymbolicLink()) fs.rmdirSync(dir);
  } catch { /* not empty or already gone */ }
}
