import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveIdentity, remoteArgs, probeRemote } from '../src/engram-launcher.js';

test('identity resolution uses verified hook project, not directory basename', () => {
  const project = resolveIdentity('/repo/name', {}, () => ({ status: 0, stdout: JSON.stringify({ project: 'verified', project_source: 'git_remote' }) }));
  assert.equal(project, 'verified');
});
test('remote arguments validate host and binary', () => {
  const args = remoteArgs({ values: { host: 'server', hubHome: '/home/server' }, engram: { remoteBinary: '/opt/engram' } }, 'project');
  assert.ok(args.at(-1).includes('/opt/engram'));
  assert.throws(() => remoteArgs({ values: { host: '-bad', hubHome: '/home/server' }, engram: { remoteBinary: '/opt/engram' } }, 'project'));
});
test('probe returns only a matching MCP identity', async () => {
  const p = await probeRemote({ values: { host: 'server', hubHome: '/home/server' }, engram: { remoteBinary: '/opt/engram' } }, '/repo', {}, () => ({ status: 0, stdout: JSON.stringify({ project: 'verified', project_source: 'git_remote' }) }), async () => 'verified');
  assert.equal(p, 'verified');
});

test('unverified sources and missing keys fail closed', () => {
  for (const data of [{project_source:'git_remote'}, {project:'x',project_source:'dir_basename'}]) {
    assert.throws(()=>resolveIdentity('/repo',{},()=>({status:0,stdout:JSON.stringify(data)})));
  }
});

test('MCP probe initializes before requesting only the current project', async () => {
  const { readProject } = await import('../src/engram-launcher.js');
  const { PassThrough } = await import('node:stream');
  const child = Object.assign(new PassThrough(), {stdin:new PassThrough(),stdout:new PassThrough(),kill(){}});
  const sent = [];
  child.stdin.on('data', chunk => sent.push(JSON.parse(chunk)));
  const result = readProject([], '/repo', {}, () => child);
  child.stdout.write('{"id":1,"result":{"protocolVersion":"2024-11-05"}}\n');
  const text = JSON.stringify({project:'demo',project_source:'process_override'});
  child.stdout.write(JSON.stringify({id:2,result:{content:[{text}]}})+'\n');
  assert.equal(await result,'demo');
  assert.deepEqual(sent.map(x=>x.method),['initialize','notifications/initialized','tools/call']);
  assert.equal(sent[2].params.name,'mem_current_project');
});
