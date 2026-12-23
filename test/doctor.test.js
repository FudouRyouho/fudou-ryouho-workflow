import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

// Stands in for PowerShell: the Windows user variable reads as unset.
const userUnset = () => ({ status: 0, stdout: '' });

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'frw doctor '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'config.json');
  const config = { values: { host:'user@host', hubHome:'/home/user' }, targets:[] };
  fs.writeFileSync(file, JSON.stringify(config));
  const run = async (argv, answers = [], ui, extra = {}) => {
    const logs = [];
    const code = await main(argv, { home, run: userUnset, env:{ FUDOU_RYOUHO_WORKFLOW_HOME:home, PATH:'' },
      log:s=>logs.push(s), ask:async()=>answers.shift(), interactive:!!ui, ui, ...extra });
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
  // Only the local-store guard is left to offer; choose nothing.
  const result = await run(['doctor', 'engram', '--fix'], ['']);
  assert.equal(result.code, 0, result.text);
  assert.match(result.text, /codex: skipped.*disabled/i);
  assert.match(result.text, /Cancelled/);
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
  // Both launchers are done; only the local-store guard is still offered.
  const done=(await run(fix,[''])).text;
  assert.match(done,/codex: ok[\s\S]*claude: ok[\s\S]*Cancelled/);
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
  const code=await main(['doctor','engram','--fix'],{home,run:userUnset,env:{FUDOU_RYOUHO_WORKFLOW_HOME:home,PATH:''},
    log:s=>log.push(s),ask: async question=>{
      if (question.startsWith('Repair (')) return 'claude';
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
  assert.match(text, /doctor engram --projects/);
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

function projectsFixture(t) {
  const fx = fixture(t);
  fx.config.engram = { mode: 'remote', remoteBinary: '/opt/engram', httpEndpoint: 'http://localhost:7437' };
  fs.writeFileSync(fx.file, JSON.stringify(fx.config));
  const folder = name => { const p = path.join(fx.home, name); fs.mkdirSync(p); return p; };
  const register = projects => fs.writeFileSync(path.join(fx.home, 'projects.json'), JSON.stringify({ roots: [], projects }));
  return { ...fx, folder, register };
}

test('doctor --projects reports every registered project and never repairs', async t => {
  const { home, folder, register, run } = projectsFixture(t);
  const asked = [];
  const seen = [];
  const identity = cwd => { seen.push(cwd); if (cwd.endsWith('loose')) throw new Error('no identity'); return 'study'; };
  register([
    { name: 'study', path: folder('study'), enabled: true },
    { name: 'loose', path: folder('loose'), enabled: true },
    { name: 'paused', path: folder('paused'), enabled: false },
    { name: 'gone', path: path.join(home, 'gone'), enabled: true },
  ]);
  const { code, text } = await run(['doctor', 'engram', '--projects'], [], undefined, { identity });
  assert.equal(code, 0, text);
  assert.match(text, /^Projects$/m);
  assert.match(text, /^ {2}study: ok — Engram project study$/m);
  assert.match(text, /^ {2}loose: issue — Not verified/m);
  assert.match(text, /^ {2}paused: skipped — Disabled$/m);
  assert.match(text, /^ {2}gone: issue — Path missing$/m);
  assert.equal(seen.some(cwd => cwd.endsWith('paused') || cwd.endsWith('gone')), false);
  assert.equal(asked.length, 0);
  assert.equal(fs.existsSync(path.join(home, 'backups')), false);
});

test('doctor --project checks one project by name or by path', async t => {
  const { folder, register, run } = projectsFixture(t);
  const study = folder('study');
  const other = folder('other');
  register([{ name: 'study', path: study, enabled: true }]);
  const seen = [];
  const identity = cwd => { seen.push(cwd); return 'verified'; };
  const byName = await run(['doctor', 'engram', '--project', 'study'], [], undefined, { identity });
  assert.match(byName.text, /^ {2}study: ok — Engram project verified$/m);
  const byPath = await run(['doctor', 'engram', '--project', other], [], undefined, { identity });
  assert.equal(byPath.code, 0, byPath.text);
  assert.deepEqual(seen, [study, other]);
  assert.equal(byPath.text.includes(other + ': ok'), true);
});

test('doctor project scopes reject unknown, disabled and mixed requests', async t => {
  const { folder, register, run } = projectsFixture(t);
  register([{ name: 'paused', path: folder('paused'), enabled: false }]);
  const identity = () => { throw new Error('must not run'); };
  const none = await run(['doctor', 'engram', '--projects'], [], undefined, { identity });
  assert.match(none.text, /^Projects$/m);
  assert.match(none.text, /paused: skipped — Disabled/);
  assert.match((await run(['doctor', 'engram', '--project', 'nope'], [], undefined, { identity })).text, /Project not registered/);
  assert.match((await run(['doctor', 'engram', '--project', 'paused'], [], undefined, { identity })).text, /disabled/i);
  for (const argv of [['--project'], ['--projects', '--fix'], ['--project', 'a', 'b'], ['--projects', '--remote']]) {
    const result = await run(['doctor', 'engram', ...argv], [], undefined, { identity });
    assert.equal(result.code, 1, argv.join(' '));
    assert.match(result.text, /Usage: doctor/);
  }
});

test('doctor --projects with an empty registry says so', async t => {
  const { run } = projectsFixture(t);
  const { code, text } = await run(['doctor', 'engram', '--projects'], [], undefined, { identity: () => 'x' });
  assert.equal(code, 0, text);
  assert.match(text, /No registered projects/);
});

test('doctor output is grouped: Global rows first, then Projects when a project scope is requested', async t => {
  const { folder, register, run } = projectsFixture(t);
  register([{ name: 'study', path: folder('study'), enabled: true }]);
  const identity = () => 'study';
  const lines = (await run(['doctor', 'engram', '--projects'], [], undefined, { identity })).text.split('\n');
  const global = lines.indexOf('Global');
  const projects = lines.indexOf('Projects');
  assert.ok(global >= 0 && projects > global, lines.join('|'));
  for (const tool of ['engram', 'jq', 'ssh']) {
    const at = lines.findIndex(l => l.startsWith('  ' + tool + ': '));
    assert.ok(at > global && at < projects, tool);
  }
  const agent = lines.findIndex(l => /^ {2}(codex|claude|pi): /.test(l));
  assert.ok(agent > global && agent < projects);
  const plain = (await run(['doctor'])).text.split('\n');
  assert.ok(plain.includes('Global'));
  assert.equal(plain.includes('Projects'), false);
});
