// Keeps memories off this PC in remote mode: the local engram CLI ignores ENGRAM_URL.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { injectSection } from './markers.js';
import { writeFileAtomic } from './atomic-write.js';
import { createJournal } from './journal.js';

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

const contains = (file, text) => { try { return fs.readFileSync(file, 'latin1').includes(text); } catch { return false; } };

function userVariable({ env, platform, run = spawnSync }, value) {
  if (platform !== 'win32') return undefined;
  const set = value !== undefined;
  const script = set ? `[Environment]::SetEnvironmentVariable('${VARIABLE}', $env:FRW_VALUE, 'User')`
    : `[Environment]::GetEnvironmentVariable('${VARIABLE}', 'User')`;
  const result = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
    { env: set ? { ...env, FRW_VALUE: value } : env, encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (set && result.status !== 0) throw new Error('Cannot set the user variable ' + VARIABLE + '.');
  // A failed read is not an unset variable: acting on it loses the user's value.
  if (!set && result.status !== 0) throw new Error('Cannot read the user variable ' + VARIABLE + '.');
  return set ? undefined : result.stdout.trim() || undefined;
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

// Same line endings and indentation as the file had.
function stringify(data, before) {
  const indent = /^([ \t]+)"/m.exec(before ?? '')?.[1] ?? 2;
  const text = JSON.stringify(data, null, indent) + '\n';
  const bom = before?.startsWith('\uFEFF') ? '\uFEFF' : '';
  return bom + (before?.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text);
}

function parseSettings(before) {
  const data = before === null ? {} : JSON.parse(before.replace(/^\uFEFF/, ''));
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.permissions?.deny ?? [])) throw new Error('unsupported');
  return data;
}

// Settings with the block and the missing deny rules added.
function addToSettings(before, value) {
  const data = parseSettings(before);
  const list = data.permissions?.deny ?? [];
  const missing = DENY.filter((rule) => !list.includes(rule));
  if (data.env?.[VARIABLE] === value && !missing.length) return before;
  const next = { ...data, env: { ...data.env, [VARIABLE]: value } };
  if (missing.length) next.permissions = { ...data.permissions, deny: [...list, ...missing] };
  return stringify(next, before);
}

// What an edit added to the settings, so uninstall can take out exactly that.
function settingsRecord(before, after) {
  const old = parseSettings(before);
  const now = parseSettings(after);
  return {
    deny: (now.permissions?.deny ?? []).filter((rule) => !(old.permissions?.deny ?? []).includes(rule)),
    env: old.env?.[VARIABLE] === now.env?.[VARIABLE] ? null : { value: now.env[VARIABLE], previous: old.env?.[VARIABLE] ?? null },
    had: { env: !!old.env, permissions: !!old.permissions, deny: !!old.permissions?.deny },
  };
}

function removeFromSettings(before, record) {
  const data = parseSettings(before);
  const next = structuredClone(data);
  if (record.env && next.env?.[VARIABLE] === record.env.value) {
    if (record.env.previous === null) delete next.env[VARIABLE];
    else next.env[VARIABLE] = record.env.previous;
  }
  if (next.permissions?.deny) next.permissions.deny = next.permissions.deny.filter((rule) => !record.deny.includes(rule));
  if (!record.had.deny && next.permissions?.deny?.length === 0) delete next.permissions.deny;
  if (!record.had.permissions && next.permissions && !Object.keys(next.permissions).length) delete next.permissions;
  if (!record.had.env && next.env && !Object.keys(next.env).length) delete next.env;
  return JSON.stringify(next) === JSON.stringify(data) ? before : stringify(next, before);
}

