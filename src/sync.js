import fs from 'node:fs';
import path from 'node:path';
import { injectSection } from './markers.js';
import { renderModule } from './render.js';
import { resolveTarget } from './targets.js';
import { MODULES_DIR } from './paths.js';

export const MODULE_IDS = ['sync-bare'];

export function syncAll({ config, dir, home, env, platform, dryRun, now = new Date() }) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const rendered = Object.fromEntries(
    MODULE_IDS.map((id) => [id, renderModule(path.join(MODULES_DIR, id), config.values, platform)]),
  );
  return config.targets.map((target) => {
    const file = resolveTarget(target, { home, env });
    const exists = fs.existsSync(file);
    const before = exists ? fs.readFileSync(file, 'utf8') : '';
    let after = before;
    for (const id of MODULE_IDS) after = injectSection(after, id, rendered[id]);
    const status = after === before ? 'unchanged' : exists ? 'updated' : 'created';
    if (status !== 'unchanged' && !dryRun) {
      if (exists) {
        const backup = path.join(dir, 'backups', stamp, `${path.basename(path.dirname(file))}-${path.basename(file)}.bak`);
        fs.mkdirSync(path.dirname(backup), { recursive: true });
        fs.copyFileSync(file, backup);
      }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, after);
    }
    return { file, status };
  });
}
