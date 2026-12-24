import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VALUE_KEYS } from './render.js';
import { writeFileAtomic } from './atomic-write.js';

export const CONFIG_VERSION = 1;
export const SETTING_KEYS = [...VALUE_KEYS, 'backupKeep', 'engram.mode', 'engram.remoteBinary', 'engram.httpEndpoint'];

export function setting(config, key) {
  return key.startsWith('engram.') ? config?.engram?.[key.slice(7)] : config?.values?.[key];
}

export function dataDir(env, home = os.homedir()) {
  return env.FUDOU_RYOUHO_WORKFLOW_HOME || path.join(home, '.fudou-ryouho-workflow');
}

export const configPath = (dir) => path.join(dir, 'config.json');

/** Validate and normalize one setting. Throws a clear error; never returns an invalid value. */
export function validateSetting(key, raw) {
  if (!SETTING_KEYS.includes(key)) throw new Error(`Unknown key "${key}". Keys: ${SETTING_KEYS.join(', ')}.`);
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (key === 'engram.mode' && !['remote', 'off'].includes(value)) throw new Error('Use remote or off.');
  if (key === 'engram.remoteBinary' && (typeof value !== 'string' || !/^\/[\w./-]+$/.test(value))) {
    throw new Error('Expected an absolute POSIX executable path without spaces.');
  }
  if (key === 'engram.httpEndpoint') {
    if (typeof value !== 'string' || !/^https?:\/\/[\w.-]+(:\d+)?\/?$/.test(value) || !URL.canParse(value)) {
      throw new Error('Expected HTTP(S) origin without credentials.');
    }
  }
  if (key === 'backupKeep') {
    const n = typeof value === 'number' ? value : /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(n) || n < 1) throw new Error('Invalid "backupKeep": it must be an integer >= 1.');
    return n;
  }
  if (key === 'unisonRemote' || key === 'hubHome') {
    if (key === 'hubHome' && value?.startsWith('~')) {
      throw new Error(`"hubHome" must be a full path on the hub, such as /home/you, got "${raw}".`);
    }
    if (!/^(\/|~)/.test(value ?? '')) {
      throw new Error(`"${key}" must be an absolute POSIX path on the hub, got "${raw}". In Git Bash, prefix the command with MSYS_NO_PATHCONV=1 or answer the prompt instead of passing the flag.`);
    }
    return value;
  }
  if (!value) throw new Error(`"${key}" must not be empty.`);
  // A single colon and digits is a port; more colons are an IPv6 address.
  if (key === 'host' && /^[^:]*:\d+$/.test(value)) {
    throw new Error(`"host" must not carry a port, got "${value}". Set the port for that host in ~/.ssh/config.`);
  }
  return value;
}

const validTarget = (t) => t && typeof t === 'object' && (typeof t.name === 'string' || typeof t.file === 'string');

export function loadConfig(dir) {
  const file = configPath(dir);
  if (!fs.existsSync(file)) return null;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) {
    throw new Error(`Cannot read ${file} (${err.code ?? err.message}).`);
  }
  let config;
  try {
    config = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${err.message}). Fix or delete it, then run "install".`);
  }
  const corrupt = () => new Error(`${file} is corrupt: expected "values" (object), "targets" (list of {name} or {file}) and an integer "version". Fix or delete it, then run "install".`);
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw corrupt();
  if (!config.values || typeof config.values !== 'object' || !Array.isArray(config.targets) || !config.targets.every(validTarget)) throw corrupt();
  if (config.version !== undefined && (!Number.isInteger(config.version) || config.version < 1)) throw corrupt();
  if (config.version > CONFIG_VERSION) {
    throw new Error(`${file} was written by a newer CLI (config version ${config.version}; this CLI supports ${CONFIG_VERSION}). Run "upgrade".`);
  }
  return { ...config, version: config.version ?? CONFIG_VERSION };
}

export function saveConfig(dir, config) {
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(configPath(dir), `${JSON.stringify({ ...config, version: CONFIG_VERSION }, null, 2)}\n`);
}
