import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { refuseHardLinks, writeFileAtomic } from './atomic-write.js';
import { createJournal } from './journal.js';

export const MANIFEST = 'manifest.json';
export const DEFAULT_KEEP = 10;

const backupsRoot = (dir) => path.join(dir, 'backups');

export function resolveKeep(config) {
  const keep = config.backupKeep ?? DEFAULT_KEEP;
  if (!Number.isInteger(keep) || keep < 1) throw new Error('Invalid "backupKeep": it must be an integer >= 1.');
  return keep;
}

/** Copy every file into one new snapshot directory and record a manifest. Throws before returning if anything fails. */
export function createSnapshot({ dir, files, cliVersion, now = new Date(), preRestore = false }) {
  const root = backupsRoot(dir);
  fs.mkdirSync(root, { recursive: true });
  const base = now.toISOString().replace(/[:.]/g, '-');
  let id = base;
  for (let n = 1; ; id = `${base}-${String(++n).padStart(3, '0')}`) {
    try { fs.mkdirSync(path.join(root, id), { mode: 0o700 }); break; } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  const snapshot = path.join(root, id);
  try {
    const entries = files.map((file, i) => {
      const content = fs.readFileSync(file);
      const backup = `${i + 1}-${path.basename(file)}.bak`;
      fs.writeFileSync(path.join(snapshot, backup), content, { mode: 0o600 });
      return { original: path.resolve(file), backup, sha256: crypto.createHash('sha256').update(content).digest('hex'), size: content.length };
    });
    const manifest = { version: 1, createdAt: now.toISOString(), cliVersion, ...(preRestore && { preRestore }), files: entries };
    writeFileAtomic(path.join(snapshot, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
    return { id, manifest };
  } catch (err) {
    fs.rmSync(snapshot, { recursive: true, force: true });
    throw err;
  }
}

// The names createSnapshot gives.
const SNAPSHOT_ID = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z(-\d{3})?$/;

/** The manifest of a snapshot folder, or null when it cannot be read as one. */
function readManifest(folder) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, MANIFEST), 'utf8'));
    return manifest.version === 1 && Array.isArray(manifest.files) ? manifest : null;
  } catch { return null; }
}

const entries = (dir) => {
  const root = backupsRoot(dir);
  return fs.existsSync(root) && fs.statSync(root).isDirectory() ? fs.readdirSync(root) : [];
};

/** Newest first. Directories without a valid manifest (legacy layout) are ignored. */
export function listSnapshots(dir) {
  const snaps = entries(dir).map((id) => ({ id, manifest: readManifest(path.join(backupsRoot(dir), id)) }));
  return snaps.filter((s) => s.manifest).sort((a, b) => (a.id < b.id ? 1 : -1));
}

/** Folders this CLI made: named like a snapshot and holding a manifest, readable or not. */
export function ownSnapshotIds(dir) {
  return entries(dir).filter((id) => SNAPSHOT_ID.test(id) && fs.existsSync(path.join(backupsRoot(dir), id, MANIFEST)));
}

/** The newest snapshot that no restore took, so asking twice gives the same one. Refusing when a newer one is damaged: restoring an older one would be a surprise. */
export function latestSnapshot(dir) {
  const id = listSnapshots(dir).find((s) => !s.manifest.preRestore)?.id;
  const damaged = ownSnapshotIds(dir).filter((own) => !readManifest(path.join(backupsRoot(dir), own))).sort().at(-1);
  if (damaged && (!id || damaged > id)) {
    throw new Error(`The newest snapshot, ${damaged}, is damaged. Nothing was restored; name another one from "backup list".`);
  }
  return id;
}

export function pruneSnapshots(dir, keep) {
  const removed = listSnapshots(dir).slice(keep).map((s) => s.id);
  for (const id of removed) fs.rmSync(path.join(backupsRoot(dir), id), { recursive: true, force: true });
  return removed;
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * Restore every file of a snapshot to its original path.
 * Everything is verified before the first write; files that would change are snapshotted first,
 * so a restore can itself be undone. It does not prune: the source snapshot must survive.
 */
export function restoreSnapshot({ dir, id, dryRun, cliVersion, now = new Date(), journal = createJournal() }) {
  const snap = listSnapshots(dir).find((s) => s.id === id);
  if (!snap) throw new Error(`Unknown snapshot "${id}". Run "backup list" to see the available ones.`);
  const plan = snap.manifest.files.map((e) => {
    if (!path.isAbsolute(e.original ?? '') || path.basename(e.backup ?? '') !== e.backup || e.backup === '') {
      throw new Error(`Snapshot "${id}" has an unsafe manifest entry; refusing to restore.`);
    }
    const source = path.join(backupsRoot(dir), id, e.backup);
    if (!fs.existsSync(source)) throw new Error(`Snapshot "${id}" is missing ${e.backup}; refusing to restore.`);
    const content = fs.readFileSync(source);
    if (sha256(content) !== e.sha256) throw new Error(`Snapshot "${id}" is corrupt: ${e.backup} does not match its checksum; refusing to restore.`);
    const exists = fs.existsSync(e.original);
    const same = exists && Buffer.compare(fs.readFileSync(e.original), content) === 0;
    return { file: e.original, content, exists, status: same ? 'unchanged' : exists ? 'restored' : 'recreated' };
  });
  const changed = plan.filter((p) => p.status !== 'unchanged');
  let preRestore = null;
  refuseHardLinks(changed.filter((p) => p.exists).map((p) => p.file));
  if (!dryRun && changed.length) {
    const existing = [...new Set(changed.filter((p) => p.exists).map((p) => p.file))];
    journal.expect(changed.map((p) => p.file));
    if (existing.length) {
      preRestore = createSnapshot({ dir, files: existing, cliVersion, now, preRestore: true }).id;
      journal.snapshot(preRestore);
    }
    for (const p of changed) {
      journal.write(p.file, p.status, () => {
        fs.mkdirSync(path.dirname(p.file), { recursive: true });
        writeFileAtomic(p.file, p.content);
      });
    }
  }
  return { results: plan.map(({ file, status }) => ({ file, status })), preRestore };
}
