import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writeFileAtomic } from '../atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from '../backup.js';
import { createJournal } from '../journal.js';
import { dataDir, loadConfig } from '../config.js';
import { BIN } from '../paths.js';
import { claudeDir } from '../targets.js';
import { designFolders } from './folders.js';
import { cliVersion } from '../version.js';

// Every installed file carries the mark, so what is ours can be told apart
// without a list, even after the build that made it is gone.
const MARK = '<!-- fudou-ryouho-workflow:design -->';
const SKILLS = ['gentle-design', 'gentle-ui-design'];
const SERVER = 'design';

const read = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
const skillsDir = (where) => path.join(claudeDir(where), 'skills');
const settingsFile = ({ home, env }) => path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function filesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name))).sort();
}

const ownFiles = (dir) => filesIn(dir).filter((name) => name.endsWith('.md') && read(path.join(dir, name)).includes(MARK));

function skillRows(build, skills) {
  return SKILLS.flatMap((skill) => {
    const from = path.join(build, 'skills', skill);
    const to = path.join(skills, skill);
    const names = filesIn(from);
    const own = new Set(ownFiles(to));
    if (names.some((name) => fs.existsSync(path.join(to, name)) && !own.has(name))) return [{ file: to, status: 'skipped' }];
    return [
      ...names.map((name) => {
        const file = path.join(to, name);
        const before = read(file);
        const after = `${read(path.join(from, name)).trimEnd()}\n\n${MARK}\n`;
        return { file, before, after, status: before === null ? 'created' : before === after ? 'unchanged' : 'updated' };
      }),
      ...[...own].filter((name) => !names.includes(name)).map((name) => path.join(to, name)).map((file) => ({ file, before: read(file), status: 'removed' })),
    ];
  });
}

function readSettings(file) {
  const text = read(file);
  if (text === null) return { data: {}, before: null };
  let data;
  try { data = JSON.parse(text); } catch { /* Reported below. */ }
  if (!isObject(data) || ('mcpServers' in data && !isObject(data.mcpServers))) {
    throw new Error(`${file} is not valid Claude Code configuration. Nothing was changed.`);
  }
  return { data, before: text };
}

// This CLI's server, from this or another copy of it, however it was registered.
function isOurs(entry) {
  const [script, ...rest] = Array.isArray(entry?.args) ? entry.args : [];
  return typeof script === 'string' && path.win32.basename(script) === path.basename(BIN) && isDeepStrictEqual(rest, ['design', 'mcp']);
}

const serialize = (data) => JSON.stringify(data, null, 2) + '\n';

function registration({ dir, home, env }) {
  const file = settingsFile({ home, env });
  const { data, before } = readSettings(file);
  const entry = data.mcpServers?.[SERVER];
  if (entry !== undefined && !isOurs(entry)) return { file, status: 'skipped' };
  const variables = { ...entry?.env };
  // The agent starts the server without the variables of this terminal.
  if (dir === dataDir({}, home)) delete variables.FUDOU_RYOUHO_WORKFLOW_HOME;
  else variables.FUDOU_RYOUHO_WORKFLOW_HOME = dir;
  const wanted = { ...entry, type: 'stdio', command: process.execPath, args: [BIN, 'design', 'mcp'], env: variables };
  if (isDeepStrictEqual(entry, wanted)) return { file, status: 'unchanged' };
  return { file, before, status: before === null ? 'created' : 'updated', after: serialize({ ...data, mcpServers: { ...data.mcpServers, [SERVER]: wanted } }) };
}

function removal({ home, env }) {
  const file = settingsFile({ home, env });
  const { data, before } = readSettings(file);
  if (!isOurs(data.mcpServers?.[SERVER])) return [];
  const { [SERVER]: _, ...mcpServers } = data.mcpServers;
  // Settings stay, so this is a removal from the file and not of the file.
  return [{ file, before, status: 'removed', after: serialize({ ...data, mcpServers }) }];
}

// Only empty folders go: whatever else the user put there stays.
function prune(file, root) {
  for (let dir = path.dirname(file); dir !== root && dir.startsWith(root); dir = path.dirname(dir)) {
    try {
      // A link is the user's own arrangement.
      if (fs.lstatSync(dir).isSymbolicLink()) return;
      fs.rmdirSync(dir);
    } catch { return; }
  }
}

function apply(rows, { dir, home, env, dryRun, journal = createJournal() }) {
  const changed = rows.filter((row) => ['created', 'updated', 'removed'].includes(row.status));
  if (!dryRun && changed.length) {
    const keep = resolveKeep(loadConfig(dir) ?? {});
    const existing = changed.map((row) => row.file).filter((file) => fs.existsSync(file));
    journal.expect(changed.map((row) => row.file));
    if (existing.length) journal.snapshot(createSnapshot({ dir, files: existing, cliVersion: cliVersion() }).id);
    // Claude Code can write its settings at any time: they go first, right after
    // the check, and nothing is written over a file that is not what was planned.
    const settings = settingsFile({ home, env });
    changed.sort((a, b) => (b.file === settings) - (a.file === settings));
    const moved = changed.find((row) => read(row.file) !== row.before);
    if (moved) throw new Error(`${moved.file} changed meanwhile. Nothing was changed; run the command again.`);
    for (const row of changed) {
      journal.write(row.file, row.status, () => {
        if (row.after === undefined) {
          fs.rmSync(row.file);
          prune(row.file, skillsDir({ home, env }));
        } else {
          fs.mkdirSync(path.dirname(row.file), { recursive: true });
          writeFileAtomic(row.file, row.after);
        }
      });
    }
    if (existing.length) pruneSnapshots(dir, keep);
  }
  return rows.map(({ file, status }) => ({ file, status }));
}

/** Everything is planned, and unreadable settings refused, before the first write. */
export function installDesign(options) {
  const build = designFolders(options.dir).contents.current;
  if (!fs.existsSync(path.join(build, 'skills'))) throw new Error('The design engine has no skills to install. Run "fudou-ryouho-workflow design build" first.');
  return apply([...skillRows(build, skillsDir(options)), registration(options)], options);
}

function removalRows(options) {
  const skills = skillsDir(options);
  return [
    ...SKILLS.flatMap((skill) => ownFiles(path.join(skills, skill)).map((name) => path.join(skills, skill, name)).map((file) => ({ file, before: read(file), status: 'removed' }))),
    ...removal(options),
  ];
}

export const uninstallDesign = (options) => apply(removalRows(options), options);

/** Whether any part is still installed; settings that cannot be read do not count. */
export function designInstalled(options) {
  try { return removalRows(options).length > 0; } catch { return false; }
}
