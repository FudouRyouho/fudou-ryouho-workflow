import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../../src/cli.js';

export const vals = ['--host', 'u@h', '--gh-user', 'gh', '--unison-remote', '/x/unison', '--hub-home', '/home/hubuser'];

/** A home and data folder of its own for one test. `run` returns the exit code; `text` what it printed. */
export function sandbox(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-sb-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const data = path.join(root, 'data');
  const out = [];
  const file = (name) => path.join(root, name);
  return {
    root, data, file,
    read: (name) => fs.readFileSync(file(name), 'utf8'),
    write(name, content) {
      fs.mkdirSync(path.dirname(file(name)), { recursive: true });
      fs.writeFileSync(file(name), content);
    },
    text: () => out.join('\n'),
    run(argv) {
      out.length = 0;
      return main(argv, {
        env: { FUDOU_RYOUHO_WORKFLOW_HOME: data }, home: root, platform: 'linux', log: (m) => out.push(m), interactive: false,
        ask: async () => { throw new Error('no prompt expected'); },
      });
    },
  };
}
