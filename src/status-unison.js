import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { currentProject, gitAt, ssh, sshOptions } from './status-common.js';

const manifest = '.unison-paths';
// The first scan of a large project takes minutes.
const previewLimit = 10 * 60 * 1000;
export const exclusions = ['Name *.exe', 'Name node_modules', 'Name *.sqlite*', 'Name .env', 'Name .env.*',
  'Regex (.*/)?\\.claude/settings[^/]*\\.json', 'Regex (.*/)?\\.claude/worktrees'];
const blocked = reason => ({ code: 2, files: 'Not checked — ' + reason });

// The first few are enough to act on.
function named(paths) {
  const list = [...new Set(paths.filter(Boolean))];
  return list.slice(0, 5).join(', ') + (list.length > 5 ? ` and ${list.length - 5} more` : '');
}

export function parseManifest(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
  const paths = text.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  if (!paths.length || paths.some(p =>
    /[\x00-\x1f:*?\[\]\\]/.test(p) || p.startsWith('-') ||
    p.split('/').some(part => !part || part === '.' || part === '..' ||
      part.toLowerCase() === '.git' || part === manifest))) return null;
  return [...new Set(paths)];
}

function checkManifests(root, host, remote, transport) {
  let local;
  try {
    const file = path.join(root, manifest);
    if (!fs.lstatSync(file).isFile()) return blocked('invalid local manifest');
    local = fs.readFileSync(file);
  } catch (e) {
    return blocked(e.code === 'ENOENT' ? 'local manifest missing' : 'local manifest unreadable');
  }
  const paths = parseManifest(local);
  if (!paths) return blocked('invalid local manifest');

  let response;
  try {
    response = transport(host, `set -eu
file="${remote}/.unison-paths"
if test -L "$file"; then echo invalid
elif ! test -e "$file"; then echo missing
elif ! test -f "$file"; then echo invalid
else base64 < "$file"; fi
`).trim();
  } catch { return blocked('hub manifest unreadable or hub unavailable'); }
  if (response === 'missing') return blocked('hub manifest missing');
  const other = Buffer.from(response, 'base64');
  if (response === 'invalid' || other.toString('base64') !== response.replace(/\s/g, '') || !parseManifest(other)) {
    return blocked('invalid hub manifest');
  }
  if (!local.equals(other)) return { ...blocked('manifest mismatch'), state: 'Divergent' };

  const files = [manifest, ...paths];
  try {
    const tracked = gitAt(root, '--literal-pathspecs', 'ls-files', '-z', '--', ...files);
    if (tracked) return blocked('manifest or private paths tracked by Git: ' + named(tracked.split('\0')));
    // A rule like design/* matches design/ and its contents, not the bare name.
    const targets = files.map(p => fs.lstatSync(path.join(root, p), { throwIfNoEntry: false })?.isDirectory() ? p + '/' : p);
    let ignored = '';
    // Exit 1 only says that none of them is ignored.
    try { ignored = gitAt(root, '-c', 'core.quotePath=false', 'check-ignore', '--no-index', '--', ...targets); } catch (error) {
      if (error.status !== 1) throw error;
    }
    const matched = new Set(ignored.split(/\r?\n/));
    const loose = [...targets.filter(target => !matched.has(target)),
      ...gitAt(root, '--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', ...files).split('\0')]
      .filter(Boolean);
    if (loose.length) return blocked('private paths not ignored by Git: ' + named(loose));
  } catch { return blocked('cannot verify Git exclusions'); }
  return { paths: files };
}

// Unison appends -server to this command, which the hub's login shell runs.
// No quotes, braces or backslashes: Git's ssh.exe (MSYS) strips them from its
// own command line before sending it, and it expands wildcards against the
// local folder, so no word may match a file name there.
function serverCommand(binary, hubHome) {
  // Never load user profiles or locks: work on a copy of the archives.
  return [
    // IFS= keeps an unquoted path with spaces in one word.
    'set -e; umask 077; IFS=;',
    hubHome === '~' ? 'src=$HOME/.unison; test x$UNISON = x || src=$UNISON;' : `src=${hubHome}/.unison;`,
    'tmp=$(mktemp -d /tmp/frw-unison.XXXXXXXXXX);',
    'cleanup() ( rm -rf -- $tmp ); trap cleanup EXIT;',
    'for file in $src/ar*; do',
    'test -f $file && ! test -L $file || continue;',
    'case $(basename $file) in ar|ar*[!0-9a-f]*) continue;; esac;',
    'cp -- $file $tmp/;',
    'done;',
    'export UNISON=$tmp;',
    binary,
  ].join(' ');
}

