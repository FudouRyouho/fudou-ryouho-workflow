import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { currentProject, gitAt, hubDirectory, quote, ssh, sshOptions } from './status-common.js';
import { jsonResult } from './json-output.js';

const USAGE = 'Usage: fudou-ryouho-workflow flow push|publish|pull [--path <checkout>] [--dry-run] [--expect <preview>] [--json]';

function parse(args) {
  const [step, ...rest] = args;
  if (!['push', 'publish', 'pull'].includes(step)) throw new Error(USAGE);
  const options = { step, dryRun: false };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--dry-run') options.dryRun = true;
    else if (rest[i] === '--expect' && rest[i + 1]) options.expect = rest[++i];
    else if (rest[i] === '--path' && rest[i + 1] && !rest[i + 1].startsWith('--')) options.path = rest[++i];
    else throw new Error(USAGE);
  }
  return options;
}

// Unlike the read-only helpers in status-common, this one has to reach the hub.
function gitRemote(args, { cwd, env }) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe', timeout: 120000 });
}

function pushEnv(env) {
  const result = { ...env, GIT_SSH_COMMAND: ['ssh', ...sshOptions].join(' ') };
  // A selected checkout must not inherit another repository's location.
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']) delete result[key];
  return result;
}

const reason = error => String(error.stderr ?? '').trim().split(/\r?\n/).slice(-3).join(' ') || error.message;

// Everything that can be refused is refused here, before the first write.
function preflight(host, hubHome, step, cwd) {
  const project = currentProject(host, hubHome, 'git', cwd, 'flow ' + step);
  const fetchUrl = gitAt(cwd, 'remote', 'get-url', 'origin');
  if (gitAt(cwd, 'remote', 'get-url', '--push', '--all', 'origin') !== fetchUrl) {
    throw new Error('The push URL of origin differs from the configured hub.');
  }
  const ref = 'refs/heads/' + project.branch;
  const commit = gitAt(cwd, 'rev-parse', '--verify', ref);
  const uncommitted = gitAt(cwd, 'status', '--porcelain').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return { ...project, ref, commit, uncommitted };
}

// The hub takes the default branch and tags from GitHub. A hub that is only
// ahead keeps its commits; a divergence makes the fetch, and the script, fail.
function pullScript(repo) {
  return `set -eu
cd ${hubDirectory(repo)}
test "$(git rev-parse --is-bare-repository)" = true
branch=$(git symbolic-ref --short HEAD)
git fetch github --tags >&2
if ! git merge-base --is-ancestor "refs/remotes/github/$branch" "refs/heads/$branch"; then
  git fetch github "$branch:$branch" >&2
fi
echo "$branch"
git rev-parse --verify "refs/heads/$branch"
`;
}

// Fast-forward only; anything that fails leaves the checkout on its branch.
function updateCheckout({ branch, tip, from, cwd, env, remote }) {
  remote(['fetch', 'origin'], { cwd, env });
  const git = (...args) => gitAt(cwd, ...args);
  const has = () => { try { git('rev-parse', '--verify', '--quiet', 'refs/heads/' + branch); return true; } catch { return false; } };
  const contains = (commit, ancestor) => {
    try { git('merge-base', '--is-ancestor', ancestor, commit); return true; } catch { return false; }
  };
  let state = 'updated';
  if (!has()) {
    git('switch', '-c', branch, tip);
    try { git('branch', '--set-upstream-to=origin/' + branch); } catch { /* no tracking ref yet */ }
  } else {
    const ref = 'refs/heads/' + branch;
    if (!contains(tip, ref) && !contains(ref, tip)) {
      throw new Error('Local ' + branch + ' and the hub have diverged.');
    }
    if (contains(ref, tip)) state = git('rev-parse', ref) === tip ? 'already up to date' : 'ahead of the hub';
    git('switch', branch);
    try { git('merge', '--ff-only', tip); }
    catch (error) {
      // The merge failure is the one worth reporting, even if going back fails too.
      try { git('switch', from); } catch { /* the checkout stays on the default branch */ }
      throw error;
    }
  }
  return { commit: git('rev-parse', 'HEAD'), state };
}

// The hub publishes and then answers where both sides ended up.
function publishScript({ repo, ref, refspec }) {
  return `set -eu
cd ${hubDirectory(repo)}
test "$(git rev-parse --is-bare-repository)" = true
git push github ${quote(refspec)} >&2
git rev-parse --verify ${quote(ref)}
git ls-remote github ${quote(ref)} | cut -f1
`;
}

