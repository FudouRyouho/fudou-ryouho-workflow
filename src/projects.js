import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { runStatus } from './status.js';
import { runFlow } from './flow.js';
import { projectSetup } from './project-setup.js';
import { jsonResult } from './json-output.js';
import { gitAt, rethrowNoGit } from './status-common.js';
import { key, validName, load, save, inspect, candidate, describe, select, resolveProject } from './registry.js';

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
  if (json) log(jsonResult(0, result));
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
  catch (error) { rethrowNoGit(error); throw new Error('Expected a Git checkout.'); }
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
  const channel = ['git', 'unison'].includes(args.at(-1)) ? args.pop() : null;
  if (args.length > 1 || args[0]?.startsWith('--')) {
    throw new Error('Usage: project status [name|path] [git|unison] [--json]');
  }
  const [selector] = args;
  const cwd = selector ? resolveProject(io.dir, selector) : process.cwd();
  const config = loadConfig(io.dir);
  return runStatus({ channel, cwd, config: config?.values ?? {} }, io);
}

// `flow` for a registered name or a path, from any directory.
function projectFlow(args, io) {
  const rest = [...args];
  const valued = ['--expect', '--head'].flatMap(flag => {
    const at = rest.indexOf(flag);
    return at < 0 ? [] : rest.splice(at, 2);
  });
  const flags = rest.filter(a => a.startsWith('--'));
  const [step, ...positional] = rest.filter(a => !a.startsWith('--'));
  const pr = step === 'merge' ? positional.splice(0, 1) : [];
  const [selector, ...extra] = positional;
  if (!['push', 'publish', 'pull', 'merge'].includes(step) || extra.length
    || flags.some(f => f !== '--dry-run' && f !== '--no-checks')) {
    throw new Error('Usage: project flow push|publish|pull [name|path] | merge <pr> [name|path] --head <commit> [--dry-run] [--json]');
  }
  const cwd = selector ? resolveProject(io.dir, selector, 'publishing') : process.cwd();
  const config = loadConfig(io.dir);
  return runFlow([step, ...pr, '--path', cwd, ...flags, ...valued], { ...io, config: config?.values ?? {} });
}

export function projectCommand(args, io) {
  const { dir, log } = io;
  const json = args.includes('--json');
  const [action, ...rest] = args.filter(a => a !== '--json');
  if (action === 'status') return projectStatus(rest, { ...io, json });
  if (action === 'flow') return projectFlow(rest, { ...io, json });
  if (action === 'setup') {
    if (json) throw new Error('project setup has no --json output.');
    const config = loadConfig(dir);
    return projectSetup(rest, { ...io, config: { ...config?.values, engramMode: config?.engram?.mode } });
  }
  const registry = load(dir);
  const usage = () => { throw new Error('Usage: project list | show <name|path> | add [path] [--name alias] | discover [roots...] [--apply] | enable|disable <name|path> | setup [path] [--dry-run] | flow push|publish|pull|merge'); };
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
  if (json) { log(jsonResult(0, row)); return 0; }
  return report({ projects: [row] }, false, log);
}
