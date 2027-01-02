import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { main } from '../../src/cli.js';

// A small stand-in for gentle-shell: the same entry point, layout and routes.
export const ENGINE = `import { join } from "node:path";
import { readdirSync, writeFileSync } from "node:fs";
import { start, type Deliver } from "./server.ts";
import type { Missing } from "never-installed";

export type Params = { action: string; slug?: string };
export const LABEL: string = "original label";
let comments: Array<{ id: string }> = [];

export function createDesignCanvas(deliver: Deliver, deps: { openBrowser?: (url: string) => Promise<unknown> } = {}) {
	let server: Awaited<ReturnType<typeof start>> | undefined;
	return {
		async open() {
			server ??= await start(deliver, (id: string) => { comments.push({ id }); });
			await deps.openBrowser?.(server.url);
			return server.url;
		},
		async stop() { const was = server; server = undefined; await was?.close(); return Boolean(was); },
	};
}
export async function runDesignTool(cwd: string, params: Params, canvas: ReturnType<typeof createDesignCanvas>) {
	if (params.slug === "boom") throw new Error("upstream refusal");
	if (params.action === "open") {
		const url = await canvas.open();
		writeFileSync(join(cwd, "url.txt"), url);
		return { texts: ["open"], details: { url } };
	}
	if (params.action === "stop") return { texts: ["stop"], details: { stopped: await canvas.stop() } };
	return { texts: [params.action + " " + readdirSync(join(cwd, "design")).join()], details: {} };
}
export async function runDesignCommentsTool(_cwd: string, params: Params & { ids?: string[] }) {
	if (params.action === "list") return { text: "list", details: { comments } };
	comments = comments.filter((comment) => !params.ids?.includes(comment.id));
	return { text: "resolve", details: { resolved: params.ids } };
}
`;

export const SERVER = `import { createServer } from "node:http";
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
  'skills/design/SKILL.md': '---\nname: gentle-design\n---\n\nDesign from the terminal.\n',
  'skills/gentle-ui-design/SKILL.md': '---\nname: gentle-ui-design\n---\n\nUsable interfaces.\n',
  'skills/gentle-ui-design/references/motion.md': '# Motion\n',
  'skills/other/SKILL.md': 'not ours\n',
  'assets/design-canvas/index.html': '<!doctype html><script src="canvas.js"></script>\n',
  'assets/design-canvas/canvas.js': 'export const label = "canvas";\n',
};

const git = (cwd, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@t', '-C', cwd, ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// `name` is the folder of the module in the data directory.
export function sandbox(changes = {}, { files = FILES, name = 'design', io: defaults = (pin) => ({ designPin: pin, designPatches: [] }) } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-design-'));
  const upstream = path.join(root, 'upstream');
  fs.mkdirSync(upstream);
  git(upstream, 'init', '-q');
  const release = (tag, files) => {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(upstream, name);
      if (content === null) { fs.rmSync(file, { force: true }); continue; }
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
  const pin = release('v1.0.0', { ...files, ...changes });
  const run = (args, io = {}) => main(args, {
    env: { FUDOU_RYOUHO_WORKFLOW_HOME: data }, home: root, interactive: false, log: (m) => out.push(m),
    ask: async () => { throw new Error('no prompt expected'); }, ...defaults(pin), ...io,
  });
  const built = (...parts) => path.join(data, name, 'current', ...parts);
  return { root, upstream, data, out, pin, release, run, built, text: () => out.join('\n'), rm: () => fs.rmSync(root, { recursive: true, force: true }) };
}

// Drives the real menu: each prompt takes the next answer, null is Esc.
export function menuOf(s) {
  return async (answers, io = {}) => {
    const queue = [...answers];
    const prompts = [];
    const shown = [];
    const next = async (options) => {
      prompts.push(options);
      assert.ok(queue.length, 'unexpected prompt: ' + options.message);
      return queue.shift();
    };
    const ui = { intro() {}, outro() {}, select: next, confirm: next, text: next, show: (title, text, isError) => shown.push({ title, text, isError }) };
    assert.equal(await s.run([], { interactive: true, ui, fetchLatest: async () => 'v1.0.0', ...io }), 0);
    assert.equal(queue.length, 0, 'unused answers: ' + queue.join());
    const confirms = prompts.filter((prompt) => 'initialValue' in prompt);
    assert.ok(confirms.every((prompt) => prompt.initialValue === false), 'every question defaults to No');
    return { prompts, shown, confirms, text: shown.map((row) => row.text).join('\n') };
  };
}
