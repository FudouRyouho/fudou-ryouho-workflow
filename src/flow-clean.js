import path from 'node:path';
import { gh, githubRepository, gitRemote, hubProject, pushEnv, reason, sshCommand } from './flow-common.js';
import { jsonResult } from './json-output.js';
import { gitAt, hubDirectory, quote, ssh } from './status-common.js';

const USAGE = 'Usage: fudou-ryouho-workflow flow clean [<branch>...] [--path <checkout>] [--dry-run] [--json]';
const HEADS = 'refs/heads/';

function parse(args) {
  const options = { names: [], dryRun: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dry-run') options.dryRun = true;
    else if (args[i] === '--path' && args[i + 1] && !args[i + 1].startsWith('--')) options.path = args[++i];
    else if (args[i].startsWith('-')) throw new Error(USAGE);
    else if (!options.names.includes(args[i])) options.names.push(args[i]);
  }
  return options;
}

// What GitHub's default branch contains, asked where both copies can be read.
const inspectScript = repo => `set -eu
cd ${hubDirectory(repo)}
test "$(git rev-parse --is-bare-repository)" = true
branch=$(git symbolic-ref --short HEAD)
git fetch --prune github >&2
echo "default $branch $(git rev-parse --verify "refs/remotes/github/$branch")"
echo "url $(git remote get-url github)"
git for-each-ref --format='any %(refname) %(objectname)' refs/heads refs/remotes/github
git for-each-ref --format='merged %(refname) %(objectname)' --merged="refs/remotes/github/$branch" refs/heads refs/remotes/github
`;

// Each deletion names the commit that was checked: a copy that moved since then
// is refused. All or nothing, so one refusal leaves every branch.
const deletion = (remote, items, copy) => ['push', '--atomic',
  ...items.map(({ branch, tips }) => `--force-with-lease=${HEADS}${branch}:${tips[copy]}`),
  remote, ...items.map(({ branch }) => ':' + HEADS + branch)];

const githubDeletion = (repo, items) => `set -eu
cd ${hubDirectory(repo)}
git ${deletion('github', items, 'GitHub').map(quote).join(' ')} >&2
`;

function readHub(answer) {
  const hub = { any: [], merged: [] };
  for (const line of answer.trim().split(/\r?\n/)) {
    const [kind, name, value] = line.split(' ');
    if (kind === 'default') Object.assign(hub, { target: name, tip: value });
    else if (kind === 'url') hub.url = name;
    else if (kind in hub) {
      const github = name.startsWith('refs/remotes/github/');
      const branch = name.slice((github ? 'refs/remotes/github/' : HEADS).length);
      if (!github || branch !== 'HEAD') hub[kind].push({ copy: github ? 'GitHub' : 'hub', branch, tip: value });
    }
  }
  if (!hub.target || !hub.tip || !hub.url) throw new Error('Unexpected answer from the hub.');
  return hub;
}

function readLocal(cwd, tip) {
  const list = (...args) => gitAt(cwd, 'for-each-ref', '--format=%(refname) %(objectname)', ...args, 'refs/heads')
    .split(/\r?\n/).filter(Boolean).map(line => line.split(' '))
    .map(([name, commit]) => ({ copy: 'PC', branch: name.slice(HEADS.length), tip: commit }));
  try { gitAt(cwd, 'cat-file', '-e', tip + '^{commit}'); } catch {
    throw new Error('The PC does not have the latest default branch of GitHub. Run "flow pull" first. Nothing was deleted.');
  }
  const trees = new Map();
  let tree;
  for (const line of gitAt(cwd, 'worktree', 'list', '--porcelain').split(/\r?\n/)) {
    if (line.startsWith('worktree ')) tree = line.slice(9);
    if (line.startsWith('branch ')) trees.set(line.slice(7 + HEADS.length), tree);
  }
  return { any: list(), merged: list('--merged=' + tip), trees };
}

