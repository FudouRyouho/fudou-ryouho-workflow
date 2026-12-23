// Keeps memories off this PC in remote mode: the local engram CLI ignores ENGRAM_URL.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { injectSection } from './markers.js';
import { writeFileAtomic } from './atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';
import { cliVersion } from './version.js';

const VARIABLE = 'ENGRAM_DATA_DIR';
const BLOCKER = 'engram-local-disabled.txt';
const SECTION_ID = 'engram-remote';
const DENY = ['Bash', 'PowerShell'].flatMap((tool) =>
  ['save', 'search', 'context', 'delete', 'import', 'export', 'mcp', 'serve', 'run'].map((c) => `${tool}(engram ${c}:*)`));
const BLOCKER_TEXT = `${VARIABLE} points here on purpose, so the local engram CLI fails instead of writing on this PC.
Memories live on the hub. "fudou-ryouho-workflow uninstall" removes this block.
The local store in ~/.engram is left untouched.
`;
const SECTION = `## Engram is remote only

- Memories live on the hub. Read and write them with the Engram MCP tools.
- Never run the \`engram\` CLI for memories: it ignores \`ENGRAM_URL\` and uses a store on this PC.
- Never change or unset \`ENGRAM_DATA_DIR\`; its failure is intentional.
- To save a whole file without copying it, run \`fudou-ryouho-workflow engram save <file> --title <title>\`.
- If both are unavailable, say so and do not save by another route.`;

const isFile = (file) => { try { return !!file && fs.statSync(file).isFile(); } catch { return false; } };

// null when absent; undefined when it is not safe to rewrite.
function readPlain(file) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) return undefined;
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  } catch (error) { return error.code === 'ENOENT' ? null : undefined; }
}

function userVariable({ env, platform, run = spawnSync }, value) {
  if (platform !== 'win32') return undefined;
  const set = value !== undefined;
  const script = set ? `[Environment]::SetEnvironmentVariable('${VARIABLE}', $env:FRW_VALUE, 'User')`
    : `[Environment]::GetEnvironmentVariable('${VARIABLE}', 'User')`;
  const result = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
    { env: set ? { ...env, FRW_VALUE: value } : env, encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (set && result.status !== 0) throw new Error('Cannot set the user variable ' + VARIABLE + '.');
  return result.status === 0 ? result.stdout.trim() || undefined : undefined;
}

function agentFiles({ home, env }) {
  const claude = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const codex = env.CODEX_HOME || path.join(home, '.codex');
  return {
    settings: fs.existsSync(claude) ? path.join(claude, 'settings.json') : undefined,
    rules: [['Claude rules', claude, 'CLAUDE.md'], ['Codex rules', codex, 'AGENTS.md']]
      .filter(([, dir]) => fs.existsSync(dir)).map(([label, dir, name]) => ({ label, file: path.join(dir, name) })),
  };
}

// Settings with the block and the deny rules added (value) or removed (no value).
function editSettings(before, value, blocker) {
  const data = before === null ? {} : JSON.parse(before);
  const list = data.permissions?.deny ?? [];
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(list)) throw new Error('unsupported');
  const next = structuredClone(data);
  if (value) {
    if (next.env?.[VARIABLE] !== value) next.env = { ...next.env, [VARIABLE]: value };
    const missing = DENY.filter((rule) => !list.includes(rule));
    if (missing.length) next.permissions = { ...next.permissions, deny: [...list, ...missing] };
  } else {
    if (next.env?.[VARIABLE] === blocker) delete next.env[VARIABLE];
    if (next.permissions?.deny) next.permissions.deny = list.filter((rule) => !DENY.includes(rule));
  }
  return JSON.stringify(next) === JSON.stringify(data) ? before : JSON.stringify(next, null, 2) + '\n';
}

function localStore(home, blocker) {
  let written = 0;
  for (const name of ['engram.db', 'engram.db-wal']) {
    try { written = Math.max(written, fs.statSync(path.join(home, '.engram', name)).mtimeMs); } catch { /* absent */ }
  }
  const at = written ? new Date(written).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '';
  const row = (status, detail) => ({ name: 'local-store', status, detail });
  if (!blocker) return row('issue', 'The local engram CLI can write memories on this PC' + (at && ' (last written ' + at + ')'));
  if (written > fs.statSync(blocker).mtimeMs) return row('issue', 'The local store was written after the block (' + at + ')');
  return row('ok', 'The local engram CLI is blocked');
}

