import path from 'node:path';

export const BUILT_IN = ['claude'];

export function resolveTarget(target, { home }) {
  if (target.file) return path.resolve(target.file);
  if (target.name === 'claude') return path.join(home, '.claude', 'CLAUDE.md');
  throw new Error(`Unknown target "${target.name}". Built-in: ${BUILT_IN.join(', ')}. Use --file for others.`);
}
