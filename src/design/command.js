import { buildDesign } from './build.js';
import { jsonResult } from '../json-output.js';
import { checkData, checkDesign, printCheck } from './check.js';
import { installDesign, uninstallDesign } from './install.js';

const USAGE = 'Usage: fudou-ryouho-workflow design build|check [--json]|mcp|install [--dry-run]|uninstall [--dry-run]';

export async function designCommand(argv, { dir, home, env, log, report, fetchLatest, designPin, designPatches, stripTypes, journal }) {
  const json = argv.includes('--json');
  const [action, ...flags] = argv.filter((arg) => arg !== '--json');
  if (json && action !== 'check') throw new Error('Only "design check" accepts --json.');
  const installs = ['install', 'uninstall'].includes(action);
  const dryRun = installs && flags[0] === '--dry-run';
  if (!(installs || ['build', 'check', 'mcp'].includes(action)) || flags.length !== (dryRun ? 1 : 0)) throw new Error(USAGE);
  if (action === 'mcp') {
    // Only this command needs the MCP SDK. Stdout belongs to the protocol.
    const { serveDesign } = await import('./mcp.js');
    await serveDesign({ dir });
    return 0;
  }
  if (action === 'check') {
    const result = await checkDesign({ dir, log: json ? () => {} : log, fetchLatest, pin: designPin, patches: designPatches, stripTypes });
    if (json) log(jsonResult(0, checkData(result, { pin: designPin })));
    else printCheck(result, { log, pin: designPin });
    return 0;
  }
  if (action === 'build') {
    const built = await buildDesign({ dir, log, pin: designPin, patches: designPatches, stripTypes });
    log(`Built the design engine from ${built.tag} (${built.commit.slice(0, 12)}): ${built.dir}`);
    log('Agent sessions already using the canvas keep the old engine until they restart. Run "design install" to update the skills.');
    return 0;
  }
  const rows = (action === 'install' ? installDesign : uninstallDesign)({ dir, home, env, dryRun, journal });
  report(log, rows, dryRun);
  if (rows.some((row) => row.status === 'skipped')) log('Skipped: something with the same name was not made by this CLI, so it was left as it is.');
  if (action === 'uninstall' && !rows.length) log('Nothing to remove.');
  if (action === 'install' && !dryRun) log('Restart Claude Code. Then ask for a design in plain words, or type /gentle-design.');
  return 0;
}
