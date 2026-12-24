import fs from 'node:fs';
import path from 'node:path';

export const BUILT_IN = ['claude'];

/** Where Claude Code reads its rules and skills. It follows the same variable. */
export const claudeDir = ({ home, env }) => env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');

export function resolveTarget(target, { home, env }) {
  if (target.file) return path.resolve(target.file);
  if (target.name === 'claude') return path.join(claudeDir({ home, env }), 'CLAUDE.md');
  throw new Error(`Unknown target "${target.name}". Built-in: ${BUILT_IN.join(', ')}. Use --file for others.`);
}

/** What makes two paths the same file: links resolved and, on Windows, any capitalisation. */
export function fileKey(file) {
  let real = path.resolve(file);
  try { real = fs.realpathSync.native(real); } catch { /* not there yet */ }
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

/** One entry per file. A built-in name wins over a path to the same file. */
export function uniqueTargets(targets, where) {
  const found = new Map();
  for (const target of targets) {
    const key = fileKey(resolveTarget(target, where));
    if (!found.has(key) || target.name) found.set(key, target);
  }
  return [...found.values()];
}

export function refuseDirectory(file) {
  if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${file} is a directory, not a rules file.`);
}