export function runClean(args, io) {
  const { config, env, log, json, flowPush = gitRemote, flowSSH = ssh, flowGh = gh } = io;
  const options = parse(args);
  const cwd = options.path ? path.resolve(options.path) : io.cwd;
  const { name, repo } = hubProject(config, 'merge', 'clean', cwd);
  const result = { name };
  let code = 0;
  const finish = () => { if (json) log(jsonResult(code, result)); else print(result, options, log); return code; };

  if (options.dryRun) {
    // Which copies exist and what they hold is only known once the hub answers.
    result.commands = [sshCommand(config.host, inspectScript(repo)), 'gh pr list --repo <owner/name> --state open'];
    for (const branch of options.names) {
      result.commands.push(`on the hub: git push --force-with-lease=<checked commit> github ${quote(':' + HEADS + branch)}`,
        `git push --force-with-lease=<checked commit> origin ${quote(':' + HEADS + branch)}`, 'git branch -D -- ' + quote(branch));
    }
    return finish();
  }

  const hub = readHub(flowSSH(config.host, inspectScript(repo)));
  const local = readLocal(cwd, hub.tip);
  const repository = githubRepository(hub.url);
  const pulls = JSON.parse(flowGh(['pr', 'list', '--repo', repository, '--state', 'open', '--limit', '1000', '--json', 'number,baseRefName']));
  const any = [...hub.any, ...local.any];
  const merged = new Set([...hub.merged, ...local.merged].map(ref => ref.copy + ' ' + ref.branch));
  const order = ['GitHub', 'hub', 'PC'];

  const look = branch => {
    const refs = any.filter(ref => ref.branch === branch).sort((a, b) => order.indexOf(a.copy) - order.indexOf(b.copy));
    const own = refs.filter(ref => !merged.has(ref.copy + ' ' + branch)).map(ref => ref.copy);
    const based = pulls.filter(pr => pr.baseRefName === branch).map(pr => '#' + pr.number);
    const kept = branch === hub.target ? 'the default branch'
      : own.length ? `not in ${hub.target}: ${own.join(', ')}`
        : based.length ? 'base of open ' + based.join(', ')
          : local.trees.has(branch) ? 'checked out in ' + local.trees.get(branch) : null;
    return { branch, state: kept ? 'kept' : 'merged', copies: refs.map(ref => ref.copy), ...(kept && { reason: kept }),
      tips: Object.fromEntries(refs.map(ref => [ref.copy, ref.tip])) };
  };

  const names = options.names.length ? options.names
    : [...new Set(any.map(ref => ref.branch))].filter(branch => branch !== hub.target).sort();
  const unknown = names.filter(branch => !any.some(ref => ref.branch === branch));
  if (unknown.length) throw new Error('No branch named ' + unknown.join(', ') + '. Nothing was deleted.');
  const found = names.map(look);
  result.default = hub.target;
  result.branches = found;

  if (options.names.length) {
    const chosen = found.filter(item => item.state === 'merged');
    const deleted = new Map(chosen.map(item => [item, []]));
    const steps = {
      GitHub: items => flowSSH(config.host, githubDeletion(repo, items)),
      hub: items => flowPush(deletion('origin', items, 'hub'), { cwd, env: pushEnv(env) }),
      PC: items => {
        for (const { branch, tips } of items) {
          if (gitAt(cwd, 'rev-parse', HEADS + branch) !== tips.PC) throw new Error(branch + ' moved meanwhile.');
          // Checked above against GitHub's default branch; -d would compare with the current one.
          gitAt(cwd, 'branch', '-D', '--', branch);
          deleted.get(items.find(item => item.branch === branch)).push('PC');
        }
      },
    };
    // The PC goes last, so what is left after a failure is the copy at hand.
    for (const copy of order) {
      const items = chosen.filter(item => item.tips[copy]);
      if (!items.length) continue;
      try {
        steps[copy](items);
        if (copy !== 'PC') for (const item of items) deleted.get(item).push(copy);
      } catch (error) {
        result.error = `Deleting on ${copy === 'hub' ? 'the hub' : copy === 'PC' ? 'the PC' : copy} failed: ${reason(error)}`;
        break;
      }
    }
    for (const [item, done] of deleted) {
      item.deleted = done;
      item.copies = item.copies.filter(copy => !done.includes(copy));
      item.state = !item.copies.length ? 'deleted' : done.length ? 'partial' : 'merged';
    }
    if (found.some(item => item.state !== 'deleted')) code = 2;
  }
  for (const item of found) delete item.tips;
  return finish();
}

function print(result, options, log) {
  log('Project: ' + result.name);
  if (result.commands) {
    for (const command of result.commands) log('would run: ' + command);
    return;
  }
  for (const { branch, state, copies, deleted = [], reason: why } of result.branches) {
    if (state === 'kept') log(`kept: ${branch} — ${why}`);
    else if (state === 'partial') log(`partly deleted: ${branch} (${deleted.join(', ')}); left: ${copies.join(', ')}`);
    else log(`${state}: ${branch} (${(state === 'deleted' ? deleted : copies).join(', ')})`);
  }
  if (result.error) log('Error: ' + result.error);
  if (options.names.length) return;
  const merged = result.branches.filter(item => item.state === 'merged').map(item => item.branch);
  log(merged.length ? 'Nothing was deleted. To delete the merged ones: flow clean ' + merged.map(name => /^[\w./-]+$/.test(name) ? name : quote(name)).join(' ')
    : 'No merged branches to delete.');
}
