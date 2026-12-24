import path from 'node:path';
import { configPath, loadConfig, saveConfig, setting, SETTING_KEYS, validateSetting } from './config.js';
import { fileKey, refuseDirectory, resolveTarget } from './targets.js';
import { optionValue } from './option-value.js';
import { resolveKeep } from './backup.js';
import { jsonResult, jsonError } from './json-output.js';

const NO_CONFIG = 'No config found. Run "install" first.';

export function configCommand(args, { dir, log }) {
  // Only `config show` takes --json; elsewhere it stays an ordinary argument (a value can be "--json").
  const json = args[0] === 'show' && args.includes('--json');
  const [sub, ...rest] = json ? args.filter(a => a !== '--json') : args;
  if (sub === 'path' && rest.length === 0) { log(configPath(dir)); return 0; }
  if (!['show', 'get', 'set'].includes(sub)) return null;
  const config = loadConfig(dir);
  if (!config) { log(json ? jsonError(NO_CONFIG) : NO_CONFIG); return 1; }

  if (sub === 'show' && rest.length === 0) { log(json ? jsonResult(0, config) : JSON.stringify(config, null, 2)); return 0; }
  if (sub === 'get' && rest.length === 1) {
    const [key] = rest;
    if (!SETTING_KEYS.includes(key)) { log(`Error: Unknown key "${key}". Keys: ${SETTING_KEYS.join(', ')}.`); return 1; }
    const value = key === 'backupKeep' ? resolveKeep(config) : setting(config, key);
    if (value === undefined) { log(`"${key}" is not set.`); return 1; }
    log(String(value));
    return 0;
  }
  if (sub === 'set' && rest.length === 2) {
    const [key, raw] = rest;
    const value = validateSetting(key, raw);
    if (key === 'backupKeep') config.backupKeep = value;
    else if (key.startsWith('engram.')) (config.engram ??= {})[key.slice(7)] = value;
    else config.values[key] = value;
    saveConfig(dir, config);
    log(`${key} = ${value}`);
    log(key.startsWith('engram.') ? 'Run "doctor engram" to check integrations.' : 'Run "sync" to apply it to the targets.');
    return 0;
  }
  return null;
}

function targetFrom(args) {
  if (args.length === 1 && args[0] === 'claude') return { name: 'claude' };
  if (args[0] === '--file' && args.length <= 2) return { file: path.resolve(optionValue(args, 0)) };
  return null;
}

export function targetCommand(args, { dir, home, env, log }) {
  const [sub, ...rest] = args;
  if (!['list', 'add', 'remove'].includes(sub)) return null;
  const config = loadConfig(dir);
  if (!config) { log(NO_CONFIG); return 1; }
  const where = (t) => resolveTarget(t, { home, env });

  if (sub === 'list' && rest.length === 0) {
    for (const t of config.targets) log(`${t.name ?? 'file'}  ${where(t)}`);
    if (!config.targets.length) log('No targets configured.');
    return 0;
  }
  if (sub === 'add' || sub === 'remove') {
    const target = targetFrom(rest);
    if (!target) return null;
    const resolved = where(target);
    const same = (t) => fileKey(where(t)) === fileKey(resolved);
    const index = config.targets.findIndex(same);
    if (sub === 'add') {
      if (index >= 0) { log(`Target already configured: ${resolved}`); return 0; }
      refuseDirectory(resolved);
      config.targets.push(target);
      saveConfig(dir, config);
      log(`added: ${resolved}`);
      log('Run "sync" to write the rules block into it.');
      return 0;
    }
    if (index < 0) { log(`Error: Target not configured: ${resolved}`); return 1; }
    config.targets = config.targets.filter((t) => !same(t));
    saveConfig(dir, config);
    log(`removed: ${resolved}`);
    log('The rules block already written there is left in place.');
    return 0;
  }
  return null;
}
