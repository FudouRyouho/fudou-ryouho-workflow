import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadConfig } from './config.js';
import { runStatus } from './status.js';
import { gitAt } from './status-common.js';

const key = s => process.platform === 'win32' ? s.toLowerCase() : s;
const registryFile = dir => path.join(dir, 'projects.json');
const validName = name => typeof name === 'string' && /^[^\s./\\-][^/\\\x00-\x1f]*$/.test(name);

function load(dir) {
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

function save(dir, registry) {
  fs.mkdirSync(dir, { recursive: true });
  const temporary = path.join(dir, 'projects-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, JSON.stringify(registry, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, registryFile(dir));
  } finally { fs.rmSync(temporary, { force: true }); }
}

function inspect(folder) {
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

function candidate(folder, info, name) {
  const remote = /[:/]projects\/([\w][\w.-]*)\/\1\.git$/.exec(info.url ?? '');
  return { name: name ?? remote?.[1] ?? path.basename(folder), path: folder, enabled: true };
}

// Keep origin URLs out of both persisted records and command output.
function describe(projects) {
  const rows = projects.map(p => ({ ...p, ...inspect(p.path) }));
  return rows.map(({ url, ...row }) => {
    const matching = rows.filter(p => key(row.name) === key(p.name) || (url && p.url === url));
    if (matching.length > 1) row.ambiguous = true;
    return { ...row, origin: Boolean(url) };
  });
}

const isPath = s => s === '.' || s === '..' || /[\\/]/.test(s);

function select(registry, selector) {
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

function discover(registry, roots, apply) {
  if (!roots.length) throw new Error('Specify at least one discovery root.');
  const folders = [...new Set(roots.map(r => fs.realpathSync(r)))];
  const found = new Map(registry.projects.map(p => [key(p.path), p]));
  const selected = new Set();
  for (const root of folders) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === '.git') continue;
      const folder = path.join(root, entry.name);
      const info = inspect(folder);
      if (info.kind === 'other') continue;
      selected.add(key(folder));
      if (found.has(key(folder))) continue;
      const project = candidate(folder, info);
      found.set(key(folder), project);
      if (apply && info.kind === 'checkout' && validName(project.name)) registry.projects.push(project);
    }
  }
  if (apply) registry.roots = folders;
  return { roots: folders, projects: describe([...found.values()]).filter(p => selected.has(key(p.path))) };
}

function report(result, json, log) {
  if (json) log(JSON.stringify(result));
  else if (!result.projects.length) log('No projects found.');
  else for (const p of result.projects) {
    const flags = [p.kind, p.enabled ? 'enabled' : 'disabled'];
    if (p.ambiguous) flags.push('ambiguous');
    if (p.kind === 'checkout' && !p.origin) flags.push('no origin');
    if (p.kind === 'checkout' && !p.manifest) flags.push('no manifest');
    log(p.name + '  [' + flags.join(', ') + ']  ' + p.path);
  }
  return 0;
}

export function openCheckout(dir, folder) {
  let root;
  try { root = fs.realpathSync(gitAt(path.resolve(folder), 'rev-parse', '--show-toplevel')); }
  catch { throw new Error('Expected a Git checkout.'); }
  const info = inspect(root);
  const project = { name: candidate(root, info).name, path: root };
  let registry;
  try { registry = load(dir); }
  catch { return { ...project, unavailable: true }; }
  const entry = select(registry, root);
  if (entry) return entry;
  return { ...project, canRegister: info.kind === 'checkout' };
}

function projectStatus(args, io) {
  const channel = ['git', 'unison', 'engram'].includes(args.at(-1)) ? args.pop() : null;
  if (args.length > 1 || args[0]?.startsWith('--')) {
    throw new Error('Usage: project status [name|path] [git|unison|engram] [--json]');
  }
  const [selector] = args;
  let cwd = process.cwd();
  if (selector && isPath(selector)) cwd = path.resolve(selector);
  else if (selector) {
    const entry = select(load(io.dir), selector);
    if (!entry) throw new Error('Project not registered.');
    if (!entry.enabled) throw new Error('Project is disabled. Enable it before checking status.');
    cwd = entry.path;
  }
  const config = loadConfig(io.dir);
  return runStatus({ channel, cwd, config: config?.values ?? {}, engram: config?.engram }, io);
}

export function projectCommand(args, io) {
  const { dir, log } = io;
  const json = args.includes('--json');
  const [action, ...rest] = args.filter(a => a !== '--json');
  if (action === 'status') return projectStatus(rest, { ...io, json });
  const registry = load(dir);
  const usage = () => { throw new Error('Usage: project list | show <name|path> | add [path] [--name alias] | discover [roots...] [--apply] | enable|disable <name|path>'); };
  if (action === 'list' && !rest.length) {
    return report({ roots: registry.roots, projects: describe(registry.projects) }, json, log);
  }
  if (action === 'discover') {
    const apply = rest.includes('--apply');
    const roots = rest.filter(a => a !== '--apply');
    if (roots.some(r => r.startsWith('--'))) usage();
    const result = discover(registry, roots.length ? roots : registry.roots, apply);
    if (apply) save(dir, registry);
    return report(result, json, log);
  }
  let project;
  if (action === 'add') {
    const index = rest.indexOf('--name');
    const name = index < 0 ? undefined : rest.splice(index, 2)[1];
    if (rest.length > 1 || rest[0]?.startsWith('--') || (index >= 0 && !validName(name))) usage();
    const folder = fs.realpathSync(rest[0] ?? '.');
    const info = inspect(folder);
    if (info.kind !== 'checkout') throw new Error('Expected a Git checkout, found ' + info.kind + '.');
    project = registry.projects.find(p => key(p.path) === key(folder));
    if (!project) {
      project = candidate(folder, info, name);
      if (!validName(project.name)) throw new Error('Specify a project alias with --name.');
      registry.projects.push(project);
    } else if (name) project.name = name;
  } else if (['show', 'enable', 'disable'].includes(action) && rest.length === 1) {
    project = select(registry, rest[0]);
    if (!project) throw new Error('Project not registered.');
    if (action !== 'show') project.enabled = action === 'enable';
  } else usage();
  if (action !== 'show') save(dir, registry);
  const [row] = describe([project]);
  if (json) { log(JSON.stringify(row)); return 0; }
  return report({ projects: [row] }, false, log);
}
