import { execFileSync } from 'node:child_process';

const limits = { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: 'pipe' };

export function gitAt(cwd, ...args) {
  const env = { ...process.env };
  if (cwd) {
    // A caller selecting another checkout must not inherit a different repository.
    for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  }
  return execFileSync('git', args, {
    ...limits, cwd,
    env: { ...env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: 'none', GIT_NO_REPLACE_OBJECTS: '1' },
  }).trimEnd();
}

export function currentProject(host, hubHome, channel, cwd) {
  if (typeof host !== 'string' || !/^(?:[\w.][\w.-]*@)?[\w][\w.-]*$/.test(host)) {
    throw new Error('Configure a valid hub host before running status ' + channel + '.');
  }
  let branch;
  if (channel === 'git') {
    try {
      branch = gitAt(cwd, 'symbolic-ref', '--quiet', 'HEAD');
      if (!branch.startsWith('refs/heads/')) throw new Error();
    } catch {
      throw new Error('Run status git inside a Git repository on a named branch.');
    }
  }

  // The configured host, never a destination supplied by an arbitrary checkout.
  let origin;
  try { origin = gitAt(cwd, 'remote', 'get-url', 'origin'); } catch { origin = ''; }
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

export const sshOptions = ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
  '-o', 'ConnectTimeout=8', '-o', 'ControlPath=none', '-o', 'IdentityAgent=none'];

export function ssh(host, input) {
  return execFileSync('ssh', [...sshOptions, '--', host, 'sh -s'], { ...limits, input });
}
