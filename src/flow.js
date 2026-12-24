import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { currentProject, gitAt, hubDirectory, quote, ssh, sshOptions } from './status-common.js';
import { jsonResult } from './json-output.js';
import { optionValue } from './option-value.js';

const USAGE = 'Usage: fudou-ryouho-workflow flow push|publish|pull [--path <checkout>] [--dry-run] [--expect <preview>] [--json]\n       fudou-ryouho-workflow flow merge <pr> --head <commit> [--no-checks] [--path <checkout>] [--dry-run] [--json]';

function parse(args) {
  const [step, ...rest] = args;
  if (!['push', 'publish', 'pull', 'merge'].includes(step)) throw new Error(USAGE);
  const options = { step, dryRun: false };
  const merge = step === 'merge';
  if (merge) {
    options.pr = rest.shift();
    if (!/^[1-9]\d*$/.test(options.pr ?? '')) throw new Error(USAGE);
  }
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--dry-run') options.dryRun = true;
    else if (!merge && rest[i] === '--expect') options.expect = optionValue(rest, i++);
    else if (merge && rest[i] === '--head') options.head = optionValue(rest, i++);
    else if (merge && rest[i] === '--no-checks') options.noChecks = true;
    else if (rest[i] === '--path' && rest[i + 1] && !rest[i + 1].startsWith('--')) options.path = rest[++i];
    else throw new Error(USAGE);
  }
  // The commit that was audited: merging anything newer would skip the audit.
  if (merge && !options.head) throw new Error('flow merge needs --head with the audited commit.');
  if (merge && !/^[0-9a-f]{40}$/.test(options.head)) throw new Error('--head needs the full commit id (40 hex characters).');
  return options;
}

// Unlike the read-only helpers in status-common, this one has to reach the hub.
function gitRemote(args, { cwd, env }) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe', timeout: 120000 });
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: 'pipe', timeout: 120000 });
}

function pushEnv(env) {
  const result = { ...env, GIT_SSH_COMMAND: ['ssh', ...sshOptions].join(' ') };
  // A selected checkout must not inherit another repository's location.
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']) delete result[key];
  return result;
}

const reason = error => String(error.stderr ?? '').trim().split(/\r?\n/).slice(-3).join(' ') || error.message;

// The hub's `github` remote names the repository; the PC has no such remote.
const githubScript = repo => `set -eu
cd ${hubDirectory(repo)}
git remote get-url github
`;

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

// Why this pull request must not be merged, or nothing.
function refusal(pr, { head, noChecks }) {
  if (pr.state !== 'OPEN') return 'The pull request is ' + pr.state.toLowerCase() + '.';
  if (pr.isDraft) return 'The pull request is a draft.';
  if (pr.headRefOid !== head) {
    return 'Its head is ' + pr.headRefOid.slice(0, 7) + ', not the audited ' + head.slice(0, 7) + '.';
  }
  if (pr.mergeable !== 'MERGEABLE') return 'The pull request is not mergeable (' + pr.mergeable + ').';
  const rollup = pr.statusCheckRollup ?? [];
  const { failing, pending } = checks(rollup);
  if (failing.length) return 'Checks failing: ' + failing.join(', ');
  if (pending.length) return 'Checks pending: ' + pending.join(', ');
  if (!rollup.length && !noChecks) return 'The pull request has no checks yet. Use --no-checks if it has none.';
  return null;
}

function runMerge(options, io) {
  const { config, log, json, flowSSH = ssh, flowGh = gh } = io;
  const cwd = options.path ? path.resolve(options.path) : io.cwd;
  const { name, repo } = currentProject(config.host, config.hubHome, 'merge', cwd, 'flow merge');
  const { pr, head } = options;
  const mergeArgs = repository => ['pr', 'merge', pr, '--repo', repository, '--merge', '--match-head-commit', head];
  const result = { name, pr: Number(pr), head };
  let code = 0;

  if (options.dryRun) {
    // The repository is only known once the hub answers.
    result.commands = [
      `ssh ${sshOptions.join(' ')} -- ${config.host} 'sh -s' <<'EOF'\n${githubScript(repo)}EOF`,
      `gh pr view ${pr} --repo <owner/name>`,
      'gh ' + mergeArgs('<owner/name>').join(' '),
    ];
  } else {
    const url = flowSSH(config.host, githubScript(repo)).trim();
    const repository = /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)?.[1];
    if (!repository) throw new Error('The github remote on the hub is not a GitHub repository.');
    const view = () => JSON.parse(flowGh(['pr', 'view', pr, '--repo', repository, '--json',
      'state,isDraft,mergeable,headRefOid,headRefName,baseRefName,statusCheckRollup']));
    const found = view();
    const refused = refusal(found, options);
    if (refused) throw new Error(refused + ' Nothing was merged.');
    Object.assign(result, { repository, branch: found.headRefName, base: found.baseRefName, merged: false, stacked: [] });
    let accepted = false;
    try {
      flowGh(mergeArgs(repository));
      accepted = true;
      result.merged = view().state === 'MERGED';
      if (!result.merged) throw new Error('GitHub does not show it as merged yet.');
    } catch (error) {
      // Once gh accepted, calling it a failure could hide a merge that happened.
      if (accepted) result.merged = null;
      result.error = (accepted ? 'gh accepted the merge, but it could not be confirmed; check the pull request: '
        : 'Merge failed: ') + reason(error);
      code = 2;
    }
    if (result.merged) {
      // Reported only: retargeting and deleting branches stay with the owner.
      try {
        result.stacked = JSON.parse(flowGh(['pr', 'list', '--repo', repository, '--base', found.headRefName,
          '--limit', '100', '--json', 'number'])).map(other => other.number);
      } catch (error) {
        result.warning = 'Could not list pull requests stacked on it: ' + reason(error);
      }
    }
  }

  if (json) log(jsonResult(code, result));
  else printMerge(result, log);
  return code;
}

