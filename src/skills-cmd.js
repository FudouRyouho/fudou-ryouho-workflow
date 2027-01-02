import { MODULES_DIR } from './paths.js';
import { applyRows, skillRemovalRows, skillRows } from './pinned/install.js';

const USAGE = 'Usage: fudou-ryouho-workflow skills install [--dry-run]|uninstall [--dry-run]';
const MARK = '<!-- fudou-ryouho-workflow:skills -->';
// One set: grill-mvp reads the SKILL.md of grilling.
const SKILLS = ['grilling', 'grill-mvp', 'versioning'];

export const skillsInstalled = (where) => skillRemovalRows(SKILLS, MARK, where).length > 0;

export function skillsCommand([action, ...flags], { dir, home, env, log, report, journal }) {
  const dryRun = flags[0] === '--dry-run';
  if (!['install', 'uninstall'].includes(action) || flags.length !== (dryRun ? 1 : 0)) throw new Error(USAGE);
  const where = { home, env };
  const planned = action === 'install' ? skillRows(MODULES_DIR, SKILLS, MARK, where) : skillRemovalRows(SKILLS, MARK, where);
  const rows = applyRows(planned, { dir, home, env, dryRun, journal });
  report(log, rows, dryRun);
  if (rows.some((row) => row.status === 'skipped')) log('Skipped: a skill with the same name was not made by this CLI, so it was left as it is.');
  if (action === 'uninstall' && !rows.length) log('Nothing to remove.');
  if (!dryRun && rows.some((row) => row.status === 'created')) log('Restart Claude Code. Then type /grilling, /grill-mvp or /versioning; only you can start them.');
  return 0;
}
