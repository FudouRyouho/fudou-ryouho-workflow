import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { currentProject, gitAt, hubDirectory, quote, rethrowNoGit, ssh, sshOptions } from './status-common.js';
import { exclusions, parseManifest } from './status-unison.js';
import { candidate, inspect, key, load, save } from './registry.js';
import { writeFileAtomic } from './atomic-write.js';
import { resolveIdentity } from './engram-launcher.js';

const USAGE = 'Usage: fudou-ryouho-workflow project setup [path] [--dry-run]';
const MANIFEST = '.unison-paths';
// The first pull of a large project takes long.
const PULL_LIMIT = 60 * 60 * 1000;
const WARNING = 'If you deleted any of these on this PC, the next normal sync deletes it from the hub.';
const AGENT_PRIVATE = /(^|\/)(\.env(\.[^/]*)?$|\.claude\/settings[^/]*\.json$)/i;

// The same names the Unison exclusions leave out.
const excluded = file => file.split('/').some(part => /\.exe$|\.sqlite|^node_modules$|^\.env($|\.)/i.test(part))
  || /(^|\/)\.claude\/(settings[^/]*\.json|worktrees)(\/|$)/i.test(file);

const named = list => [...new Set(list)].join(', ');
const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
const amount = bytes => bytes < 1024 ? bytes + ' B' : bytes < 1048576 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';

function parse(args) {
  const dryRun = args.includes('--dry-run');
  const rest = args.filter(a => a !== '--dry-run');
  if (rest.length > 1 || rest[0]?.startsWith('-')) throw new Error(USAGE);
  return { folder: rest[0], dryRun };
}

// Where the project is on the hub, from the origin the checkout has now.
function hubProject({ host, hubHome }, root) {
  let origin = '';
  try { origin = gitAt(root, 'remote', 'get-url', 'origin'); } catch (error) { rethrowNoGit(error); }
  const github = /github\.com[:/][^/]+\/([\w][\w.-]*?)(?:\.git)?\/?$/.exec(origin)?.[1];
  if (github) {
    const owner = /github\.com[:/]([^/]+)\//.exec(origin)[1];
    return { name: github, connected: false, from: 'github.com/' + owner + '/' + github };
  }
  try { return { name: currentProject(host, hubHome, 'setup', root, 'project setup').name, connected: true }; }
  catch (error) {
    rethrowNoGit(error);
    throw new Error('Expected origin to be a GitHub repository or the configured hub.');
  }
}

// One read-only look at the hub: repository, manifest and everything in sync/.
const probeScript = (repo, sync) => `set -eu
if ! test -d ${hubDirectory(repo)} || ! test -d ${hubDirectory(sync)}; then echo nohub; exit 0; fi
branch=$(git -C ${hubDirectory(repo)} symbolic-ref --short HEAD)
echo "branch $branch"
echo "tip $(git -C ${hubDirectory(repo)} rev-parse --verify "refs/heads/$branch")"
cd ${hubDirectory(sync)}
if test -f ${MANIFEST} && ! test -L ${MANIFEST}; then echo "manifest $(base64 < ${MANIFEST} | tr -d '\\n')"; fi
echo files
find . -mindepth 1 -name node_modules -prune -o -printf '%y\\t%s\\t%P\\n'
`;

function probe(text) {
  const lines = text.split('\n');
  if (lines[0] === 'nohub') return null;
  const at = lines.indexOf('files');
  if (at < 0) throw new Error('The hub did not answer as expected.');
  const head = Object.fromEntries(lines.slice(0, at).map(line => line.split(' ')));
  const files = lines.slice(at + 1).filter(Boolean).map(line => {
    const [type, size, ...name] = line.split('\t');
    return { type, size: Number(size), path: name.join('\t') };
  });
  return { branch: head.branch, tip: head.tip, manifest: head.manifest && Buffer.from(head.manifest, 'base64'), files };
}

const under = (file, entry) => file === entry || file.startsWith(entry + '/');

