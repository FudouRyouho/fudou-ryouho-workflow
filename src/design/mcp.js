import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { cliVersion } from '../version.js';
import { designFolders } from './folders.js';
import { createInbox } from './inbox.js';

const INSTRUCTIONS = `Design canvas for HTML artboards under design/<slug>/. For any request for a UI design, mockup, screen, landing page or visual directions, or to show an existing design, follow the gentle-design skill when it is available. What the user sends from the canvas (comments, "Implement this", "Implement only this") waits in an inbox and does not reach you on its own. When the user asks you to apply or look at what they sent, call gentle_design_inbox until the inbox is empty, then act: a later message can edit an earlier one. For "Implement only one part", report its handoff as in_progress before any work; when the part does not exist, the user removed it from the canvas: skip it, say so, and do not ask about it.`;

// Names and parameters are the ones of the gentle-shell tools
// (extensions/gentle-design.ts), so texts written for those stay valid here.
export const DESIGN = {
  description: 'Drive the design canvas. Call list before designing: it reports the project\'s design sources, whether design/system.md is missing or older than them, the designs under design/, and whether the canvas runs. open shows a design on the local canvas (optional slug, default the most recent), or refreshes it after artboards were written or changed, and returns the URL. stop closes the canvas. implement returns the handoff instructions for one artboard (target <slug>/<artboard>) and records it as the design\'s chosen artboard. handoff reports progress on it, which the canvas shows live: status in_progress when you start, implemented when done, with previewUrl of the running app when there is one; with part it reports on that part alone and chooses nothing.',
  inputSchema: {
    action: z.enum(['list', 'open', 'stop', 'implement', 'handoff']),
    slug: z.string().optional().describe('Design slug for open (directory under design/); defaults to the most recent design'),
    target: z.string().optional().describe('Artboard for implement or handoff, as <slug>/<artboard>, such as login/01-split.html'),
    status: z.enum(['in_progress', 'implemented']).optional().describe('handoff only: in_progress when you start implementing, implemented when it is done'),
    note: z.string().max(1000).optional().describe('handoff only: a short note shown on the canvas'),
    previewUrl: z.string().max(2048).optional().describe('handoff only: the running app\'s loopback URL (http or https on localhost, 127.0.0.1 or [::1], any port), so the canvas can compare it with the artboard'),
    part: z.string().max(32).optional().describe('handoff only: the part id from an "Implement only one part" message; reports on that part alone, without choosing the artboard'),
  },
};

export const COMMENTS = {
  description: 'List the open canvas comments stored in design/<slug>/comments.json, or mark comments resolved once you have applied them, with a one-line note on what you changed (shown on the canvas next to the comment).',
  inputSchema: {
    action: z.enum(['list', 'resolve']).describe('list: open comments; resolve: mark comments resolved after applying them'),
    slug: z.string().optional().describe('Design slug (directory under design/); required for resolve'),
    file: z.string().optional().describe('Artboard file within the design, such as 01-calm.html (list only)'),
    ids: z.array(z.string()).max(500).optional().describe('Comment ids to resolve'),
    note: z.string().max(500).optional().describe('resolve only: one line on what you changed; shown next to the comment in the canvas'),
  },
};

const INBOX = {
  description: 'Read what the user sent from the design canvas, oldest message first, one per call. A message stays until you confirm its id in a later call, which also returns the next one. Call it when the user asks you to apply their comments or anything else they sent from the canvas.',
  inputSchema: {
    confirm: z.string().optional().describe('Id of the message you already received, to take it out of the inbox'),
  },
};

const text = (value) => ({ type: 'text', text: value });

// Loaded on first use, so the server starts without a build and finds it once
// it is made. Afterwards this process keeps the engine it loaded.
function engineLoader(build) {
  let loaded;
  return () => {
    const entry = path.join(build, 'lib', 'gentle-design.js');
    if (!loaded && !fs.existsSync(entry)) throw new Error('The design engine is not built. Ask the user to run "fudou-ryouho-workflow design build", then try again.');
    loaded ??= import(pathToFileURL(entry).href);
    return loaded;
  };
}

/** Serves the tools over stdio until the client leaves. The canvas belongs to this process. */
export async function serveDesign({ dir, cwd = process.cwd() }) {
  const load = engineLoader(designFolders(dir).contents.current);
  const inbox = createInbox();
  let canvas;
  const server = new McpServer({ name: 'fudou-design', version: cliVersion() }, { instructions: INSTRUCTIONS });

  // The server turns anything thrown here into an error result for the agent.
  server.registerTool('gentle_design', DESIGN, async (params) => {
    const engine = await load();
    canvas ??= engine.createDesignCanvas(inbox.deliver);
    const { texts } = await engine.runDesignTool(cwd, params, canvas);
    return { content: texts.map(text) };
  });
  server.registerTool('gentle_design_comments', COMMENTS, async (params) => {
    const engine = await load();
    return { content: [text((await engine.runDesignCommentsTool(cwd, params)).text)] };
  });
  server.registerTool('gentle_design_inbox', INBOX, ({ confirm }) => {
    const message = inbox.read(confirm);
    if (!message) return { content: [text('The inbox is empty.')] };
    const head = [
      'Message from the canvas.',
      // An agent that skips the last confirmation would otherwise do the work twice.
      message.repeated ? 'It was already given to you: if you handled it, only confirm it.' : '',
      message.left ? `${message.left} more waiting. To take this one out and read the next,` : 'This is the last one: confirm it too. To take it out,',
      `call gentle_design_inbox with confirm "${message.id}".`,
    ].filter(Boolean).join(' ');
    return { content: [text(head), ...message.content] };
  });

  const ended = new Promise((resolve) => {
    // The transport does not notice a client that closes stdin.
    process.stdin.once('end', resolve).once('close', resolve);
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, resolve);
  });
  await server.connect(new StdioServerTransport());
  await ended;
  await canvas?.stop();
  await server.close();
}
