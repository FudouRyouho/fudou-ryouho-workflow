import { resolveIdentity } from './engram-launcher.js';

// Local only: resolves the verified Engram identity of a checkout. Never opens
// SSH or HTTP; connectivity belongs to "doctor engram --remote".
export function statusEngram({ cwd, env, statusIdentity = resolveIdentity }) {
  try {
    return { code: 0, project: statusIdentity(cwd, env) };
  } catch {
    return { code: 2, reason: 'Not verified — Engram would refuse a remote connection' };
  }
}
