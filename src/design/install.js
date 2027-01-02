import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { dataDir } from '../config.js';
import { BIN } from '../paths.js';
import { applyRows, skillRemovalRows, skillRows } from '../pinned/install.js';
import { designFolders } from './folders.js';

const MARK = '<!-- fudou-ryouho-workflow:design -->';
const SKILLS = ['gentle-design', 'gentle-ui-design'];
const SERVER = 'design';

const read = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
const settingsFile = ({ home, env }) => path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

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

// Claude Code can write its settings at any time: they go first.
const apply = (rows, options) => applyRows(rows, { ...options, first: settingsFile(options) });

/** Everything is planned, and unreadable settings refused, before the first write. */
export function installDesign(options) {
  const build = designFolders(options.dir).contents.current;
  if (!fs.existsSync(path.join(build, 'skills'))) throw new Error('The design engine has no skills to install. Run "fudou-ryouho-workflow design build" first.');
  return apply([...skillRows(path.join(build, 'skills'), SKILLS, MARK, options), registration(options)], options);
}

const removalRows = (options) => [...skillRemovalRows(SKILLS, MARK, options), ...removal(options)];

export const uninstallDesign = (options) => apply(removalRows(options), options);

/** Whether any part is still installed; settings that cannot be read do not count. */
export function designInstalled(options) {
  try { return removalRows(options).length > 0; } catch { return false; }
}
