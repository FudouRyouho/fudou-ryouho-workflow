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

test('disabled Codex MCP is never offered for repair or backed up', async t => {
  const { home, file, config, run } = fixture(t);
  config.engram = { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://localhost:7437' };
  fs.writeFileSync(file, JSON.stringify(config));
  const target = path.join(home, '.codex/config.toml');
  fs.mkdirSync(path.dirname(target));
  const original = '[mcp_servers.engram]\nenabled = false\ncommand = "engram"\nargs = ["mcp"]\n';
  fs.writeFileSync(target, original);
  const answers = ['codex', 'yes'];
  const result = await run(['doctor', 'engram', '--fix'], answers);
  assert.equal(result.code, 0, result.text);
  assert.match(result.text, /codex: skipped.*disabled/i);
  assert.match(result.text, /No repairs available/);
  assert.equal(answers.length, 2);
  assert.equal(fs.readFileSync(target, 'utf8'), original);
  assert.equal(fs.existsSync(path.join(home, 'backups')), false);
});

test('selective repair, cancellation, no-op and restore', async t => {
  const {home,file,config,run}=fixture(t);
  assert.match((await run(['doctor'])).text,/not configured/i);
  config.engram={mode:'remote',remoteBinary:'/opt/engram',httpEndpoint:'http://localhost:7437'};
  fs.writeFileSync(file,JSON.stringify(config));
  const claude=path.join(home,'.claude.json'), codex=path.join(home,'.codex/config.toml');
  fs.mkdirSync(path.dirname(codex));
  const original='[mcp_servers.engram]\ncommand = "engram"\nargs = ["mcp"]\nenabled = true\n';
  fs.writeFileSync(codex,original);
  fs.writeFileSync(claude,'{"other":42}');
  const fix=['doctor','engram','--fix'];
  await run(fix,['codex','no']);
  assert.equal(fs.existsSync(path.join(home,'backups')),false);
  const result=await run(fix,['codex','yes']);
  assert.equal(result.code,0,result.text);
  assert.match(fs.readFileSync(codex,'utf8'),/engram-launcher/);
  assert.match(fs.readFileSync(codex,'utf8'),/enabled = true/);
  assert.equal(fs.readFileSync(claude,'utf8'),'{"other":42}');
  await run(fix,['claude','yes']);
  assert.equal(JSON.parse(fs.readFileSync(claude)).other,42);
  assert.match((await run(fix)).text,/no repairs/i);
  const snapshots=fs.readdirSync(path.join(home,'backups')).sort();
  assert.equal(snapshots.length,2);
  assert.equal((await run(['restore',snapshots[0]])).code,0);
  assert.equal(fs.readFileSync(codex,'utf8'),original);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),config);
});

test('menu keeps the doctor context and never remembers the selection', async t => {
  const {run,home,file,config}=fixture(t);
  config.engram={mode:'remote',remoteBinary:'/opt/engram',httpEndpoint:'http://localhost:7437'};
  fs.writeFileSync(file,JSON.stringify(config));
  fs.writeFileSync(path.join(home,'.claude.json'),'{}');
  const answers=['doctor','fix','back','exit'];
  const screens=[];
  const ui={intro(){},outro(){},show(){},select({message}){screens.push(message);return answers.shift();},
    multiselect:()=>['claude'],confirm:()=>true};
  await run([],[],ui);
  assert.equal(screens[1],screens[2]);
  assert.ok(JSON.parse(fs.readFileSync(path.join(home,'.claude.json'))).mcpServers.engram);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),config);
});

test('changed files invalidate the confirmed plan before any backup', async t => {
  const {home,file,config}=fixture(t);
  config.engram={mode:'remote',remoteBinary:'/opt/engram',httpEndpoint:'http://localhost:7437'};
  fs.writeFileSync(file,JSON.stringify(config));
  const target=path.join(home,'.claude.json');
  fs.writeFileSync(target,'{}');
  const log=[];
  const code=await main(['doctor','engram','--fix'],{home,env:{FUDOU_RYOUHO_WORKFLOW_HOME:home,PATH:''},
    log:s=>log.push(s),ask: async question=>{
      if (question.startsWith('Agents')) return 'claude';
      fs.writeFileSync(target,'{"external":true}');
      return 'yes';
    }});
  assert.equal(code,1);
  assert.match(log.at(-1),/changed/);
  assert.equal(fs.readFileSync(target,'utf8'),'{"external":true}');
  assert.ok(!fs.existsSync(path.join(home,'backups')));
});

test('doctor stays global: no repository identity, it points to project status', async t => {
  const { file, config, run } = fixture(t);
  config.engram = { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://localhost:7437' };
  fs.writeFileSync(file, JSON.stringify(config));
  const { code, text } = await run(['doctor', 'engram']);
  assert.equal(code, 0, text);
  assert.doesNotMatch(text, /^Project:/m);
  assert.match(text, /project status \[name\|path\] engram/);
  assert.match(text, /Session hook: unknown/);
  assert.match(text, /Remote checks: skipped/);
});

test('unconfigured or off Engram says what is missing and how to set it', async t => {
  const { file, config, run } = fixture(t);
  const bin = 'fudou-ryouho-workflow config set';

  const none = await run(['doctor', 'engram']);
  assert.equal(none.code, 0, none.text);
  assert.match(none.text, /^Engram: not configured \(checks skipped\)\./m);
  assert.ok(none.text.includes(bin + ' engram.remoteBinary <'), none.text);
  assert.ok(none.text.includes(bin + ' engram.httpEndpoint <'), none.text);
  assert.ok(none.text.includes(bin + ' engram.mode remote'), none.text);

  config.engram = { remoteBinary: '/opt/engram', httpEndpoint: 'http://127.0.0.1:7437' };
  fs.writeFileSync(file, JSON.stringify(config));
  const partial = await run(['doctor', 'engram']);
  assert.match(partial.text, /not configured/);
  assert.ok(partial.text.includes(bin + ' engram.mode remote'), partial.text);
  assert.equal(partial.text.includes('engram.remoteBinary'), false);
  assert.equal(partial.text.includes('engram.httpEndpoint'), false);

  config.engram.mode = 'off';
  fs.writeFileSync(file, JSON.stringify(config));
  const off = await run(['doctor', 'engram']);
  assert.equal(off.code, 0, off.text);
  assert.match(off.text, /^Engram: off \(checks skipped\)\./m);
  assert.ok(off.text.includes(bin + ' engram.mode remote'), off.text);
});