const recordFile = (dir) => path.join(dir, 'engram-guard.json');
const readRecord = (dir) => { try { return JSON.parse(fs.readFileSync(recordFile(dir), 'utf8')); } catch { return null; } };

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
  let user;
  try { user = userVariable(context); }
  catch (error) {
    return ['local-store', 'guard'].map((name) => ({ name, status: 'unknown', detail: error.message }));
  }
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
  if (settings) plan('Claude deny rules', settings, (before) => addToSettings(before, value));
  for (const { label, file } of rules) {
    plan(label, file, (before) => injectSection(before ?? '', SECTION_ID, SECTION, file));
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
  const previous = readRecord(context.dir);
  const raw = readPlain(recordFile(context.dir));
  // A second run keeps what the first one recorded.
  const record = { created: [], ...previous };
  try {
    if (row.createBlocker) {
      fs.writeFileSync(row.value, BLOCKER_TEXT, { flag: 'wx' });
      undo.push(() => fs.rmSync(row.value));
      record.blocker = row.value;
    }
    for (const { file, before, after } of row.changes) {
      if (readPlain(file) !== before) throw new Error('Configuration changed.');
      writeFileAtomic(file, after);
      undo.push(() => (before === null ? fs.rmSync(file) : writeFileAtomic(file, before)));
      if (before === null) record.created = [...new Set([...record.created, file])];
      if (path.basename(file) === 'settings.json') {
        const added = settingsRecord(before, after);
        record.settings = record.settings
          ? { ...record.settings, deny: [...new Set([...record.settings.deny, ...added.deny])], env: record.settings.env ?? added.env }
          : added;
      }
    }
    if (row.setVariable) {
      const old = userVariable(context) ?? '';
      userVariable(context, row.value);
      undo.push(() => userVariable(context, old));
      record.variable ??= { value: row.value, previous: old };
    }
    fs.mkdirSync(context.dir, { recursive: true });
    writeFileAtomic(recordFile(context.dir), JSON.stringify(record, null, 2) + '\n');
    undo.push(() => (raw ? writeFileAtomic(recordFile(context.dir), raw) : fs.rmSync(recordFile(context.dir))));
  } catch (error) {
    revert();
    throw error;
  }
  return revert;
}

// Reads everything the removal needs and refuses what it cannot do, without writing.
function planRemoval(context) {
  const { dir } = context;
  const record = readRecord(dir);
  const { settings, rules } = agentFiles(context);
  const changes = rules.map(({ file }) => ({ file, before: readPlain(file) })).filter((c) => c.before)
    .map((c) => ({ ...c, after: injectSection(c.before, SECTION_ID, '', c.file) })).filter((c) => c.after !== c.before);
  // A file with our content that cannot be rewritten stops everything, so the record survives.
  const unsafe = [...rules.map(({ file }) => file).filter((file) => readPlain(file) === undefined && contains(file, SECTION_ID)),
    ...(settings && record?.settings && readPlain(settings) === undefined ? [settings] : [])];
  if (unsafe.length) throw new Error('Cannot safely edit: ' + unsafe.join(', ') + '. The Engram block was left in place.');
  if (!record && !changes.length) return null;
  for (const c of changes) c.remove = !c.after.trim() && record?.created.includes(c.file);
  const before = settings && record?.settings ? readPlain(settings) : null;
  if (before) {
    let after;
    try { after = removeFromSettings(before, record.settings); } catch (error) {
      throw new Error(`Cannot safely edit: ${settings} (${error.message}). The Engram block was left in place.`);
    }
    const remove = record.created.includes(settings) && !Object.keys(parseSettings(after)).length;
    if (after !== before || remove) changes.push({ file: settings, before, after, remove });
  }
  const variable = record?.variable && userVariable(context) === record.variable.value;
  let blocker = false;
  try { blocker = !!record?.blocker && fs.readFileSync(record.blocker, 'utf8') === BLOCKER_TEXT; } catch { /* already gone */ }
  return { record, changes, variable, blocker };
}

/** The files removeGuard would change or delete, so the caller can snapshot them first. */
export function guardFiles(context) {
  const plan = planRemoval(context);
  if (!plan) return [];
  const own = [plan.blocker && plan.record.blocker, plan.record && recordFile(context.dir)];
  return [...plan.changes.map(({ file }) => file), ...own.filter(Boolean)];
}

/** Takes out the rules section and whatever the record says --fix added. Nothing else. */
export function removeGuard(context) {
  const { dir, dryRun } = context;
  const plan = planRemoval(context);
  if (!plan) return [];
  const { record, changes, variable, blocker } = plan;
  const results = changes.map(({ file }) => ({ file, status: 'removed' }));
  if (variable) results.push({ file: 'user variable ' + VARIABLE, status: 'removed' });
  if (blocker) results.push({ file: record.blocker, status: 'removed' });
  if (dryRun) return results;
  const { journal = createJournal() } = context;
  for (const { file, after, remove } of changes) {
    journal.write(file, 'removed', () => (remove ? fs.rmSync(file) : writeFileAtomic(file, after)));
  }
  if (variable) journal.write('user variable ' + VARIABLE, 'variable', () => userVariable(context, record.variable.previous));
  if (blocker) journal.write(record.blocker, 'removed', () => fs.rmSync(record.blocker, { force: true }));
  journal.write(recordFile(dir), 'removed', () => fs.rmSync(recordFile(dir), { force: true }));
  return results;
}