function print(result, log) {
  log('Project: ' + result.name);
  log('Branch: ' + result.branch + ' @ ' + result.commit.slice(0, 7));
  if (result.previous && result.previous !== result.branch) log('Was on ' + result.previous);
  if (!result.previous && result.uncommitted.length) log('Warning: not committed, so not sent: ' + result.uncommitted.join(', '));
  if (result.commands) {
    for (const command of result.commands) log('would run: ' + command);
    return;
  }
  log('Hub: ' + result.hub);
  log(result.pc ? 'PC: ' + result.pc : 'GitHub: ' + result.github);
  if (result.error) log('Error: ' + result.error);
}

export function runFlow(args, io) {
  const { config, env, log, json, flowPush = gitRemote, flowSSH = ssh } = io;
  const options = parse(args);
  const cwd = options.path ? path.resolve(options.path) : io.cwd;
  const { name, branch, repo, ref, commit, uncommitted } =
    preflight(config.host, config.hubHome, options.step, cwd);
  const publish = options.step === 'publish';
  const pull = options.step === 'pull';
  const dirty = uncommitted.filter(line => !line.startsWith('??'));
  if (pull && dirty.length) throw new Error('Commit or stash before pulling: ' + dirty.join(', '));
  // The commit, not the branch, is what gets sent: later commits stay behind.
  const refspec = commit + ':' + ref;
  const destination = config.host + ':' + repo;
  // Spaces cannot appear in a host, a hub path or a branch name.
  if (options.expect && options.expect !== [destination, branch, commit].join(' ')) {
    throw new Error('The checkout changed since the preview. Nothing was sent.');
  }
  const push = ['push', 'origin', refspec];
  const result = { name, branch, commit, destination, uncommitted };
  let code = 0;

  const gitSsh = `GIT_SSH_COMMAND=${quote(pushEnv(env).GIT_SSH_COMMAND)} `;
  const sshCommand = script => `ssh ${sshOptions.join(' ')} -- ${config.host} 'sh -s' <<'EOF'\n${script}EOF`;

  if (options.dryRun && pull) {
    // The default branch and its tip are only known once the hub answers.
    result.commands = [sshCommand(pullScript(repo)), gitSsh + 'git fetch origin',
      'git switch <default branch>', 'git merge --ff-only <hub tip>'];
  } else if (options.dryRun) {
    // POSIX shell form of exactly what would run.
    result.commands = [`${gitSsh}git push origin ${quote(refspec)}`];
    if (publish) {
      result.commands.push(sshCommand(publishScript({ repo, ref, refspec })));
    }
  } else if (pull) {
    result.previous = branch;
    Object.assign(result, { hub: 'updated', pc: 'updated' });
    let answer;
    try {
      answer = flowSSH(config.host, pullScript(repo)).trim().split(/\r?\n/);
      if (answer.length !== 2) throw new Error('Unexpected answer from the hub.');
    } catch (error) {
      Object.assign(result, { hub: 'failed', pc: 'not touched', error: 'Hub update failed: ' + reason(error) });
      code = 1;
    }
    if (!code) {
      const [target, tip] = answer;
      try {
        const done = updateCheckout({ branch: target, tip, from: branch, cwd: cwd ?? process.cwd(), env: pushEnv(env), remote: flowPush });
        Object.assign(result, { commit: done.commit, pc: done.state });
        result.branch = target;
      } catch (error) {
        Object.assign(result, { pc: 'failed', error: 'PC update failed: ' + reason(error) });
        code = 2;
      }
    }
  } else {
    result.hub = 'pushed';
    result.github = 'not requested';
    try {
      flowPush(push, { cwd, env: pushEnv(env) });
    } catch (error) {
      Object.assign(result, { hub: 'failed', error: 'Hub push failed: ' + reason(error) });
      code = 1;
    }
    if (publish && !code) {
      try {
        const tips = flowSSH(config.host, publishScript({ repo, ref, refspec })).trim().split(/\r?\n/);
        if (tips.length !== 2 || tips.some(tip => tip !== commit)) {
          throw new Error('The hub and GitHub did not end on ' + commit.slice(0, 7) + '.');
        }
        result.github = 'published';
      } catch (error) {
        Object.assign(result, { github: 'failed', error: 'GitHub publish failed: ' + reason(error) });
        code = 2;
      }
    }
  }

  if (json) log(jsonResult(code, result));
  else print(result, log);
  return code;
}
