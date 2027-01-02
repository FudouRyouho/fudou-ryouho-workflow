import fs from 'node:fs';
import path from 'node:path';
import { checksRefusal, gh, githubRepository, gitRemote, hubProject, pushEnv, reason, sshCommand } from './flow-common.js';
import { jsonResult } from './json-output.js';
import { optionValue } from './option-value.js';
import { hubDirectory, quote, ssh } from './status-common.js';

const USAGE = 'Usage: fudou-ryouho-workflow flow release <tag> --commit <commit> --notes-file <file>|--generate-notes [--no-checks] [--path <checkout>] [--dry-run] [--json]';

function parse([tag, ...rest]) {
  if (!/^v?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag ?? '')) throw new Error(USAGE);
  const options = { tag, dryRun: false };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--dry-run') options.dryRun = true;
    else if (rest[i] === '--no-checks') options.noChecks = true;
    else if (rest[i] === '--generate-notes') options.generate = true;
    else if (rest[i] === '--notes-file') options.notes = path.resolve(optionValue(rest, i++));
    else if (rest[i] === '--commit') options.commit = optionValue(rest, i++);
    else if (rest[i] === '--path' && rest[i + 1] && !rest[i + 1].startsWith('--')) options.path = rest[++i];
    else throw new Error(USAGE);
  }
  if (!options.commit) throw new Error('flow release needs --commit with the merged commit.');
  if (!/^[0-9a-f]{40}$/.test(options.commit)) throw new Error('--commit needs the full commit id (40 hex characters).');
  if (!options.notes === !options.generate) throw new Error('Use --notes-file <file> or --generate-notes.');
  if (options.notes && !fs.existsSync(options.notes)) throw new Error('No notes file at ' + options.notes + '.');
  return options;
}

const QUERY = `query($owner: String!, $name: String!, $commit: GitObjectID!, $tag: String!, $ref: String!) {
  repository(owner: $owner, name: $name) {
    release(tagName: $tag) { isDraft url }
    ref(qualifiedName: $ref) { target { oid ... on Tag { target { oid } } } }
    object(oid: $commit) { ... on Commit { statusCheckRollup { contexts(first: 100) {
      pageInfo { hasNextPage }
      nodes { ... on CheckRun { name status conclusion } ... on StatusContext { context state } }
    } } } }
  }
}`;

// A commit of a merged branch is also in the default branch, but the version is
// what reached it: the merge commit, on its first-parent line.
const inspectScript = (repo, commit) => `set -eu
cd ${hubDirectory(repo)}
branch=$(git symbolic-ref --short HEAD)
git fetch --no-tags github >&2
git remote get-url github
echo "$branch"
git rev-list --first-parent "refs/remotes/github/$branch" | grep -cx ${commit} || true
`;

// Only the tag travels; a tag that exists with another commit is never moved.
const tagSpec = tag => `refs/tags/${tag}:refs/tags/${tag}`;
const tagScript = (repo, tag) => `set -eu
cd ${hubDirectory(repo)}
git fetch --no-tags github ${quote(tagSpec(tag))} >&2
`;

const createArgs = (repository, { tag, commit, notes, generate }) => ['release', 'create', tag, '--repo', repository,
  '--target', commit, '--title', tag, ...(generate ? ['--generate-notes'] : ['--notes-file', notes]),
  ...(tag.includes('-') ? ['--prerelease'] : [])];

// Whether the release is already there; throws when it must not be created.
function inspect({ repository, target, reached }, options, flowGh) {
  const { tag, commit, noChecks } = options;
  const [owner, name] = repository.split('/');
  const refuse = message => { throw new Error(message + ' Nothing was released.'); };
  const fields = { query: QUERY, owner, name, commit, tag, ref: 'refs/tags/' + tag };
  const found = JSON.parse(flowGh(['api', 'graphql', ...Object.entries(fields).flatMap(([key, value]) => ['-f', key + '=' + value])])).data.repository;
  if (!found.object) refuse('GitHub has no commit ' + commit.slice(0, 7) + '.');
  const existing = found.ref?.target.target?.oid ?? found.ref?.target.oid;
  if (existing && existing !== commit) refuse(`The tag ${tag} already exists at ${existing.slice(0, 7)}.`);
  if (found.release?.isDraft) refuse('There is a draft release for ' + tag + '.');
  if (found.release && existing) return { done: true, url: found.release.url };
  if (!reached) refuse(`The commit ${commit.slice(0, 7)} is not one that ${target} was at. Use the merge commit.`);
  const contexts = found.object.statusCheckRollup?.contexts;
  if (contexts?.pageInfo.hasNextPage) refuse('The commit has more than 100 checks, which cannot be read in full.');
  const refused = checksRefusal(contexts?.nodes ?? [], noChecks, 'The commit');
  if (refused) refuse(refused);
  return { done: false };
}

export function runRelease(args, io) {
  const { config, env, log, json, flowPush = gitRemote, flowSSH = ssh, flowGh = gh } = io;
  const options = parse(args);
  const { tag, commit } = options;
  const cwd = options.path ? path.resolve(options.path) : io.cwd;
  const { name, repo } = hubProject(config, 'merge', 'release', cwd);
  const result = { name, tag, commit };
  let code = 0;

  if (options.dryRun) {
    // The repository is only known once the hub answers.
    result.commands = [sshCommand(config.host, inspectScript(repo, commit)), 'gh api graphql: checks of the commit, tag and release',
      'gh ' + createArgs('<owner/name>', options).map(arg => /^[\w./:<>-]+$/.test(arg) ? arg : quote(arg)).join(' '),
      sshCommand(config.host, tagScript(repo, tag)), 'git fetch --no-tags origin ' + tagSpec(tag)];
  } else {
    const [address, target, count] = flowSSH(config.host, inspectScript(repo, commit)).trim().split(/\r?\n/);
    const repository = githubRepository(address);
    const { done, url } = inspect({ repository, target, reached: count === '1' }, options, flowGh);
    Object.assign(result, { repository, github: done ? 'already released' : 'created', hub: 'synced', pc: 'synced', url });
    const fail = (from, error) => {
      Object.assign(result, from, { error: reason(error) });
      code = 2;
    };
    try {
      if (!done) result.url = flowGh(createArgs(repository, options)).trim();
    } catch (error) { fail({ github: 'not confirmed', hub: 'not touched', pc: 'not touched' }, error); }
    if (!code) try { flowSSH(config.host, tagScript(repo, tag)); } catch (error) { fail({ hub: 'failed', pc: 'not touched' }, error); }
    if (!code) try {
      flowPush(['fetch', '--no-tags', 'origin', tagSpec(tag)], { cwd, env: pushEnv(env) });
    } catch (error) { fail({ pc: 'failed' }, error); }
  }

  if (json) log(jsonResult(code, result));
  else print(result, log);
  return code;
}

function print(result, log) {
  log('Project: ' + result.name);
  if (result.commands) {
    for (const command of result.commands) log('would run: ' + command);
    return;
  }
  if (result.github !== 'not confirmed') {
    log(`Released: ${result.tag} at ${result.commit.slice(0, 7)}${result.github === 'created' ? '' : ' (already released)'} ${result.url}`);
  }
  log(`Tag — GitHub: ${result.github}, hub: ${result.hub}, PC: ${result.pc}`);
  if (result.error) log('Error: ' + result.error + ' Run the same command again: it continues where it stopped.');
}