function collisions(files) {
  const seen = new Map();
  for (const { path: file } of files) {
    const lower = file.toLowerCase();
    seen.set(lower, [...(seen.get(lower) ?? []), file]);
  }
  return [...seen.values()].filter(same => same.length > 1).flat();
}

// Which entries differ, and how to take the hub copy.
function differs(local, entries, remoteSync) {
  const mine = parseManifest(fs.readFileSync(local)) ?? [];
  const only = (label, list) => list.length ? ['Only ' + label + ': ' + named(list)] : [];
  return ['The .unison-paths of this PC differs from the hub one.',
    ...only('on the hub', entries.filter(e => !mine.includes(e))),
    ...only('on this PC', mine.filter(e => !entries.includes(e))),
    'To take the hub copy, then run setup again:',
    '  scp ' + quote(remoteSync + '/' + MANIFEST) + ' ' + quote(local)].join('\n');
}

// What the hub holds for this manifest, and why the pull must not start.
function inspectHub(root, hub, remoteSync) {
  const entries = hub.manifest && parseManifest(hub.manifest);
  if (!entries) {
    return { problem: 'The hub has no usable .unison-paths. Write it in ' + remoteSync + ', one path per line, and run setup again.' };
  }
  const local = path.join(root, MANIFEST);
  if (fs.existsSync(local) && !fs.readFileSync(local).equals(hub.manifest)) {
    return { problem: differs(local, entries, remoteSync) };
  }
  const paths = [MANIFEST, ...entries];
  const listed = hub.files.filter(f => paths.some(entry => under(f.path, entry)) && !excluded(f.path));
  const twins = collisions(listed);
  if (twins.length) return { problem: 'These names on the hub differ only in case: ' + named(twins) };
  const tracked = gitAt(root, '--literal-pathspecs', 'ls-files', '-z', '--', ...paths).split('\0').filter(Boolean);
  if (tracked.length) return { problem: 'Manifest entries tracked by Git: ' + named(tracked) };
  return {
    entries, paths,
    files: listed.filter(f => f.type === 'f'),
    absent: entries.filter(entry => !hub.files.some(f => f.path === entry)),
    directories: new Set(hub.files.filter(f => f.type === 'd').map(f => f.path)),
    private: hub.files.filter(f => f.type === 'f' && entries.some(entry => under(f.path, entry)) && AGENT_PRIVATE.test(f.path))
      .map(f => f.path),
  };
}

function ignored(root, target) {
  try { gitAt(root, 'check-ignore', '-q', '--no-index', '--', target); return true; }
  catch (error) { if (error.status === 1) return false; throw error; }
}

// The exclude file of this clone, so .gitignore is never edited.
function exclude(root, lines) {
  if (!lines.length) return;
  const file = path.resolve(root, gitAt(root, 'rev-parse', '--git-path', 'info/exclude'));
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, before + (before && !before.endsWith('\n') ? '\n' : '') + lines.join('\n') + '\n');
}

// Gets the hub branch, and why the setup must not go on. Writes no branch and no origin.
function fetchHub({ root, from, branch, tip, paths, connected, env, remote }) {
  remote(['fetch', from, 'refs/heads/' + branch], { cwd: root, env });
  const tracked = gitAt(root, 'ls-tree', '-r', '--name-only', '-z', tip, '--', ...paths.map(p => ':(literal)' + p));
  if (tracked) return 'Manifest entries tracked by Git on the hub: ' + named(tracked.split('\0').filter(Boolean));
  if (connected) return null;
  const contains = (commit, ancestor) => {
    try { gitAt(root, 'merge-base', '--is-ancestor', ancestor, commit); return true; } catch { return false; }
  };
  let local;
  try { local = gitAt(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch); } catch { /* no local branch yet */ }
  return local && !contains(tip, local) && !contains(local, tip)
    ? 'Local ' + branch + ' and the hub have diverged. origin was not changed.' : null;
}

