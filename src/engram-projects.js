import fs from 'node:fs';
import { load, isPath, resolveProject } from './registry.js';
import { resolveIdentity } from './engram-launcher.js';

function check({ name, path: folder }, env, identity) {
  if (!fs.existsSync(folder)) return { name, status: 'issue', detail: 'Path missing' };
  try {
    return { name, status: 'ok', detail: 'Engram project ' + identity(folder, env) };
  } catch (error) {
    return { name, status: 'issue', detail: 'Not verified — Engram would refuse a remote connection. ' + error.message };
  }
}

// Local only: never opens SSH or HTTP and never writes. Connectivity belongs to
// "doctor engram --remote". One row per project; disabled ones are skipped.
export function checkProjects(dir, { selector, env, identity = resolveIdentity }) {
  if (selector) {
    const folder = resolveProject(dir, selector, 'checking Engram');
    return [check({ name: isPath(selector) ? folder : selector, path: folder }, env, identity)];
  }
  return load(dir).projects.map(p => p.enabled
    ? check(p, env, identity)
    : { name: p.name, status: 'skipped', detail: 'Disabled' });
}
