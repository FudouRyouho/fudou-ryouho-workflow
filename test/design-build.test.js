import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { main } from '../src/cli.js';
import { PIN } from '../src/design/upstream.js';

// A small stand-in for gentle-shell: the same entry point, layout and routes.
const ENGINE = `import { join } from "node:path";
import { readdirSync } from "node:fs";
import { start, type Deliver } from "./server.ts";
import type { Missing } from "never-installed";

export type Params = { action: string; slug?: string };
export const LABEL: string = "original label";
let comments: Array<{ id: string }> = [];

export function createDesignCanvas(deliver: Deliver, deps: { openBrowser: (url: string) => Promise<unknown> }) {
	let server: Awaited<ReturnType<typeof start>> | undefined;
	return {
		async open() {
			server ??= await start(deliver, (id: string) => { comments.push({ id }); });
			await deps.openBrowser(server.url);
			return server.url;
		},
		async stop() { const was = server; server = undefined; await was?.close(); return Boolean(was); },
	};
}
export async function runDesignTool(cwd: string, params: Params, canvas: ReturnType<typeof createDesignCanvas>) {
	if (params.action === "open") return { texts: ["open"], details: { url: await canvas.open() } };
	if (params.action === "stop") return { texts: ["stop"], details: { stopped: await canvas.stop() } };
	return { texts: [params.action + " " + readdirSync(join(cwd, "design")).join()], details: {} };
}
export async function runDesignCommentsTool(_cwd: string, params: Params & { ids?: string[] }) {
	if (params.action === "list") return { text: "list", details: { comments } };
	comments = comments.filter((comment) => !params.ids?.includes(comment.id));
	return { text: "resolve", details: { resolved: params.ids } };
}
`;

const SERVER = `import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
export type Deliver = (message: unknown) => { queued: boolean };
const ASSETS = fileURLToPath(new URL("../assets/design-canvas/", import.meta.url));

export async function start(deliver: Deliver, add: (id: string) => void) {
	const server = createServer(async (req, res) => {
		const route = req.url!.replace(/^\\/token\\//, "");
		const send = (code: number, body: unknown) => { res.writeHead(code).end(typeof body === "string" ? body : JSON.stringify(body)); };
		if (route === "d/smoke/") return send(200, readFileSync(ASSETS + "index.html", "utf8"));
		if (route.startsWith("assets/")) return send(200, readFileSync(ASSETS + route.slice(7), "utf8"));
		let text = "";
		for await (const chunk of req) text += chunk;
		const body = JSON.parse(text);
		if (route === "api/comments") add("c" + body.comment);
		if (body.mode === "collect") return send(201, { ok: true });
		/* DELIVER */
		send(202, { ok: true, ...deliver(body.screenshot ? [{ type: "text", text: "t" }, { type: "image", data: "", mimeType: "image/png" }] : "text") });
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as { port: number };
	return { url: "http://127.0.0.1:" + port + "/token/d/smoke/", close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }) };
}
`;

const FILES = {
  LICENSE: 'MIT License\n',
  'lib/gentle-design.ts': ENGINE,
  'lib/server.ts': SERVER,
  'lib/unrelated.ts': 'export const unrelated: number = 1;\n',
  'assets/design-canvas/index.html': '<!doctype html><script src="canvas.js"></script>\n',
  'assets/design-canvas/canvas.js': 'export const label = "canvas";\n',
};

