import fs from 'node:fs';
import path from 'node:path';
import { injectSection } from './markers.js';
import { resolveTarget } from './targets.js';
import { readUtf8, writeFileAtomic } from './atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';
import { MODULE_IDS } from './sync.js';
import { pruneSkillDirectory, skillRemovalPlan, wantsSkill } from './skill.js';
import { designFolders } from './design/folders.js';
import { cliVersion as readCliVersion } from './version.js';

/**
 * Remove the managed block from every target. Everything is planned (and malformed markers refused)
 * before the first write; changed files are snapshotted first so `restore` can undo it.
 * Target files are never deleted, even when they end up empty; the files of the installed skill are.
 */
export function uninstallAll({ targets, config, dir, home, env, dryRun, now = new Date(), cliVersion, also = [] }) {
  const keep = resolveKeep(config ?? {});
  const plan = targets.map((target) => {
    const file = resolveTarget(target, { home, env });
    if (!fs.existsSync(file)) return { file, status: 'absent' };
    const before = readUtf8(file);
    let after = before;
    for (const id of MODULE_IDS) after = injectSection(after, id, '');
    return { file, after, status: after === before ? 'unchanged' : 'removed' };
  });

  if (wantsSkill(targets, { home, env })) plan.push(...skillRemovalPlan({ home, env }));

  const changed = plan.filter((p) => p.status === 'removed');
  // `also`: files the caller changes after this, kept in the same snapshot so one restore returns all.
  const files = [...new Set([...changed.map((p) => p.file), ...also])];
  if (!dryRun && files.length) {
    createSnapshot({ dir, files, cliVersion: cliVersion ?? readCliVersion(), now });
    for (const p of changed) {
      if (p.remove) fs.rmSync(p.file);
      else writeFileAtomic(p.file, p.after);
    }
    if (changed.some((p) => p.remove)) pruneSkillDirectory({ home, env });
    pruneSnapshots(dir, keep);
  }
  return plan.map(({ file, status }) => ({ file, status }));
}

/** Delete only what this CLI creates in the data directory, then the directory itself if it is empty. */
export function purgeDataDir({ dir, dryRun }) {
  const design = designFolders(dir);
  const owned = [path.join(dir, 'config.json'), path.join(dir, 'backups'), ...Object.values(design.contents)].filter((p) => fs.existsSync(p));
  const hadBackups = owned.some((p) => path.basename(p) === 'backups');
  if (!dryRun) {
    for (const p of owned) fs.rmSync(p, { recursive: true, force: true });
    try { fs.rmdirSync(design.root); } catch { /* the same */ }
    try { fs.rmdirSync(dir); owned.push(dir); } catch { /* not empty or already gone: leave it */ }
  }
  return { paths: owned, hadBackups };
}
