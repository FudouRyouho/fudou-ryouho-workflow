import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { gitAt } from './status-common.js';

export const key = s => process.platform === 'win32' ? s.toLowerCase() : s;
export const registryFile = dir => path.join(dir, 'projects.json');
export const validName = name => typeof name === 'string' && /^[^\s./\\-][^/\\\x00-\x1f]*$/.test(name);

export function load(dir) {
  const file = registryFile(dir);
  if (!fs.existsSync(file)) return { roots: [], projects: [] };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.roots ??= [];
    const valid = data.projects.every(p => validName(p.name) && path.isAbsolute(p.path) &&
      typeof p.enabled === 'boolean') && data.roots.every(r => path.isAbsolute(r));
    if (valid && new Set(data.projects.map(p => key(p.path))).size === data.projects.length) return data;
  } catch { /* Invalid registry: never replace it with a fresh one. */ }
  throw new Error('Invalid project registry: ' + file);
}

export function save(dir, registry) {
  fs.mkdirSync(dir, { recursive: true });
  const temporary = path.join(dir, 'projects-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, JSON.stringify(registry, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, registryFile(dir));
  } finally { fs.rmSync(temporary, { force: true }); }
}

export function inspect(folder) {
  if (!fs.existsSync(folder)) return { kind: 'missing' };
  const marker = path.join(folder, '.git');
  if (!fs.existsSync(marker) && !fs.existsSync(path.join(folder, 'HEAD'))) return { kind: 'other' };
  try {
    if (gitAt(folder, 'rev-parse', '--is-bare-repository') === 'true') return { kind: 'bare' };
    if (!fs.existsSync(marker)) return { kind: 'other' };
    const [gitDir, common] = gitAt(folder, 'rev-parse', '--path-format=absolute',
      '--git-dir', '--git-common-dir').split(/\r?\n/);
    if (key(gitDir) !== key(common)) return { kind: 'worktree' };
  } catch { return { kind: 'unavailable' }; }
  let url;
  try { url = gitAt(folder, 'remote', 'get-url', 'origin'); } catch { /* No origin is valid. */ }
  return { kind: 'checkout', url, manifest: fs.existsSync(path.join(folder, '.unison-paths')) };
}

export function candidate(folder, info, name) {
  const remote = /[:/]projects\/([\w][\w.-]*)\/\1\.git$/.exec(info.url ?? '');
  return { name: name ?? remote?.[1] ?? path.basename(folder), path: folder, enabled: true };
}

// Keep origin URLs out of both persisted records and command output.
export function describe(projects) {
  const rows = projects.map(p => ({ ...p, ...inspect(p.path) }));
  return rows.map(({ url, ...row }) => {
    const matching = rows.filter(p => key(row.name) === key(p.name) || (url && p.url === url));
    if (matching.length > 1) row.ambiguous = true;
    return { ...row, origin: Boolean(url) };
  });
}

export const isPath = s => s === '.' || s === '..' || /[\\/]/.test(s);

export function select(registry, selector) {
  if (!selector) throw new Error('Specify a project name or path.');
  if (isPath(selector)) {
    const folder = path.resolve(selector);
    const target = fs.existsSync(folder) ? fs.realpathSync(folder) : folder;
    return registry.projects.find(p => key(p.path) === key(target));
  }
  const matches = describe(registry.projects).filter(p => key(p.name) === key(selector));
  if (matches.some(p => p.ambiguous)) {
    throw new Error('Ambiguous project. Use an explicit path.\n' + matches.map(p => p.path).join('\n'));
  }
  return registry.projects.find(p => key(p.name) === key(selector));
}

// Folder of a project given by name (registered and enabled) or by path (no registration needed).
export function resolveProject(dir, selector, action = 'checking status') {
  if (isPath(selector)) return path.resolve(selector);
  const entry = select(load(dir), selector);
  if (!entry) throw new Error('Project not registered.');
  if (!entry.enabled) throw new Error('Project is disabled. Enable it before ' + action + '.');
  return entry.path;
}

