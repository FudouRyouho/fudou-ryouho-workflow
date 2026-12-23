import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// The gentle-shell release the design engine is built from. The tag is what
// people read; the commit is what is trusted (an annotated tag points to it).
export const PIN = {
  url: 'https://github.com/Gentleman-Programming/gentle-shell.git',
  tag: 'v5.4.0',
  commit: '667f5b0329c9ccff41d95376a6b66651aca99730',
};

// Exact text replacements applied to the build output, never to the clone:
// { id, file, find, replace, reason }. `find` must occur exactly once.
export const PATCHES = [];

function git(args, encoding) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  // An inherited location would point every command at another repository.
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']) delete env[key];
  return execFileSync('git', args, { encoding, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
}

const reason = (error) => String(error.stderr ?? '').trim().split(/\r?\n/).slice(-3).join(' ') || error.message;

function tagCommit(repo, tag) {
  try {
    return git(['--git-dir', repo, 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`], 'utf8').trim();
  } catch {
    return null;
  }
}

/**
 * The pinned release as a bare clone in `root`, fetched only when it is not
 * there yet. Files are read from the commit, so there is no working copy that
 * could be edited or have its line endings converted.
 */
export function fetchSource({ root, pin, log }) {
  const repo = path.join(root, 'source.git');
  if (tagCommit(repo, pin.tag) !== pin.commit) {
    log(`Fetching ${pin.tag} from ${pin.url}`);
    const incoming = fs.mkdtempSync(path.join(root, 'fetch-'));
    try {
      try {
        git(['clone', '--quiet', '--bare', '--depth', '1', '--branch', pin.tag, pin.url, incoming], 'utf8');
      } catch (error) {
        throw new Error(`Could not fetch ${pin.tag} from ${pin.url}: ${reason(error)}`);
      }
      const commit = tagCommit(incoming, pin.tag);
      if (commit !== pin.commit) {
        throw new Error(`${pin.tag} of ${pin.url} points to ${commit ?? 'no tagged commit'}, not to the pinned ${pin.commit}. Nothing was built.`);
      }
      fs.rmSync(repo, { recursive: true, force: true });
      fs.renameSync(incoming, repo);
    } finally { fs.rmSync(incoming, { recursive: true, force: true }); }
  }
  const files = new Set(git(['--git-dir', repo, 'ls-tree', '-r', '-z', '--name-only', pin.commit], 'utf8').split('\0').filter(Boolean));
  return { files, read: (file) => git(['--git-dir', repo, 'cat-file', 'blob', `${pin.commit}:${file}`]) };
}
