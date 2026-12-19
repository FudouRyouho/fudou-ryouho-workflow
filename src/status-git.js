import { execFileSync } from 'node:child_process';

const limits = { encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024, stdio: 'pipe' };

function git(...args) {
  return execFileSync('git', args, {
    ...limits,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: 'none', GIT_NO_REPLACE_OBJECTS: '1' },
  }).trimEnd();
}

function currentProject(host, hubHome) {
  if (typeof host !== 'string' || !/^(?:[\w.][\w.-]*@)?[\w][\w.-]*$/.test(host)) {
    throw new Error('Configure a valid hub host before running status git.');
  }
  let branch;
  try {
    branch = git('symbolic-ref', '--quiet', 'HEAD');
    if (!branch.startsWith('refs/heads/')) throw new Error();
  } catch {
    throw new Error('Run status git inside a Git repository on a named branch.');
  }

  // The configured host, never a destination supplied by an arbitrary checkout.
  let origin;
  try { origin = git('remote', 'get-url', 'origin'); } catch { origin = ''; }
  const name = /[:\/]projects\/([\w][\w.-]*)\/\1\.git$/.exec(origin)?.[1];
  const repo = 'projects/' + name + '/' + name + '.git';
  const absolute = typeof hubHome === 'string' && hubHome.startsWith('/')
    ? hubHome.replace(/\/+$/, '') + '/' + repo : null;
  const relative = origin === host + ':' + repo || origin === host + ':~/' + repo;
  const exact = absolute && (origin === host + ':' + absolute || origin === 'ssh://' + host + absolute);
  if (!name || (!relative && !exact)) {
    throw new Error('Expected origin to point to the configured hub: host:projects/name/name.git.');
  }
  return { name, branch: branch.slice('refs/heads/'.length), repo: exact ? absolute : repo };
}

function ssh(host, input) {
  return execFileSync('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=8', '-o', 'ControlPath=none', '-o', 'IdentityAgent=none',
    '--', host, 'sh -s'], { ...limits, input });
}

// One observation on the hub. Resolve tips once. Only commit IDs cross SSH;
// the GitHub comparison is made where both histories are already present.
function hubScript(repo, branch) {
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const directory = repo.startsWith('/') ? quote(repo) : '"$HOME"/' + quote(repo);
  return `set -eu
export GIT_OPTIONAL_LOCKS=0 GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=none GIT_NO_REPLACE_OBJECTS=1
cd ${directory}
test "$(git rev-parse --is-bare-repository)" = true
branch=${quote(branch)}
if ! hub=$(git rev-parse --verify --quiet "refs/heads/$branch"); then
  echo missing
  exit 0
fi
if test "$(git rev-parse --is-shallow-repository)" != false; then
  echo shallow
  exit 0
fi
if published=$(git rev-parse --verify --quiet "refs/remotes/github/$branch"); then
  git rev-list --left-right --count "$hub...$published" -- || echo unknown
else
  echo missing
fi
git rev-list "$hub" --
`;
}

function format(result) {
  if (typeof result === 'string') return result;
  const { up, down } = result;
  const commits = n => n + (n === 1 ? ' commit' : ' commits');
  const state = up && down ? 'Diverged' : up ? 'Ahead' : down ? 'Behind' : 'Synchronized';
  return '↑ ' + commits(up) + '  ↓ ' + commits(down) + '  ' + state;
}

function history(lines) {
  if (!lines.length || !lines.every(id => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id))) {
    throw new Error('Invalid history');
  }
  return new Set(lines);
}

function comparePC(branch, hub) {
  try {
    if (git('rev-parse', '--is-shallow-repository') !== 'false') return 'Unknown (shallow PC history)';
    const pc = history(git('rev-list', 'refs/heads/' + branch, '--').split(/\r?\n/));
    let shared = 0;
    for (const id of pc) if (hub.has(id)) shared++;
    return { up: pc.size - shared, down: hub.size - shared };
  } catch {
    return 'Unknown (PC history unavailable)';
  }
}

function compare(host, project, transport) {
  const both = reason => [reason, reason];
  try {
    const output = transport(host, hubScript(project.repo, project.branch)).trimEnd();
    if (output === 'missing') return both('Missing hub branch');
    if (output === 'shallow') return both('Unknown (shallow hub history)');
    const [cached, ...ids] = output.split(/\r?\n/);
    const hub = history(ids);
    let published = 'Unknown (GitHub history unavailable)';
    if (cached === 'missing') published = 'Missing GitHub tracking ref';
    if (/^\d+\s+\d+$/.test(cached)) {
      const [up, down] = cached.split(/\s+/).map(Number);
      published = { up, down };
    }
    return [comparePC(project.branch, hub), published];
  } catch {
    return both('Unknown (hub unavailable or incomplete response)');
  }
}

export function statusGit({ host, hubHome }, log, transport = ssh) {
  const project = currentProject(host, hubHome);
  const [local, published] = compare(host, project, transport);
  log('Project: ' + project.name);
  log('Branch: ' + project.branch);
  log('Git');
  log('  PC ↔ Hub      ' + format(local));
  log('  Hub ↔ GitHub  ' + format(published) + ' (last known; GitHub not queried)');
  return typeof local === 'string' || typeof published === 'string' ? 2 : 0;
}