// Unison pulls, allowed only to create files on this PC and nothing on the hub.
function pull({ root, host, url, binary, paths, env, run }) {
  const local = root.replaceAll('\\', '/');
  const hubRoot = 'ssh://' + host + '/' + url;
  const args = ['-root', local, '-root', hubRoot,
    '-sshargs', sshOptions.join(' '), '-servercmd', binary,
    '-batch', '-ui', 'text', '-color', 'false', '-log=false',
    '-nocreation', hubRoot, '-noupdate', hubRoot, '-nodeletion', hubRoot,
    '-noupdate', local, '-nodeletion', local,
    ...paths.flatMap(p => ['-path', p]), ...exclusions.flatMap(p => ['-ignore', p])];
  return run(args, { cwd: root, encoding: 'utf8', timeout: PULL_LIMIT, maxBuffer: 64 * 1024 * 1024,
    env: { ...env, MSYS_NO_PATHCONV: '1' } });
}

// What Unison did not do. A file that only this PC has is not a gap.
function unfinished({ status, stderr = '', error }) {
  if (error) return ['Unison did not finish (' + error.code + ').'];
  const emptied = /completely emptied in one replica:\s*\n((?:\s*'.*'.*\n)+)/.exec(stderr);
  if (emptied) return [...emptied[1].matchAll(/'(.*)'/g)].map(m => m[1] + ' (emptied on one side)');
  if (!/Synchronization (complete|incomplete) at|Nothing to do:/.test(stderr)) return ['Unison did not finish.'];
  const lines = [...stderr.matchAll(/^\s*(skipped|failed|partially transferred): (.+?)\r?$/gm)];
  // 2 and 3 are failures: with no line naming one, the output was not understood.
  if (status > 1 && !lines.length) return ['Unison did not finish (exit code ' + status + ').'];
  return lines.filter(([, , rest]) => !rest.includes(' (would create a file with nocreation'))
    // The reason is the last parenthesis, which may continue on the next line; names have their own.
    .map(([, kind, rest]) => rest.replace(/ \([^()]*\)?$/, '') + ' (' + kind + ')');
}

function different(root, files) {
  return files.flatMap(({ path: file, size }) => {
    const stat = fs.statSync(path.join(root, file), { throwIfNoEntry: false });
    if (!stat) return [file + ' (missing)'];
    return stat.size === size ? [] : [file + ' (different size)'];
  });
}

function identity(root, name, log) {
  const file = path.join(root, '.engram', 'config.json');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeFileAtomic(file, JSON.stringify({ project_name: name }) + '\n');
    if (!ignored(root, '.engram/config.json')) exclude(root, ['/.engram/config.json']);
    return;
  }
  let current;
  try { current = JSON.parse(fs.readFileSync(file, 'utf8')).project_name; } catch { /* reported below */ }
  if (current !== name) log('Warning: .engram/config.json does not name ' + name + '. It was left as it is.');
}

function register(dir, root, log) {
  const folder = fs.realpathSync(root);
  const info = inspect(folder);
  const registry = load(dir);
  if (registry.projects.some(p => key(p.path) === key(folder))) return;
  if (info.kind !== 'checkout') { log('Not registered: ' + folder + ' is a ' + info.kind + '.'); return; }
  registry.projects.push(candidate(folder, info));
  save(dir, registry);
}

const safe = value => typeof value === 'string' && /^(?:~|\/|~?\/[\w./-]+)$/.test(value) && !value.split('/').includes('..');

