import fs from 'node:fs';
import path from 'node:path';
import { renderFile } from './render.js';
import { resolveTarget } from './targets.js';
import { MODULES_DIR } from './paths.js';

const NAME = 'skill-workflow';
const MARKER = '<!-- fudou-ryouho-workflow:skill -->';

const source = path.join(MODULES_DIR, NAME);
const files = () => fs.readdirSync(source).filter(file => file.endsWith('.md')).sort();
const destination = home => path.join(home, '.claude', 'skills', NAME);
const read = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;

// The skill is for Claude Code only: it follows a target that writes its CLAUDE.md.
export function wantsSkill(targets, home) {
  const claude = resolveTarget({ name: 'claude' }, { home });
  return targets.some(target => resolveTarget(target, { home }) === claude);
}

const installed = home => read(path.join(destination(home), 'SKILL.md'))?.includes(MARKER) === true;

// Without our SKILL.md, any file with one of our names belongs to someone else.
function foreign(home) {
  return !installed(home) && files().some(name => fs.existsSync(path.join(destination(home), name)));
}

export function skillPlan({ targets, values, home, platform }) {
  if (!wantsSkill(targets, home)) return [];
  const dir = destination(home);
  if (foreign(home)) return [{ file: dir, status: 'skipped' }];
  return files().map(name => {
    const file = path.join(dir, name);
    const before = read(file);
    const after = renderFile(path.join(source, name), path.join(MODULES_DIR, 'sync-bare', 'os'), values, platform) + '\n';
    return { file, exists: before !== null, after, status: after === before ? 'unchanged' : before === null ? 'created' : 'updated' };
  });
}

export function skillRemovalPlan({ home }) {
  if (foreign(home)) return [{ file: destination(home), status: 'skipped' }];
  if (!installed(home)) return [];
  return files().map(name => path.join(destination(home), name))
    .filter(file => fs.existsSync(file))
    .map(file => ({ file, status: 'removed', remove: true }));
}

// Only an empty directory goes: whatever else the user put there stays.
export function pruneSkillDirectory(home) {
  const dir = destination(home);
  try {
    // A link is the user's own arrangement.
    if (!fs.lstatSync(dir).isSymbolicLink()) fs.rmdirSync(dir);
  } catch { /* not empty or already gone */ }
}
