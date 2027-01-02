import fs from 'node:fs';
import path from 'node:path';
import { injectSection } from './markers.js';
import { resolveTarget, uniqueTargets } from './targets.js';
import { readUtf8, refuseHardLinks, writeFileAtomic } from './atomic-write.js';
import { createSnapshot, ownSnapshotIds, pruneSnapshots, resolveKeep } from './backup.js';
import { MODULE_IDS } from './sync.js';
import { pruneSkillDirectory, skillRemovalPlan, wantsSkill } from './skill.js';
import { designFolders } from './design/folders.js';
import { htmlFolders } from './html/folders.js';
import { cliVersion as readCliVersion } from './version.js';
import { createJournal } from './journal.js';

/**
 * Remove the managed block from every target. Everything is planned (and malformed markers refused)
 * before the first write; changed files are snapshotted first so `restore` can undo it.
 * Target files are never deleted, even when they end up empty; the files of the installed skill are.
 */
export function uninstallAll({ targets, config, dir, home, env, dryRun, now = new Date(), cliVersion, also = [], journal = createJournal() }) {
  const keep = resolveKeep(config ?? {});
  const plan = uniqueTargets(targets, { home, env }).map((target) => {
    const file = resolveTarget(target, { home, env });
    if (!fs.existsSync(file)) return { file, status: 'absent' };
    const before = readUtf8(file);
    let after = before;
    for (const id of MODULE_IDS) after = injectSection(after, id, '', file);
    return { file, after, status: after === before ? 'unchanged' : 'removed' };
  });

  if (wantsSkill(targets, { home, env })) plan.push(...skillRemovalPlan({ home, env }));

  const changed = plan.filter((p) => p.status === 'removed');
  // `also`: files the caller changes after this, kept in the same snapshot so one restore returns all.
  const files = [...new Set([...changed.map((p) => p.file), ...also])];
  refuseHardLinks(changed.map((p) => p.file));
  if (!dryRun && files.length) {
    journal.expect(changed.map((p) => p.file));
    journal.snapshot(createSnapshot({ dir, files, cliVersion: cliVersion ?? readCliVersion(), now }).id);
    for (const p of changed) {
      journal.write(p.file, 'removed', () => (p.remove ? fs.rmSync(p.file) : writeFileAtomic(p.file, p.after)));
    }
    if (changed.some((p) => p.remove)) pruneSkillDirectory({ home, env });
    pruneSnapshots(dir, keep);
  }
  return plan.map(({ file, status }) => ({ file, status }));
}

/** Delete only what this CLI creates in the data directory, then the directory itself if it is empty. */
export function purgeDataDir({ dir, dryRun, journal = createJournal() }) {
  const pinned = [designFolders(dir), htmlFolders(dir)];
  const backups = path.join(dir, 'backups');
  // Only this CLI's snapshots go. With nothing else in it, the folder goes whole.
  const snapshots = ownSnapshotIds(dir).map((id) => path.join(backups, id));
  const foreign = fs.existsSync(backups) && (!fs.statSync(backups).isDirectory() || fs.readdirSync(backups).length > snapshots.length);
  const inBackups = foreign ? snapshots : [backups].filter((p) => fs.existsSync(p));
  // config.json goes last: while it is there, a run that stopped halfway can be repeated.
  const owned = [...inBackups, ...pinned.flatMap(({ contents }) => Object.values(contents)).filter((p) => fs.existsSync(p)),
    ...[path.join(dir, 'config.json')].filter((p) => fs.existsSync(p))];
  const hadBackups = inBackups.length > 0;
  if (!dryRun) {
    for (const p of owned) {
      if (inBackups.includes(p)) journal.backups('deleting');
      journal.write(p, 'deleted', () => fs.rmSync(p, { recursive: true, force: true }));
      if (p === inBackups.at(-1)) journal.backups('deleted');
    }
    for (const { root } of pinned) try { fs.rmdirSync(root); } catch { /* the same */ }
    try { fs.rmdirSync(dir); owned.push(dir); } catch { /* not empty or already gone: leave it */ }
  }
  return { paths: owned, hadBackups, kept: foreign ? backups : null };
}
