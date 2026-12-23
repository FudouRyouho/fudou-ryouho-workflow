// GitHub releases and their version numbers.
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

export const defaultFetchLatest = (slug) => async () => {
  const res = await fetch(`https://api.github.com/repos/${slug}/releases/latest`, {
    headers: { 'User-Agent': 'fudou-ryouho-workflow', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).tag_name;
};