function printMerge(result, log) {
  log('Project: ' + result.name);
  if (result.commands) {
    for (const command of result.commands) log('would run: ' + command);
    return;
  }
  if (!result.merged) return log('Error: ' + result.error);
  log('Merged: #' + result.pr + ' into ' + result.base + ' at ' + result.head.slice(0, 7));
  if (result.stacked.length) {
    log('Stacked on ' + result.branch + ', retarget by hand: ' + result.stacked.map(n => '#' + n).join(', '));
  }
  if (result.warning) log('Warning: ' + result.warning);
  log('Next: flow pull');
}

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
  // Files this update takes off the disk: tracked in a commit it leaves, deleted in the tip.
  const top = git('rev-parse', '--show-toplevel');
  const onDisk = file => fs.existsSync(path.join(top, file));
  const leaving = new Map();
  for (const source of [git('rev-parse', 'HEAD'), ...(has() ? [git('rev-parse', 'refs/heads/' + branch)] : [])]) {
    const gone = git('diff', '--no-renames', '--diff-filter=D', '--name-only', '-z', source, tip, '--');
    for (const file of gone.split('\0').filter(Boolean)) if (onDisk(file)) leaving.set(file, source);
  }
  let state = 'updated';
  if (!has()) {
    git('switch', '--no-overwrite-ignore', '-c', branch, tip);
    try { git('branch', '--set-upstream-to=origin/' + branch); } catch { /* no tracking ref yet */ }
  } else {
    const ref = 'refs/heads/' + branch;
    if (!contains(tip, ref) && !contains(ref, tip)) {
      throw new Error('Local ' + branch + ' and the hub have diverged.');
    }
    if (contains(ref, tip)) state = git('rev-parse', ref) === tip ? 'already up to date' : 'ahead of the hub';
    git('switch', '--no-overwrite-ignore', branch);
    try { git('merge', '--ff-only', '--no-overwrite-ignore', tip); }
    catch (error) {
      // The merge failure is the one worth reporting, even if going back fails too.
      try { git('switch', from); } catch { /* the checkout stays on the default branch */ }
      throw error;
    }
  }
  const removed = [...leaving].filter(([file]) => !onDisk(file)).map(([file, source]) => ({ file, source }));
  return { commit: git('rev-parse', 'HEAD'), state, ...(removed.length && { removed }) };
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
  for (const { file, source } of result.removed ?? []) {
    log('Removed from disk: ' + file);
    log(`  recover it, untracked, with: git restore --source=${source.slice(0, 7)} --worktree -- ${/[$`"]/.test(file) ? quote(file) : `"${file}"`}`);
  }
  if (result.error) log('Error: ' + result.error);
}

export function runFlow(args, io) {
  const { config, env, log, json, flowPush = gitRemote, flowSSH = ssh } = io;
  const options = parse(args);
  if (options.step === 'merge') return runMerge(options, io);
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
      'git switch --no-overwrite-ignore <default branch>', 'git merge --ff-only --no-overwrite-ignore <hub tip>'];
  } else if (options.dryRun) {
    // POSIX shell form of exactly what would run.
    result.commands = [`${gitSsh}git push origin ${quote(refspec)}`];
    if (publish) {
      result.commands.push(sshCommand(publishScript({ repo, ref, refspec })));
    }
  } else if (pull) {
    result.previous = branch;
    Object.assign(result, { hub: 'synced', pc: 'updated' });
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
        Object.assign(result, { commit: done.commit, pc: done.state, ...(done.removed && { removed: done.removed }) });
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
