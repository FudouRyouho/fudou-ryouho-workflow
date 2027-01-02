import { buildHtml } from './build.js';
import { installHtml, uninstallHtml } from './install.js';

const USAGE = 'Usage: fudou-ryouho-workflow html build|install [--dry-run]|uninstall [--dry-run]';

export function htmlCommand([action, ...flags], { dir, home, env, log, report, htmlPin, journal }) {
  const installs = ['install', 'uninstall'].includes(action);
  const dryRun = installs && flags[0] === '--dry-run';
  if (!(installs || action === 'build') || flags.length !== (dryRun ? 1 : 0)) throw new Error(USAGE);
  if (action === 'build') {
    const built = buildHtml({ dir, log, pin: htmlPin });
    const release = `html-skill ${built.tag} (${built.commit.slice(0, 12)})`;
    log(built.unchanged ? `${release} is already in ${built.dir}` : `Copied ${release} to ${built.dir}`);
    log('Run "html install" to add or update the skill in Claude Code.');
    return 0;
  }
  const rows = (action === 'install' ? installHtml : uninstallHtml)({ dir, home, env, dryRun, journal });
  report(log, rows, dryRun);
  const skipped = rows.some((row) => row.status === 'skipped');
  if (skipped) log('Skipped: a skill with the same name was not made by this CLI, so it was left as it is.');
  if (action === 'uninstall' && !rows.length) log('Nothing to remove.');
  if (action === 'install' && !dryRun && !skipped) log('Restart Claude Code. Then ask for an HTML page in plain words, or type /html-skill.');
  return 0;
}
