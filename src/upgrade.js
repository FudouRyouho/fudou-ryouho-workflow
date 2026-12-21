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

// Both checks return data and print nothing; printCli and printUnison show them.
export async function checkCli({ current, slug, fetchLatest }) {
  let latest;
  try {
    latest = String(await fetchLatest()).replace(/^v/, '');
  } catch (err) {
    return { current, error: err.message };
  }
  if (compareVersions(latest, current) <= 0) return { current, latest, updateAvailable: false };
  return { current, latest, updateAvailable: true, command: `npm install -g github:${slug}#v${latest}` };
}

export function printCli(result, log) {
  if (result.error) log(`cli: could not check the latest release (${result.error})`);
  else if (result.updateAvailable) {
    log(`cli: ${result.current} (latest ${result.latest})`);
    log(`update available: ${result.latest}`);
    log(`Run: ${result.command}`);
  } else log(`cli: ${result.current} (latest ${result.latest}): up to date`);
}

export function checkUnison({ run, unisonRemote }) {
  let local;
  try {
    local = /(\d+\.\d+\.\d+)/.exec(run('unison', ['-version']))?.[1];
    if (!local) throw new Error('no version in output');
  } catch {
    return { found: false };
  }
  return { found: true, local, expected: /unison-(\d+\.\d+\.\d+)/.exec(unisonRemote ?? '')?.[1] };
}

export function printUnison({ found, local, expected }, log) {
  if (!found) log('unison: not found on PATH');
  else if (!expected) log(`unison: ${local} (no version in the configured remote path to compare)`);
  else if (expected === local) log(`unison: ${local} (matches the configured remote path)`);
  else log(`unison: ${local} (expected ${expected} from the configured remote path)`);
}