const git = (cwd, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@t', '-C', cwd, ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function sandbox(changes = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-design-'));
  const upstream = path.join(root, 'upstream');
  fs.mkdirSync(upstream);
  git(upstream, 'init', '-q');
  const release = (tag, files) => {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(upstream, name);
      if (content === null) { fs.rmSync(file); continue; }
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
    git(upstream, 'add', '-A');
    git(upstream, 'commit', '-q', '--allow-empty', '-m', tag);
    git(upstream, 'tag', '-a', tag, '-m', tag);
    return { url: pathToFileURL(upstream).href, tag, commit: git(upstream, 'rev-parse', 'HEAD') };
  };
  const data = path.join(root, 'data');
  const out = [];
  const pin = release('v1.0.0', { ...FILES, ...changes });
  const run = (args, io = {}) => main(args, {
    env: { FUDOU_RYOUHO_WORKFLOW_HOME: data }, home: root, interactive: false, log: (m) => out.push(m),
    ask: async () => { throw new Error('no prompt expected'); }, designPin: pin, designPatches: [], ...io,
  });
  const built = (...parts) => path.join(data, 'design', 'current', ...parts);
  return { root, upstream, data, out, pin, release, run, built, text: () => out.join('\n'), rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const check = (name, changes, body) => test(name, async () => {
  const s = sandbox(changes);
  try { await body(s); } finally { s.rm(); }
});
const leftovers = (s) => fs.readdirSync(path.join(s.data, 'design')).filter((name) => !['source.git', 'current'].includes(name));

check('design build makes a runnable copy of the pinned engine', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  assert.ok(s.text().includes('v1.0.0'));
  assert.ok(s.text().includes(s.built()));
  const files = fs.readdirSync(s.built(), { recursive: true }).map((f) => f.replaceAll('\\', '/')).sort();
  assert.deepEqual(files, ['LICENSE', 'assets', 'assets/design-canvas', 'assets/design-canvas/canvas.js', 'assets/design-canvas/index.html',
    'build.json', 'lib', 'lib/gentle-design.js', 'lib/server.js', 'package.json']);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.built('build.json'), 'utf8')), { tag: 'v1.0.0', commit: s.pin.commit, patches: [] });
  assert.equal((await import(pathToFileURL(s.built('lib', 'gentle-design.js')))).LABEL, 'original label');
  assert.deepEqual(leftovers(s), []);
});

check('design build works again without the network once the pin is fetched', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  fs.renameSync(s.upstream, s.upstream + '-gone');
  assert.equal(await s.run(['design', 'build']), 0, s.text());
});

check('design build fetches again when the pin moves', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const next = s.release('v2.0.0', { 'lib/gentle-design.ts': ENGINE.replace('original label', 'second label') });
  assert.equal(await s.run(['design', 'build'], { designPin: next }), 0, s.text());
  assert.match(fs.readFileSync(s.built('lib', 'gentle-design.js'), 'utf8'), /second label/);
});

check('design build refuses a tag that does not resolve to the pinned commit', {}, async (s) => {
  const moved = { ...s.pin, commit: '0'.repeat(40) };
  assert.equal(await s.run(['design', 'build'], { designPin: moved }), 1);
  assert.match(s.text(), /v1\.0\.0 .*points to .*, not to the pinned 0{40}/);
  assert.ok(!fs.existsSync(s.built()));
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'design')), []);
});

for (const [name, line, specifier] of [
  ['a package', 'import { x } from "left-pad";', 'left-pad'],
  ['a package imported for its effects', 'import "left-pad";', 'left-pad'],
  ['a package imported on demand', 'export const load = () => import("left-pad");', 'left-pad'],
  ['a file outside the repository', 'export * from "../../other.ts";', '../../other.ts'],
  ['a missing file', 'export { y } from "./gone.ts";', 'gone.ts'],
]) {
  check('design build fails on an import of ' + name, { 'lib/server.ts': line + '\n' + SERVER }, async (s) => {
    assert.equal(await s.run(['design', 'build']), 1);
    assert.ok(s.text().includes(specifier), s.text());
    assert.ok(s.text().includes('lib/server.ts'), s.text());
    assert.ok(!fs.existsSync(s.built()));
  });
}

const patch = (over) => ({ id: 'label', file: 'lib/gentle-design.ts', find: 'original label', replace: 'patched $& label', reason: 'test', ...over });

check('patches change the build output and never the source', {}, async (s) => {
  const asset = patch({ id: 'asset', file: 'assets/design-canvas/canvas.js', find: '"canvas"', replace: '"here"' });
  assert.equal(await s.run(['design', 'build'], { designPatches: [patch(), asset] }), 0, s.text());
  assert.match(fs.readFileSync(s.built('lib', 'gentle-design.js'), 'utf8'), /"patched \$& label"/);
  assert.match(fs.readFileSync(s.built('assets', 'design-canvas', 'canvas.js'), 'utf8'), /"here"/);
  assert.deepEqual(JSON.parse(fs.readFileSync(s.built('build.json'), 'utf8')).patches, ['label', 'asset']);
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  assert.match(fs.readFileSync(s.built('lib', 'gentle-design.js'), 'utf8'), /original label/);
});

