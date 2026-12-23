import { buildDesign } from './build.js';

const USAGE = 'Usage: fudou-ryouho-workflow design build|mcp';

export async function designCommand(args, { dir, log, designPin, designPatches, stripTypes }) {
  if (args.length !== 1 || !['build', 'mcp'].includes(args[0])) throw new Error(USAGE);
  if (args[0] === 'mcp') {
    // Only this command needs the MCP SDK. Stdout belongs to the protocol.
    const { serveDesign } = await import('./mcp.js');
    await serveDesign({ dir });
    return 0;
  }
  const built = await buildDesign({ dir, log, pin: designPin, patches: designPatches, stripTypes });
  log(`Built the design engine from ${built.tag} (${built.commit.slice(0, 12)}): ${built.dir}`);
  log('Agent sessions already using the canvas keep the old engine until they restart.');
  return 0;
}
