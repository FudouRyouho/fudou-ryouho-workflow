import fs from 'node:fs';
import path from 'node:path';

export const VALUE_KEYS = ['host', 'ghUser', 'unisonRemote', 'hubHome'];

export function renderModule(moduleDir, values, platform) {
  const osName = platform === 'win32' ? 'windows' : 'linux';
  const read = (...p) => fs.readFileSync(path.join(moduleDir, ...p), 'utf8').replace(/\r\n/g, '\n').trim();
  let text = read('rules.md').replace('{{os}}', () => read('os', `${osName}.md`));
  for (const key of VALUE_KEYS) {
    const value = values?.[key];
    if (!value) throw new Error(`Missing value "${key}". Run "install" again or edit config.json.`);
    text = text.replaceAll(`{{${key}}}`, () => value);
  }
  const left = text.match(/\{\{\w+\}\}/);
  if (left) throw new Error(`Unresolved placeholder ${left[0]} in module template.`);
  return text;
}
