import { execFileSync } from 'node:child_process';
import { currentProject, gitAt, hubDirectory, sshOptions } from './status-common.js';

// Unlike the read-only helpers in status-common, this one has to reach the hub.
export function gitRemote(args, { cwd, env }) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe', timeout: 120000 });
}

export function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: 'pipe', timeout: 120000 });
}

export function pushEnv(env) {
  const result = { ...env, GIT_SSH_COMMAND: ['ssh', ...sshOptions].join(' ') };
  // A selected checkout must not inherit another repository's location.
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']) delete result[key];
  return result;
}

export const reason = error => String(error.stderr ?? '').trim().split(/\r?\n/).slice(-3).join(' ') || error.message;

export const sshCommand = (host, script) => `ssh ${sshOptions.join(' ')} -- ${host} 'sh -s' <<'EOF'\n${script}EOF`;

/** The project of a checkout whose origin is the configured hub, for fetch and for push. */
export function hubProject({ host, hubHome }, channel, step, cwd) {
  const project = currentProject(host, hubHome, channel, cwd, 'flow ' + step);
  const fetchUrl = gitAt(cwd, 'remote', 'get-url', 'origin');
  if (gitAt(cwd, 'remote', 'get-url', '--push', '--all', 'origin') !== fetchUrl) {
    throw new Error('The push URL of origin differs from the configured hub.');
  }
  return project;
}

// The hub's `github` remote names the repository; the PC has no such remote.
export const githubScript = repo => `set -eu
cd ${hubDirectory(repo)}
git remote get-url github
`;

export function githubRepository(url) {
  const repository = /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1];
  if (!repository) throw new Error('The github remote on the hub is not a GitHub repository.');
  return repository;
}

// Names of the checks that are not green, split by why.
function checks(rollup) {
  const failing = [];
  const pending = [];
  for (const check of rollup) {
    const name = check.name ?? check.context;
    const state = check.status ? (check.status === 'COMPLETED' ? check.conclusion : 'PENDING') : check.state;
    if (['PENDING', 'EXPECTED'].includes(state)) pending.push(name);
    else if (!['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(state)) failing.push(name);
  }
  return { failing, pending };
}

/** Why these checks do not allow going on, or null. */
export function checksRefusal(rollup, noChecks, subject) {
  const { failing, pending } = checks(rollup);
  if (failing.length) return 'Checks failing: ' + failing.join(', ');
  if (pending.length) return 'Checks pending: ' + pending.join(', ');
  if (!rollup.length && !noChecks) return subject + ' has no checks yet. Use --no-checks if it has none.';
  return null;
}
