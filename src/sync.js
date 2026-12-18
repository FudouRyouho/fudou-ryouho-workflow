import fs from 'node:fs';
import path from 'node:path';
import { injectSection } from './markers.js';
import { renderModule } from './render.js';
import { resolveTarget } from './targets.js';
import { MODULES_DIR, PACKAGE_JSON } from './paths.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';

export const MODULE_IDS = ['sync-bare'];

export function syncAll({ config, dir, home, env, platform, dryRun, now = new Date(), cliVersion }) {
  const keep = resolveKeep(config);
  const rendered = Object.fromEntries(
    MODULE_IDS.map((id) => [id, renderModule(path.join(MODULES_DIR, id), config.values, platform)]),
  );
  const plan = config.targets.map((target) => {
    const file = resolveTarget(target, { home });
    const exists = fs.existsSync(file);
    const before = exists ? fs.readFileSync(file, 'utf8') : '';
    let after = before;
    for (const id of MODULE_IDS) after = injectSection(after, id, rendered[id]);
    return { file, exists, after, status: after === before ? 'unchanged' : exists ? 'updated' : 'created' };
  });

  const changed = plan.filter((p) => p.status !== 'unchanged');
  if (!dryRun && changed.length) {
    const existing = [...new Set(changed.filter((p) => p.exists).map((p) => p.file))];
    if (existing.length) {
      const version = cliVersion ?? JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8')).version;
      createSnapshot({ dir, files: existing, cliVersion: version, now });
    }
    for (const p of changed) {
      fs.mkdirSync(path.dirname(p.file), { recursive: true });
      fs.writeFileSync(p.file, p.after);
    }
    if (existing.length) pruneSnapshots(dir, keep);
  }
  return plan.map(({ file, status }) => ({ file, status }));
}