function summarize({ status, stdout, stderr, error }) {
  if (error?.code === 'ENOENT') return blocked('Unison not installed');
  if (error?.code === 'ETIMEDOUT') return blocked(`Unison preview timed out after ${previewLimit / 1000} s`);
  if (error) return blocked(`Unison preview failed (${error.code})`);
  // Never the output itself: it lists private files.
  const failed = reason => blocked(`${reason} (exit code ${status})`);
  if (/No archive files|Press return to continue|archive files.*not found/i.test(stdout + stderr)) {
    return failed('history unavailable or unexpected prompt');
  }
  const clean = /Nothing to do: replicas have (?:not changed|been changed only in identical ways) since last sync\.\s*$/;
  if (status === 0 && clean.test(stderr)) {
    return { code: 0, files: 'Synchronized', up: 0, down: 0, conflicts: 0 };
  }
  // L prints all pending actions; q cancels. Exit 3 alone also covers failures.
  const list = stdout.match(/\[[f]?\] L([\s\S]*?)\r?\n[^\n]*\[[f]?\] q\s*$/);
  if (status !== 3 || !list || !/Terminated!\s*$/.test(stderr)) {
    return failed('unrecognized Unison preview');
  }
  const actions = { '---->': 0, '<----': 0, '<-?->': 0 };
  for (const row of list[1].trim().split(/\r?\n/)) {
    const arrow = row.trimStart().match(/^(?:[a-zA-Z ]{1,12}\s+)?(---->|<----|<-\?->)\s/)?.[1];
    if (!arrow) return failed('unrecognized Unison action');
    actions[arrow]++;
  }
  return { code: 0, up: actions['---->'], down: actions['<----'], conflicts: actions['<-?->'],
    files: `↑ ${actions['---->']}  ↓ ${actions['<----']}  Conflicts: ${actions['<-?->']}` };
}

function preview({ root, home, env, host, url, binary, paths, run, hubHome }) {
  const history = env.UNISON || path.join(home, '.unison');
  let scratch;
  try {
    const archives = fs.readdirSync(history, { withFileTypes: true })
      .filter(f => f.isFile() && /^ar[0-9a-f]+$/.test(f.name));
    if (!archives.length) return blocked('local history unavailable');
    scratch = fs.mkdtempSync(path.join(home, '.frw-preview-'));
    for (const { name } of archives) fs.copyFileSync(path.join(history, name), path.join(scratch, name));
    const args = ['-root', root.replaceAll('\\', '/'), '-root', 'ssh://' + host + '/' + url,
      '-sshargs', sshOptions.join(' '), '-servercmd', serverCommand(binary, hubHome),
      '-ui', 'text', '-dumbtty', '-color', 'false', '-log=false',
      ...paths.flatMap(p => ['-path', p]), ...exclusions.flatMap(p => ['-ignore', p])];
    return summarize(run(args, {
      cwd: root, input: 'L\nq\n', encoding: 'utf8', timeout: previewLimit, maxBuffer: 16 * 1024 * 1024,
      env: { ...env, UNISON: scratch, MSYS_NO_PATHCONV: '1' },
    }));
  } catch { return blocked('cannot inspect isolated Unison history'); }
  finally { if (scratch) fs.rmSync(scratch, { recursive: true, force: true }); }
}

export function statusUnison({ host, hubHome, unisonRemote }, { home, env, cwd, statusSSH = ssh,
  statusPreview = (args, opts) => spawnSync('unison', args, opts) }) {
  const { name } = currentProject(host, hubHome, 'unison', cwd);
  const root = gitAt(cwd, 'rev-parse', '--show-toplevel');
  const safe = value => typeof value === 'string' && /^(?:~|\/|~?\/[\w./-]+)$/.test(value) &&
    !value.split('/').includes('..');
  if (!safe(hubHome) || !safe(unisonRemote)) throw new Error('Configure valid hubHome and unisonRemote paths.');
  const base = hubHome.replace(/\/+$/, '').replace(/^~\//, '');
  const folder = 'projects/' + name + '/sync';
  const url = base === '~' ? folder : base + '/' + folder;
  const remote = url.startsWith('/') ? url : '$HOME/' + url;
  const check = checkManifests(root, host, remote, statusSSH);
  const result = check.paths ? preview({ root, home, env, host, url, paths: check.paths,
    hubHome: hubHome.replace(/\/+$/, '').replace(/^~\//, '$HOME/'),
    binary: unisonRemote.replace(/^~/, '$HOME'), run: statusPreview }) : check;
  return { name, manifest: check.state ?? (check.paths ? 'Synchronized' : 'Blocked'), ...result };
}
