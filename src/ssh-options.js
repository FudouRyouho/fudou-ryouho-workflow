// Options every non-interactive ssh call of this CLI shares.
export const SSH_BASE = ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8'];

// Status probes also refuse ambient channels (docs/authorization.md): no
// ControlMaster socket and no ssh-agent. The Engram launcher is the user's own
// transport and keeps ssh's normal authentication, so it uses SSH_BASE only.
export const SSH_ISOLATED = [...SSH_BASE, '-o', 'ControlPath=none', '-o', 'IdentityAgent=none'];
