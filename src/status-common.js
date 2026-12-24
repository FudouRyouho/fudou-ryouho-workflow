import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { SSH_ISOLATED } from './ssh-options.js';

const limits = { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: 'pipe' };

export function gitAt(cwd, ...args) {
  const env = { ...process.env };
  if (cwd) {
    // A caller selecting another checkout must not inherit a different repository.
    for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  }
  try {
    return execFileSync('git', args, {
      ...limits, cwd,
      env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1',
        GIT_ALLOW_PROTOCOL: 'none', GIT_NO_REPLACE_OBJECTS: '1' },
    }).trimEnd();
  } catch (error) {
    // ENOENT is also what a missing working directory gives.
    if (error.code !== 'ENOENT' || (cwd && !fs.existsSync(cwd))) throw error;
    throw Object.assign(new Error('git is not in the PATH.'), { code: NO_GIT });
  }
}

const NO_GIT = 'NO_GIT';

/** For callers that read a git failure as an answer: a missing git is not one. */
export function rethrowNoGit(error) {
  if (error.code === NO_GIT) throw error;
}

export const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

// A hub repository as a shell word: absolute, or under the remote home.
export const hubDirectory = repo => repo.startsWith('/') ? quote(repo) : '"$HOME"/' + quote(repo);

export function currentProject(host, hubHome, channel, cwd, command = 'status ' + channel) {
  if (typeof host !== 'string' || !/^(?:[\w.][\w.-]*@)?[\w][\w.-]*$/.test(host)) {
    throw new Error('Configure a valid hub host before running ' + command + '.');
  }
  let branch;
  if (channel === 'git') {
    try {
      branch = gitAt(cwd, 'symbolic-ref', '--quiet', 'HEAD');
      if (!branch.startsWith('refs/heads/')) throw new Error();
    } catch (error) {
      rethrowNoGit(error);
      throw new Error('Run ' + command + ' inside a Git repository on a named branch.');
    }
  }

  // The configured host, never a destination supplied by an arbitrary checkout.
  let origin;
  try { origin = gitAt(cwd, 'remote', 'get-url', 'origin'); } catch (error) { rethrowNoGit(error); origin = ''; }
  const name = /[:\/]projects\/([\w][\w.-]*)\/\1\.git$/.exec(origin)?.[1];
  const repo = 'projects/' + name + '/' + name + '.git';
  const absolute = typeof hubHome === 'string' && hubHome.startsWith('/')
    ? hubHome.replace(/\/+$/, '') + '/' + repo : null;
  const relative = origin === host + ':' + repo || origin === host + ':~/' + repo;
  const exact = absolute && (origin === host + ':' + absolute || origin === 'ssh://' + host + absolute);
  if (!name || (!relative && !exact)) {
    throw new Error('Expected origin to point to the configured hub: host:projects/name/name.git.');
  }
  return { name, branch: branch?.slice('refs/heads/'.length), repo: exact ? absolute : repo };
}

export const sshOptions = SSH_ISOLATED;

export function ssh(host, input) {
  return execFileSync('ssh', [...sshOptions, '--', host, 'sh -s'], { ...limits, input });
}