for (const [name, over, found] of [
  ['matches nothing', { find: 'no such text' }, /"label".*found 0 times/],
  ['matches more than once', { find: 'comments' }, /"label".*found \d+ times/],
  ['names a file outside the build', { file: 'lib/unrelated.ts' }, /"label".*lib\/unrelated\.ts/],
]) {
  check('design build fails and names a patch that ' + name, {}, async (s) => {
    assert.equal(await s.run(['design', 'build'], { designPatches: [patch(over)] }), 1);
    assert.match(s.text(), found);
    assert.ok(!fs.existsSync(s.built()));
  });
}

check('a build that fails its smoke test leaves the previous one in use', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const before = fs.readFileSync(s.built('build.json'), 'utf8');
  const broken = s.release('v2.0.0', { 'lib/server.ts': SERVER.replace('/* DELIVER */', 'if (route.endsWith("/variant")) return send(202, { ok: true, queued: true });') });
  assert.equal(await s.run(['design', 'build'], { designPin: broken }), 1);
  assert.match(s.text(), /smoke test.*variant/i);
  assert.equal(fs.readFileSync(s.built('build.json'), 'utf8'), before);
  assert.deepEqual(leftovers(s), []);
});

check('the smoke test catches an asset the canvas does not serve', { 'lib/server.ts': SERVER.replace('/* DELIVER */', '').replace('if (route.startsWith("assets/"))', 'if (route === "assets/canvas.js") return send(404, "no");\n\t\tif (route.startsWith("assets/"))') }, async (s) => {
  assert.equal(await s.run(['design', 'build']), 1);
  assert.match(s.text(), /smoke test.*canvas\.js/i);
});

check('design build says which Node it needs when types cannot be stripped', {}, async (s) => {
  assert.equal(await s.run(['design', 'build'], { stripTypes: null }), 1);
  assert.match(s.text(), /Node 22\.13 or later/);
  assert.ok(!fs.existsSync(s.data));
});

check('design refuses anything but build', {}, async (s) => {
  for (const args of [['design'], ['design', 'nope'], ['design', 'build', '--force']]) {
    s.out.length = 0;
    assert.equal(await s.run(args), 1);
    assert.match(s.text(), /Usage: fudou-ryouho-workflow design build/);
  }
  assert.ok(!fs.existsSync(s.data));
});

check('uninstall --purge also deletes the design engine', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const args = ['uninstall', '--file', path.join(s.root, 'rules.md'), '--purge'];
  assert.equal(await s.run([...args, '--dry-run']), 0, s.text());
  assert.ok(fs.existsSync(s.built()));
  assert.equal(await s.run(args), 0, s.text());
  assert.ok(!fs.existsSync(s.data));
});

check('uninstall --purge keeps files it does not know next to the design engine', {}, async (s) => {
  assert.equal(await s.run(['design', 'build']), 0, s.text());
  const mine = path.join(s.data, 'design', 'mine.html');
  fs.writeFileSync(mine, 'keep');
  assert.equal(await s.run(['uninstall', '--file', path.join(s.root, 'rules.md'), '--purge']), 0, s.text());
  assert.deepEqual(fs.readdirSync(path.join(s.data, 'design')), ['mine.html']);
});

test('the pin names a tag and a full commit', () => {
  assert.match(PIN.tag, /^v\d+\.\d+\.\d+$/);
  assert.match(PIN.commit, /^[0-9a-f]{40}$/);
});

// Network: clones the real gentle-shell. Run it when the pin or a patch changes.
test('design build works with the pinned gentle-shell', { skip: !process.env.FRW_DESIGN_UPSTREAM && 'set FRW_DESIGN_UPSTREAM=1' }, async () => {
  const s = sandbox();
  try { assert.equal(await s.run(['design', 'build'], { designPin: undefined, designPatches: undefined }), 0, s.text()); } finally { s.rm(); }
});
