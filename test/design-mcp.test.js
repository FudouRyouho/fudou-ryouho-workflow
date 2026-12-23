import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createInbox } from '../src/design/inbox.js';
import { sandbox } from './support/design-fixture.js';

const bin = fileURLToPath(new URL('../bin/fudou-ryouho-workflow.js', import.meta.url));

test('the inbox keeps a message until its id is confirmed', () => {
  const inbox = createInbox();
  assert.equal(inbox.read(), null);
  assert.deepEqual(inbox.deliver('first'), { queued: true });
  inbox.deliver([{ type: 'text', text: 'second' }, { type: 'image', data: 'AA==', mimeType: 'image/png' }]);

  const first = inbox.read();
  assert.deepEqual(first.content, [{ type: 'text', text: 'first' }]);
  assert.equal(first.left, 1);
  assert.equal(first.repeated, false);
  const again = { ...first, repeated: true };
  assert.deepEqual(inbox.read(), again, 'reading again loses nothing and says so');
  assert.deepEqual(inbox.read('unknown'), again, 'an id that is not the oldest drops nothing');

  const second = inbox.read(first.id);
  assert.notEqual(second.id, first.id);
  assert.equal(second.left, 0);
  assert.equal(second.content[1].type, 'image');
  assert.deepEqual(inbox.read(first.id), { ...second, repeated: true }, 'confirming twice drops one message');
  assert.equal(inbox.read(second.id), null);
});

// The real command over stdio, as an agent runs it, in the project directory.
async function connect(s) {
  const project = path.join(s.root, 'project');
  fs.mkdirSync(path.join(project, 'design', 'smoke'), { recursive: true });
  const client = new Client({ name: 'test', version: '1' });
  const errors = [];
  client.onerror = (error) => errors.push(error);
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [bin, 'design', 'mcp'], cwd: project, stderr: 'pipe',
    env: { ...process.env, FUDOU_RYOUHO_WORKFLOW_HOME: s.data, GENTLE_DESIGN_OPEN_BROWSER: '0' },
  }));
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  return { client, call, errors };
}
const text = (result) => result.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');

const check = (name, body) => test(name, async () => {
  const s = sandbox();
  let c;
  try {
    c = await connect(s);
    await body(s, c);
    assert.deepEqual(c.errors, [], 'only protocol messages reach stdout');
  } finally { await c?.client.close(); s.rm(); }
});

check('design mcp offers the upstream tools with their parameters, and the inbox', async (s, { client }) => {
  const { tools } = await client.listTools();
  const params = Object.fromEntries(tools.map((t) => [t.name, Object.keys(t.inputSchema.properties)]));
  assert.deepEqual(params, {
    gentle_design: ['action', 'slug', 'target', 'status', 'note', 'previewUrl', 'part'],
    gentle_design_comments: ['action', 'slug', 'file', 'ids', 'note'],
    gentle_design_inbox: ['confirm'],
  });
  for (const tool of tools) assert.doesNotMatch(tool.description, /codemode|\bPi\b|\/gentle:design/);
  assert.match(client.getInstructions(), /gentle_design_inbox/);
  assert.match(client.getInstructions(), /gentle-design skill/);
  assert.match(client.getInstructions(), /part does not exist/);
});

check('the tools ask for the build when it is missing, and work once it exists', async (s, { call }) => {
  const before = await call('gentle_design', { action: 'list' });
  assert.equal(before.isError, true);
  assert.match(text(before), /fudou-ryouho-workflow design build/);
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const after = await call('gentle_design', { action: 'list' });
  assert.equal(after.isError, undefined);
  assert.equal(text(after), 'list smoke', 'it reads design/ of the directory it was started in');
  assert.equal(text(await call('gentle_design_comments', { action: 'list' })), 'list');
});

check('canvas actions wait in the inbox, images included', async (s, { call }) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  assert.match(text(await call('gentle_design_inbox')), /empty/);
  await call('gentle_design', { action: 'open' });
  const url = fs.readFileSync(path.join(s.root, 'project', 'url.txt'), 'utf8');
  const post = async (body) => (await fetch(new URL('../../api/designs/smoke/implement', url), { method: 'POST', body: JSON.stringify(body) })).json();
  assert.equal((await post({})).queued, true);
  await post({ screenshot: {} });

  const first = await call('gentle_design_inbox');
  assert.match(text(first), /1 more/);
  const confirm = /confirm "([^"]+)"/.exec(text(first))[1];
  const again = text(await call('gentle_design_inbox'));
  assert.match(again, /already given to you/);
  assert.ok(again.includes(confirm));
  const second = await call('gentle_design_inbox', { confirm });
  assert.match(text(second), /last one: confirm it too/);
  assert.doesNotMatch(text(second), /already given to you/);
  assert.ok(second.content.some((c) => c.type === 'image' && c.mimeType === 'image/png'));
  assert.match(text(await call('gentle_design_inbox', { confirm: /confirm "([^"]+)"/.exec(text(second))[1] })), /empty/);
});

check('a wrong call is an error the agent sees, and the server goes on', async (s, { call }) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  assert.equal((await call('gentle_design', { action: 'explode' })).isError, true);
  assert.equal((await call('gentle_design', { action: 'handoff', slug: 'boom' })).isError, true);
  assert.match(text(await call('gentle_design', { action: 'handoff', slug: 'boom' })), /upstream refusal/);
  assert.equal(text(await call('gentle_design', { action: 'list' })), 'list smoke');
});

check('the canvas closes with the server', async (s, { client, call }) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  await call('gentle_design', { action: 'open' });
  const url = fs.readFileSync(path.join(s.root, 'project', 'url.txt'), 'utf8');
  assert.equal((await fetch(url)).status, 200);
  const { pid } = client.transport;
  await client.close();
  await assert.rejects(fetch(url));
  assert.throws(() => process.kill(pid, 0));
});

test('design mcp ends on its own when the client leaves', async () => {
  const s = sandbox();
  try {
    const child = spawn(process.execPath, [bin, 'design', 'mcp'], { cwd: s.root, stdio: ['pipe', 'ignore', 'inherit'], env: { ...process.env, FUDOU_RYOUHO_WORKFLOW_HOME: s.data } });
    child.stdin.end();
    assert.deepEqual(await once(child, 'exit'), [0, null]);
  } finally { s.rm(); }
});

test('design mcp takes no options', async () => {
  const s = sandbox();
  try {
    assert.equal(await s.run(['design', 'mcp', '--port']), 1);
    assert.match(s.text(), /Usage: fudou-ryouho-workflow design build\|mcp/);
  } finally { s.rm(); }
});
