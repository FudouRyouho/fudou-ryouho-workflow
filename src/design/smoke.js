import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SLUG = 'smoke';
const FILE = '01-smoke.html';
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function step(name, action) {
  try {
    return await action();
  } catch (error) {
    throw new Error(`The smoke test failed at "${name}": ${error.message}. The previous build, if any, is still in use.`);
  }
}

function writeProject(cwd) {
  const design = path.join(cwd, 'design', SLUG);
  fs.mkdirSync(design, { recursive: true });
  fs.writeFileSync(path.join(design, FILE), '<!doctype html><html lang="en"><title>Smoke</title><h1>Smoke</h1></html>\n');
  fs.writeFileSync(path.join(design, 'design.json'), JSON.stringify({
    title: 'Smoke', brief: 'Smoke test', artboards: [{ file: FILE, title: 'Smoke', tradeoff: 'None', width: 800, height: 600 }],
  }));
}

/**
 * Uses a build the way the MCP server will: both tools, the canvas page with
 * its assets, and every route that hands a message to the agent. What needs a
 * browser is not covered here.
 */
export async function smokeTest(build) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-design-smoke-'));
  const received = [];
  let canvas;
  try {
    writeProject(cwd);
    const engine = await step('load', () => import(pathToFileURL(path.join(build, 'lib', 'gentle-design.js')).href));
    canvas = await step('create canvas', () => engine.createDesignCanvas(
      (message) => { received.push(message); return { queued: true }; },
      { openBrowser: async () => ({ opened: true }), env: {} },
    ));
    const design = (params) => step('gentle_design ' + params.action, () => engine.runDesignTool(cwd, params, canvas));
    const comments = (params) => step('gentle_design_comments ' + params.action, () => engine.runDesignCommentsTool(cwd, params));

    const listed = await design({ action: 'list' });
    await step('list', () => expect(listed.texts.join('\n').includes(SLUG), 'the design is not listed'));
    const { details } = await design({ action: 'open', slug: SLUG });
    const page = new URL(details.url);
    const base = new URL('../../', page);

    const request = (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(10000) });
    const served = async (name, url) => step(name, async () => {
      const response = await request(url);
      await response.arrayBuffer();
      expect(response.ok, 'HTTP ' + response.status);
    });
    await served('canvas page', page);
    for (const asset of fs.readdirSync(path.join(build, 'assets', 'design-canvas'))) {
      // The page template; the canvas page is made from it.
      if (asset !== 'index.html') await served('asset ' + asset, new URL('assets/' + asset, base));
    }

    const post = async (name, route, body, delivers = true) => step(name, async () => {
      const before = received.length;
      const response = await request(new URL('api/' + route, base), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: page.origin }, body: JSON.stringify(body),
      });
      const text = await response.text();
      expect(response.ok, `HTTP ${response.status} ${text}`);
      expect(received.length - before === (delivers ? 1 : 0), `${received.length - before} messages were delivered`);
      return received.at(-1);
    });
    const comment = { slug: SLUG, file: FILE, selector: 'h1' };
    await post('send a comment', 'comments', { ...comment, comment: 'one' });
    const shot = await post('send a screenshot', 'comments', { ...comment, comment: 'two', screenshot: { mimeType: 'image/png', data: PIXEL } });
    await step('send a screenshot', () => expect(Array.isArray(shot) && shot.some((part) => part.type === 'image'), 'the image did not arrive'));
    await post('collect a comment', 'comments', { ...comment, comment: 'three', mode: 'collect' }, false);
    const designs = `designs/${SLUG}/`;
    await post('send all comments', designs + 'comments/send-all', {});
    await post('implement', designs + 'implement', { file: FILE });
    await post('implement a part', designs + 'implement-part', { file: FILE, selector: 'h1' });
    await post('variant', designs + 'variant', { file: FILE, instruction: 'bolder' });

    const open = (await comments({ action: 'list', slug: SLUG })).details.comments;
    await step('list comments', () => expect(open.length === 3, `${open.length} open comments instead of 3`));
    await comments({ action: 'resolve', slug: SLUG, ids: open.map((c) => c.id), note: 'done' });
    const left = (await comments({ action: 'list', slug: SLUG })).details.comments;
    await step('resolve comments', () => expect(left.length === 0, `${left.length} comments are still open`));

    const target = `${SLUG}/${FILE}`;
    await design({ action: 'implement', target });
    await design({ action: 'handoff', target, status: 'in_progress' });
    await design({ action: 'handoff', target, status: 'implemented', previewUrl: 'http://localhost:3000/' });
    await design({ action: 'stop' });
    await step('stop', async () => {
      const answered = await request(page).then(() => true, () => false);
      expect(!answered, 'the canvas still answers');
    });
  } finally {
    try { await canvas?.stop(); } catch { /* The first failure is the one to report. */ }
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
