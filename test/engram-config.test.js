import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw doctor '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'config.json');
  const config = { values: { host:'user@host', hubHome:'/home/user' }, targets:[] };
  fs.writeFileSync(file, JSON.stringify(config));
  const run = async (argv, answers = [], ui) => {
    const logs = [];
    const code = await main(argv, { home, env:{ FUDOU_RYOUHO_WORKFLOW_HOME:home, PATH:'' },
      log:s=>logs.push(s), ask:async()=>answers.shift(), interactive:!!ui, ui });
    return { code, text:logs.join('\n') };
  };
  return {home, file, config, run};
}

test('optional Engram settings stay outside markdown values', async t => {
  const {run,file}=fixture(t);
  for (const [key,val] of [['mode','remote'],['remoteBinary','/opt/engram'],['httpEndpoint','http://localhost:7437']]) {
    assert.equal((await run(['config','set','engram.'+key,val])).code,0);
    assert.equal((await run(['config','get','engram.'+key])).text,val);
  }
  assert.equal((await run(['config','set','engram.remoteBinary','/bad;echo'])).code,1);
  assert.equal((await run(['config','get','host'])).text,'user@host');
  assert.equal(JSON.parse(fs.readFileSync(file)).values.engram,undefined);
});

