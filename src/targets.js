import path from 'node:path';

export const BUILT_IN = ['claude'];

/** Where Claude Code reads its rules and skills. It follows the same variable. */
export const claudeDir = ({ home, env }) => env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');

export function resolveTarget(target, { home, env }) {
  if (target.file) return path.resolve(target.file);
  if (target.name === 'claude') return path.join(claudeDir({ home, env }), 'CLAUDE.md');
  throw new Error(`Unknown target "${target.name}". Built-in: ${BUILT_IN.join(', ')}. Use --file for others.`);
}
