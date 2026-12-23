import fs from 'node:fs';
import path from 'node:path';
import { injectSection } from './markers.js';
import { resolveTarget } from './targets.js';
import { writeFileAtomic } from './atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';
import { MODULE_IDS } from './sync.js';
import { pruneSkillDirectory, skillRemovalPlan, wantsSkill } from './skill.js';
import { cliVersion as readCliVersion } from './version.js';

/**
 * Remove the managed block from every target. Everything is planned (and malformed markers refused)
 * before the first write; changed files are snapshotted first so `restore` can undo it.
 * Target files are never deleted, even when they end up empty; the files of the installed skill are.
 */
export function uninstallAll({ targets, config, dir, home, dryRun, now = new Date(), cliVersion }) {
  const keep = resolveKeep(config ?? {});
  const plan = targets.map((target) => {
    const file = resolveTarget(target, { home });
    if (!fs.existsSync(file)) return { file, status: 'absent' };
    const before = fs.readFileSync(file, 'utf8');
    let after = before;
    for (const id of MODULE_IDS) after = injectSection(after, id, '');
    return { file, after, status: after === before ? 'unchanged' : 'removed' };
  });

  if (wantsSkill(targets, home)) plan.push(...skillRemovalPlan({ home }));

  const changed = plan.filter((p) => p.status === 'removed');
  if (!dryRun && changed.length) {
    createSnapshot({ dir, files: [...new Set(changed.map((p) => p.file))], cliVersion: cliVersion ?? readCliVersion(), now });
    for (const p of changed) {
      if (p.remove) fs.rmSync(p.file);
      else writeFileAtomic(p.file, p.after);
    }
    if (changed.some((p) => p.remove)) pruneSkillDirectory(home);
    pruneSnapshots(dir, keep);
  }
  return plan.map(({ file, status }) => ({ file, status }));
}

// "design build" works in folders with six random characters at the end; one
// that was interrupted leaves them behind.
function unfinishedBuilds(dir) {
  const root = path.join(dir, 'design');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((name) => /^(build|fetch)-[A-Za-z0-9]{6}$/.test(name)).map((name) => 'design/' + name);
}

/** Delete only what this CLI creates in the data directory, then the directory itself if it is empty. */
export function purgeDataDir({ dir, dryRun }) {
  const owned = ['config.json', 'backups', 'design/source.git', 'design/current', 'design/current.previous', ...unfinishedBuilds(dir)].map((name) => path.join(dir, name)).filter((p) => fs.existsSync(p));
  const hadBackups = owned.some((p) => path.basename(p) === 'backups');
  if (!dryRun) {
    for (const p of owned) fs.rmSync(p, { recursive: true, force: true });
    try { fs.rmdirSync(path.join(dir, 'design')); } catch { /* the same */ }
    try { fs.rmdirSync(dir); owned.push(dir); } catch { /* not empty or already gone: leave it */ }
  }
  return { paths: owned, hadBackups };
}
