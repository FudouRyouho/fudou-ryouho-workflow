import { buildDesign } from './build.js';

const USAGE = 'Usage: fudou-ryouho-workflow design build';

export async function designCommand(args, { dir, log, designPin, designPatches, stripTypes }) {
  if (args.length !== 1 || args[0] !== 'build') throw new Error(USAGE);
  const built = await buildDesign({ dir, log, pin: designPin, patches: designPatches, stripTypes });
  log(`Built the design engine from ${built.tag} (${built.commit.slice(0, 12)}): ${built.dir}`);
  return 0;
}