/** Read-only. Returns the "local-store" row and the "guard" row, which carries what --fix would change. */
export function inspectGuard(context) {
  const { home, env, platform } = context;
  const user = userVariable(context);
  const blocker = [user, env[VARIABLE]].find(isFile);
  const persistent = platform === 'win32' ? isFile(user) : !!blocker;
  const value = blocker ?? path.join(home, BLOCKER);
  const missing = [];
  const changes = [];
  const unsafe = [];
  const createBlocker = !isFile(value) && !fs.existsSync(value);
  if (!persistent) {
    missing.push(platform === 'win32' ? VARIABLE + ' block' : VARIABLE + ' block (add to your shell profile: export ' + VARIABLE + '="' + value + '")');
  }
  const plan = (label, file, edit) => {
    const before = readPlain(file);
    try {
      if (before === undefined) throw new Error('unsafe');
      const after = edit(before);
      if (after !== before) { missing.push(label); changes.push({ file, before, after }); }
    } catch { unsafe.push(file); }
  };
  const { settings, rules } = agentFiles(context);
  if (settings) plan('Claude deny rules', settings, (before) => editSettings(before, value));
  for (const { label, file } of rules) {
    plan(label, file, (before) => injectSection(before ?? '', SECTION_ID, SECTION));
  }
  const guard = {
    name: 'guard',
    status: unsafe.length ? 'unknown' : missing.length ? 'issue' : 'ok',
    detail: unsafe.length ? 'Cannot safely edit: ' + unsafe.join(', ') : missing.length ? 'Missing: ' + missing.join(', ') : 'Block, deny rules and agent rules installed',
  };
  if (!unsafe.length && (changes.length || createBlocker || (platform === 'win32' && !persistent))) {
    Object.assign(guard, { file: [value, ...changes.map((c) => c.file)].join(', '), value, createBlocker,
      setVariable: platform === 'win32' && !persistent, changes });
  }
  return [localStore(home, blocker), guard];
}

/** Applies a "guard" row. Returns the function that undoes it. */
export function applyGuard(row, context) {
  const undo = [];
  const revert = () => { let ok = true; for (const step of undo.reverse()) { try { step(); } catch { ok = false; } } return ok; };
  try {
    if (row.createBlocker) {
      fs.writeFileSync(row.value, BLOCKER_TEXT, { flag: 'wx' });
      undo.push(() => fs.rmSync(row.value));
    }
    for (const { file, before, after } of row.changes) {
      if (readPlain(file) !== before) throw new Error('Configuration changed.');
      writeFileAtomic(file, after);
      undo.push(() => (before === null ? fs.rmSync(file) : writeFileAtomic(file, before)));
    }
    if (row.setVariable) {
      const previous = userVariable(context) ?? '';
      userVariable(context, row.value);
      undo.push(() => userVariable(context, previous));
    }
  } catch (error) {
    revert();
    throw error;
  }
  return revert;
}

/** Removes the guard. Only acts when the FRW rules section shows that FRW installed it. */
export function removeGuard(context) {
  const { home, dir, config, dryRun } = context;
  const { settings, rules } = agentFiles(context);
  const changes = rules.map(({ file }) => ({ file, before: readPlain(file) })).filter((c) => c.before)
    .map((c) => ({ ...c, after: injectSection(c.before, SECTION_ID, '') })).filter((c) => c.after !== c.before);
  if (!changes.length) return [];
  const blocker = path.join(home, BLOCKER);
  const before = settings ? readPlain(settings) : null;
  if (before) {
    const after = editSettings(before, undefined, blocker);
    if (after !== before) changes.push({ file: settings, before, after });
  }
  const results = changes.map(({ file }) => ({ file, status: 'removed' }));
  const variable = userVariable(context) === blocker;
  if (variable) results.push({ file: 'user variable ' + VARIABLE, status: 'removed' });
  if (isFile(blocker)) results.push({ file: blocker, status: 'removed' });
  if (dryRun) return results;
  createSnapshot({ dir, files: changes.map((c) => c.file), cliVersion: cliVersion() });
  for (const { file, after } of changes) writeFileAtomic(file, after);
  if (variable) userVariable(context, '');
  fs.rmSync(blocker, { force: true });
  pruneSnapshots(dir, resolveKeep(config ?? {}));
  return results;
}
