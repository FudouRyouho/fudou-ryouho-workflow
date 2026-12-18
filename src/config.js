import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function dataDir(env, home = os.homedir()) {
  return env.FUDOU_RYOUHO_WORKFLOW_HOME || path.join(home, '.fudou-ryouho-workflow');
}

export function loadConfig(dir) {
  const file = path.join(dir, 'config.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function saveConfig(dir, config) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
}