export async function projectSetup(args, io) {
  const { folder, dryRun } = parse(args);
  const { config, env, dir, log, ask, interactive,
    setupSSH = ssh,
    setupGit = (argv, options) => execFileSync('git', argv, { ...options, encoding: 'utf8', stdio: 'pipe', timeout: 120000 }),
    setupUnison = (argv, options) => spawnSync('unison', argv, options) } = io;
  const cwd = folder ? path.resolve(folder) : io.cwd ?? process.cwd();
  let root;
  try { root = path.resolve(gitAt(cwd, 'rev-parse', '--show-toplevel')); }
  catch (error) { rethrowNoGit(error); throw new Error('Run project setup inside a Git checkout.'); }
  const { host, hubHome, unisonRemote } = config;
  const { name, connected, from } = hubProject(config, root);
  if (typeof host !== 'string' || !/^(?:[\w.][\w.-]*@)?[\w][\w.-]*$/.test(host)) throw new Error('Configure a valid hub host before running project setup.');
  if (!safe(hubHome) || !safe(unisonRemote)) throw new Error('Configure valid hubHome and unisonRemote paths.');

  const base = hubHome.replace(/\/+$/, '').replace(/^~\//, '');
  const folderOnHub = 'projects/' + name;
  const inHome = tail => (base === '~' ? '' : base + '/') + folderOnHub + '/' + tail;
  const url = 'projects/' + name + '/' + name + '.git';
  const remoteUrl = host + ':' + url;
  const sync = inHome('sync');

  const hub = probe(setupSSH(host, probeScript(inHome(name + '.git'), sync)));
  if (!hub) {
    log('No hub for ' + name + '. Nothing was changed. Create it with /skill-workflow.');
    return 1;
  }
  const found = inspectHub(root, hub, host + ':' + sync);
  if (found.problem) { log(found.problem); return 1; }

  // The manifest travels with the files but is not one of the user's.
  const files = found.files.filter(f => f.path !== MANIFEST);
  const size = files.reduce((sum, f) => sum + f.size, 0);
  log('Project: ' + name);
  log('Folder: ' + root);
  log(connected ? 'origin already points to the hub'
    : (dryRun ? 'would point' : 'will point') + ' origin to ' + remoteUrl + ' (now ' + from + ')');
  log('Manifest: ' + found.entries.join(', '));
  log('On the hub: ' + count(files.length, 'file') + ', ' + amount(size));
  if (found.absent.length) log('Not on the hub: ' + named(found.absent));
  if (found.private.length) log('Left out, copy them yourself: ' + named(found.private));
  if (dryRun) { log('Dry run: nothing was changed.'); return 0; }

  if (!interactive) { log('project setup needs an interactive terminal to confirm. Nothing was changed.'); return 1; }
  if ((await ask('Connect this PC and pull these files? Type yes to confirm: ')).trim() !== 'yes') {
    log('Cancelled. Nothing was changed.');
    return 1;
  }

  const gitEnv = { ...env, GIT_SSH_COMMAND: ['ssh', ...sshOptions].join(' ') };
  const refused = fetchHub({ root, from: connected ? 'origin' : remoteUrl, branch: hub.branch, tip: hub.tip,
    paths: found.paths, connected, env: gitEnv, remote: setupGit });
  if (refused) { log(refused); return 1; }
  if (!connected) {
    gitAt(root, 'remote', 'set-url', 'origin', remoteUrl);
    setupGit(['fetch', 'origin'], { cwd: root, env: gitEnv });
  }
  exclude(root, found.paths.filter(entry => !ignored(root, found.directories.has(entry) ? entry + '/' : entry)).map(entry => '/' + entry));

  const missing = files.filter(f => !fs.existsSync(path.join(root, f.path))).length;
  const answer = pull({ root, host, url: sync, binary: unisonRemote.replace(/^~/, '$HOME'), paths: found.paths, env, run: setupUnison });
  if (answer.error?.code === 'ENOENT') { log('Unison is not installed on this PC.'); return 1; }
  const skipped = unfinished(answer);
  const gaps = different(root, found.files);
  if (skipped.length || gaps.length) {
    log('The pull is not complete:');
    for (const line of new Set([...skipped, ...gaps])) log('  ' + line);
    log(WARNING);
    return 1;
  }

  identity(root, name, log);
  register(dir, root, log);
  if (config.engramMode === 'remote') {
    try { (io.setupIdentity ?? resolveIdentity)(root, env); }
    catch (error) { log('Warning: ' + error.message); }
  }
  log((missing ? 'Pulled ' + count(missing, 'new file') : 'Nothing new to pull') + '; ' + files.length + ' verified.');
  if (found.private.length) {
    log('Copy these yourself:');
    for (const file of found.private) log('  scp ' + quote(host + ':' + sync + '/' + file) + ' ' + quote(path.join(root, file)));
  }
  return 0;
}
