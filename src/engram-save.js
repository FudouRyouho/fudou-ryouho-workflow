// Stores a whole file in the hub memory, so no agent has to copy it or use the local CLI.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { callRemote, remoteArgs, resolveIdentity } from './engram-launcher.js';

const LIMIT = 50000; // Engram truncates longer observations.
const USAGE = 'Usage: fudou-ryouho-workflow engram save <file> --title <title> [--topic <key>] [--type <type>]';
const OPTIONS = { '--title': 'title', '--topic': 'topic_key', '--type': 'type' };

// UTF-8 text without its byte order mark.
function readText(file) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file));
    if (!text.includes('\0')) return text;
  } catch (error) { if (error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error; }
  throw new Error('The file is not UTF-8 text.');
}

export async function engramCommand(args, io) {
  const { dir, env, log, cwd = process.cwd() } = io;
  const [action, file, ...rest] = args;
  const options = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = OPTIONS[rest[i]];
    if (!key || !rest[i + 1] || rest[i + 1].startsWith('--') || key in options) throw new Error(USAGE);
    options[key] = rest[i + 1];
  }
  if (action !== 'save' || !file || file.startsWith('--') || !options.title) throw new Error(USAGE);
  const content = readText(path.resolve(cwd, file));
  if (!content.trim()) throw new Error('The file is empty.');
  const bytes = Buffer.byteLength(content);
  if (bytes > LIMIT) throw new Error(`The file has ${bytes} bytes; the limit is ${LIMIT}.`);
  const config = loadConfig(dir);
  if (config?.engram?.mode !== 'remote') throw new Error('Engram remote mode is not configured. See "doctor engram".');
  const project = (io.identity ?? resolveIdentity)(cwd, env);
  const saved = await (io.callRemote ?? callRemote)(remoteArgs(config, project), 'mem_save',
    { ...options, content, capture_prompt: false }, cwd, env);
  if (!saved?.id || saved.project !== project) throw new Error('The hub did not confirm the save.');
  if (saved.truncation?.truncated) throw new Error(`The hub truncated the content of #${saved.id}.`);
  log(`Saved to the hub: #${saved.id} "${options.title}" in ${project}`);
  return 0;
}
