import fs from 'node:fs';
import path from 'node:path';
import { injectSection } from './markers.js';
import { renderFile, renderModule } from './render.js';
import { resolveTarget } from './targets.js';
import { MODULES_DIR } from './paths.js';
import { cliVersion as readCliVersion } from './version.js';
import { writeFileAtomic } from './atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';
import { skillPlan } from './skill.js';

export const MODULE_IDS = ['sync-bare'];

export function syncAll({ config, dir, home, env, platform, dryRun, now = new Date(), cliVersion }) {
  const keep = resolveKeep(config);
  const rendered = Object.fromEntries(
    MODULE_IDS.map((id) => [id, renderModule(path.join(MODULES_DIR, id), config.values, platform)]),
  );
  // Where the skill is installed, the Claude rules only have to propose it.
  const skill = skillPlan({ targets: config.targets, values: config.values, home, env, platform });
  const claude = skill.length && skill.every((p) => p.status !== 'skipped')
    ? resolveTarget({ name: 'claude' }, { home, env }) : null;
  const short = claude && renderFile(path.join(MODULES_DIR, 'sync-bare', 'rules-claude.md'),
    path.join(MODULES_DIR, 'sync-bare', 'os'), config.values, platform);
  const plan = config.targets.map((target) => {
    const file = resolveTarget(target, { home, env });
    const exists = fs.existsSync(file);
    const before = exists ? fs.readFileSync(file, 'utf8') : '';
    let after = before;
    for (const id of MODULE_IDS) after = injectSection(after, id, file === claude ? short : rendered[id]);
    return { file, exists, after, status: after === before ? 'unchanged' : exists ? 'updated' : 'created' };
  });

  plan.push(...skill);

  const changed = plan.filter((p) => ['created', 'updated'].includes(p.status));
  if (!dryRun && changed.length) {
    const existing = [...new Set(changed.filter((p) => p.exists).map((p) => p.file))];
    if (existing.length) {
      createSnapshot({ dir, files: existing, cliVersion: cliVersion ?? readCliVersion(), now });
    }
    for (const p of changed) {
      fs.mkdirSync(path.dirname(p.file), { recursive: true });
      writeFileAtomic(p.file, p.after);
    }
    if (existing.length) pruneSnapshots(dir, keep);
  }
  return plan.map(({ file, status }) => ({ file, status }));
}
