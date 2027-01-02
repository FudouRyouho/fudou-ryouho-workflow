import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { renameFolder } from './rename.js';

function git(args, encoding, input) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  // An inherited location would point every command at another repository.
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']) delete env[key];
  return execFileSync('git', args, { encoding, env, input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
}

const reason = (error) => String(error.stderr ?? '').trim().split(/\r?\n/).slice(-3).join(' ') || error.message;

function tagCommit(repo, tag) {
  try {
    return git(['--git-dir', repo, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], 'utf8').trim();
  } catch {
    return null;
  }
}

// One process for many files. Each answer is "<id> blob <size>", a line break,
// the content and another line break.
function readAll(repo, names, files) {
  const output = git(['--git-dir', repo, 'cat-file', '--batch'], undefined, names.map((name) => files.get(name) + '\n').join(''));
  let at = 0;
  return new Map(names.map((name) => {
    const start = output.indexOf(10, at) + 1;
    const [id, type, size] = output.toString('utf8', at, start).trim().split(' ');
    if (id !== files.get(name) || type !== 'blob') throw new Error(`Could not read ${name} from ${repo}.`);
    at = start + Number(size) + 1;
    return [name, output.subarray(start, at - 1)];
  }));
}

// Files are read from the commit, so there is no working copy that could be
// edited or have its line endings converted. `files` maps each path to its
// content id, which tells two releases apart without reading them.
function openRepo(repo, commit) {
  const entries = git(['--git-dir', repo, 'ls-tree', '-r', '-z', commit], 'utf8').split('\0').filter(Boolean);
  const files = new Map(entries.map((entry) => {
    const [meta, file] = entry.split('\t');
    return [file, meta.split(' ')[2]];
  }));
  return {
    commit, files,
    read: (file) => git(['--git-dir', repo, 'cat-file', 'blob', `${commit}:${file}`]),
    readAll: (names) => readAll(repo, names, files),
  };
}

function clone({ url, tag, into }) {
  try {
    git(['clone', '--quiet', '--bare', '--depth', '1', '--branch', tag, url, into], 'utf8');
  } catch (error) {
    throw new Error(`Could not fetch ${tag} from ${url}: ${reason(error)}`);
  }
  return tagCommit(into, tag);
}

/** Any release as a bare clone in the empty folder `into`; nothing vouches for its commit. */
export function downloadRelease({ url, tag, into }) {
  const commit = clone({ url, tag, into });
  if (!commit) throw new Error(`${tag} of ${url} is not a tag.`);
  return openRepo(into, commit);
}

/**
 * A new folder for unfinished work, always inside `work`: whatever an
 * interrupted build leaves is there, and "uninstall --purge" deletes it by name.
 */
export function workFolder({ work }) {
  fs.mkdirSync(work, { recursive: true });
  return fs.mkdtempSync(path.join(work, 'build-'));
}

/** The pinned release as a bare clone in `folders.source`, fetched only when it is not there yet. */
export function fetchSource({ folders, pin, log }) {
  const repo = folders.source;
  if (tagCommit(repo, pin.tag) !== pin.commit) {
    log(`Fetching ${pin.tag} from ${pin.url}`);
    const incoming = workFolder(folders);
    try {
      const commit = clone({ url: pin.url, tag: pin.tag, into: incoming });
      if (commit !== pin.commit) {
        throw new Error(`${pin.tag} of ${pin.url} points to ${commit ?? 'no tagged commit'}, not to the pinned ${pin.commit}. Nothing was built.`);
      }
      fs.rmSync(repo, { recursive: true, force: true, maxRetries: 5 });
      renameFolder(incoming, repo);
    } finally { fs.rmSync(incoming, { recursive: true, force: true, maxRetries: 5 }); }
  }
  return openRepo(repo, pin.commit);
}
