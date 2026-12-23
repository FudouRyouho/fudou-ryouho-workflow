// Exact text replacements applied to the build output, never to the clone:
// { id, file, find, replace, reason }. `find` must occur exactly once.
//
// Upstream texts are written for Pi: its commands, and a session that starts
// working as soon as the canvas sends something. Here a message waits until
// the user asks the agent to read it, and these patches say so. Texts for
// states that cannot happen here (a message taken at once) stay as they are.
const LIB = 'lib/gentle-design.ts';
const CANVAS = 'assets/design-canvas/';
const SPANISH = CANVAS + 'canvas-i18n-es.js';
const SKILL = 'skills/design/SKILL.md';

const noCommand = 'The /gentle:design commands exist only in Pi.';
const waits = 'The message waits in the inbox until the user asks for it.';
const notPi = 'The session is not a Pi one.';

export const PATCHES = [
  { id: 'usage', file: LIB, reason: noCommand,
    find: '"Usage: /gentle:design <brief>"', replace: '"To create one, follow the gentle-design skill with the user\'s brief."' },
  { id: 'usage-implement', file: LIB, reason: noCommand,
    find: 'Usage: /gentle:design implement <slug>/<artboard>.', replace: 'The target is <slug>/<artboard>.' },

  { id: 'system-note', file: CANVAS + 'canvas-boards.js', reason: noCommand,
    find: 'and run /gentle:design sync.', replace: 'and ask the agent to sync the design system.' },
  { id: 'system-note-es', file: SPANISH, reason: noCommand,
    find: 'y ejecuta /gentle:design sync.', replace: 'y pídele al agente que sincronice el sistema de diseño.' },
  { id: 'no-designs', file: CANVAS + 'canvas-boards.js', reason: noCommand,
    find: 'Run /gentle:design with a brief to create one.', replace: 'Ask the agent for one.' },
  { id: 'no-designs-es', file: SPANISH, reason: noCommand,
    find: 'Ejecuta /gentle:design con una petición para crear uno.', replace: 'Pídele uno al agente.' },

  { id: 'implement-queued', file: CANVAS + 'canvas-boards.js', reason: waits,
    find: '`Queued: the session will implement ${title} after its current task.`',
    replace: '`${title} is waiting for the agent: ask it to apply what you sent.`' },
  { id: 'implement-queued-es', file: SPANISH, reason: waits,
    find: '`En cola: la sesión implementará ${title} cuando termine su tarea actual.`',
    replace: '`${title} espera al agente: pídele que aplique lo que enviaste.`' },
  { id: 'part-queued', file: CANVAS + 'canvas-parts.js', reason: waits,
    find: '`Queued: the session will build only this part of ${title} after its current task.`',
    replace: '`This part of ${title} is waiting for the agent: ask it to apply what you sent.`' },
  { id: 'part-queued-es', file: SPANISH, reason: waits,
    find: '`En cola: la sesión construirá solo esta parte de ${title} cuando termine su tarea actual.`',
    replace: '`Esta parte de ${title} espera al agente: pídele que aplique lo que enviaste.`' },
  // Shown beside the buttons of a small box: as short as the original.
  { id: 'comment-sent', file: CANVAS + 'canvas-popover.js', reason: waits,
    find: 'sent: "Sent to the session"', replace: 'sent: "Waiting for the agent"' },
  { id: 'comment-sent-es', file: SPANISH, reason: waits,
    find: 'sent: "Enviado a la sesión"', replace: 'sent: "En espera del agente"' },
  { id: 'comments-sent', file: CANVAS + 'canvas-comments.js', reason: waits,
    find: '`Sent ${count} comment${count === 1 ? "" : "s"} to the session`',
    replace: '`Sent ${count} comment${count === 1 ? "" : "s"}. Ask the agent to apply what you sent`' },
  { id: 'comments-sent-es', file: SPANISH, reason: waits,
    find: '(count === 1 ? `Se envió ${count} comentario a la sesión` : `Se enviaron ${count} comentarios a la sesión`)',
    replace: '(count === 1 ? `Se envió ${count} comentario. Pídele al agente que lo aplique` : `Se enviaron ${count} comentarios. Pídele al agente que los aplique`)' },

  { id: 'part-offline', file: CANVAS + 'canvas-parts.js', reason: notPi,
    find: 'The canvas is not connected to a Pi session; open it with /gentle:design open',
    replace: 'The canvas is not connected to an agent; ask the agent to open it again' },
  { id: 'part-offline-es', file: SPANISH, reason: notPi,
    find: 'El canvas no está conectado a una sesión de Pi; ábrelo con /gentle:design open',
    replace: 'El canvas no está conectado a un agente; pídele al agente que lo abra de nuevo' },
  { id: 'part-unavailable', file: CANVAS + 'canvas-parts.js', reason: notPi,
    find: 'the canvas is not connected to a Pi session; open it with /gentle:design open.',
    replace: 'the canvas is not connected to an agent; ask the agent to open it again.' },
  { id: 'part-unavailable-es', file: SPANISH, reason: notPi,
    find: 'el canvas no está conectado a una sesión de Pi; ábrelo con /gentle:design open.',
    replace: 'el canvas no está conectado a un agente; pídele al agente que lo abra de nuevo.' },

  { id: 'skill-trigger', file: SKILL, reason: 'The agent has to find the skill for designs that already exist too.',
    find: 'try a different approach, design system sync.', replace: 'try a different approach, design system sync, open or show an existing design on the canvas, apply canvas comments.' },
  { id: 'skill-tools', file: SKILL, reason: noCommand + ' Neither does codemode.',
    find: 'The `/gentle:design` commands are optional shortcuts: every action also works from a plain request, through this skill and the `gentle_design` tool. When `gentle_design` or `gentle_design_comments` is not declared, call it from `codemode` as `tools.gentle_design({...})` or `tools.gentle_design_comments({...})` with the same arguments.',
    replace: 'Every action works from a plain request, through this skill and three tools of the `design` MCP server: `gentle_design`, `gentle_design_comments` and `gentle_design_inbox`. Load them first when they are deferred. When they do not exist, say that `fudou-ryouho-workflow design install` registers them and that the agent must be restarted.' },
  { id: 'skill-existing-design', file: SKILL, reason: 'How to start from a design made elsewhere; upstream does not cover it.',
    find: '| A message carries design comments, or the user asks to apply them | Follow "Canvas comments" below |',
    replace: `| The user has a finished design to show | With \`design/<slug>/design.json\`, call \`gentle_design\` with \`action: "open"\` and the slug. HTML kept anywhere else: copy it with its local assets to a new \`design/<slug>/\`, leave the originals untouched, write its \`design.json\`, then open it; name anything it loads from another origin, because the canvas blocks it |
| The user asks to apply or read what they sent from the canvas | Follow "Canvas inbox" below |
| The user asks to apply the open comments | Follow "Canvas inbox", then "Canvas comments" below |` },
  { id: 'skill-sync', file: SKILL, reason: noCommand,
    find: '| `/gentle:design sync`, or the user asks', replace: '| The user asks' },
  { id: 'skill-inbox', file: SKILL, reason: waits,
    find: '## Canvas comments\n\nCanvas comments live in `design/<slug>/comments.json` and also arrive as messages naming each id.',
    replace: `## Canvas inbox

What the user sends from the canvas does not reach you on its own: it waits in an inbox. Read it when the user asks, never act on it before.

1. Call \`gentle_design_inbox\`, then call it again with \`confirm\` set to the id it gave, until it answers that the inbox is empty. The last message needs its confirmation too.
2. Act only after reading them all: a later message can edit an earlier comment.
3. For "Implement only one part", report \`action: "handoff"\` with \`part\` and \`status: "in_progress"\` before any work. When that report says the part does not exist, the user removed it: skip it and say so.
4. An empty inbox does not mean there is no work: the inbox ends with the session. Comments stay in their file, so list the open ones, and \`gentle_design\` with \`action: "list"\` names handoffs not finished yet.

## Canvas comments

Canvas comments live in \`design/<slug>/comments.json\`; the ones sent also wait in the inbox, as messages naming each id.` },
  { id: 'skill-output', file: SKILL, reason: noCommand,
    find: 'or mention that `/gentle:design open <slug>` shows the canvas when you did not open it', replace: 'or offer to open the canvas when you did not' },
];
