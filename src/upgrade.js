import { execFileSync } from 'node:child_process';

const parts = (v) => String(v).replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0);

export function compareVersions(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

export function repoSlug(pkg) {
  const m = /github\.com[/:]([^/]+\/[^/.]+)/.exec(pkg.repository?.url ?? '');
  if (!m) throw new Error('package.json has no GitHub repository.url');
  return m[1];
}

export const defaultRun = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });

export const defaultFetchLatest = (slug) => async () => {
  const res = await fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
    headers: { 'User-Agent': 'fudou-ryouho-workflow', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).tag_name;
};

export async function checkCli({ current, slug, fetchLatest, log }) {
  let latest;
  try {
    latest = String(await fetchLatest()).replace(/^v/, '');
  } catch (err) {
    log(`cli: could not check the latest release (${err.message})`);
    return;
  }
  if (compareVersions(latest, current) > 0) {
    log(`cli: ${current} (latest ${latest})`);
    log(`update available: ${latest}`);
    log(`Run: npm install -g github:${slug}#v${latest}`);
  } else {
    log(`cli: ${current} (latest ${latest}): up to date`);
  }
}

export function checkUnison({ run, unisonRemote, log }) {
  let local;
  try {
    local = /(\d+\.\d+\.\d+)/.exec(run('unison', ['-version']))?.[1];
    if (!local) throw new Error('no version in output');
  } catch {
    log('unison: not found on PATH');
    return;
  }
  const expected = /unison-(\d+\.\d+\.\d+)/.exec(unisonRemote ?? '')?.[1];
  if (!expected) log(`unison: ${local} (no version in the configured remote path to compare)`);
  else if (expected === local) log(`unison: ${local} (matches the configured remote path)`);
  else log(`unison: ${local} (expected ${expected} from the configured remote path)`);
}
