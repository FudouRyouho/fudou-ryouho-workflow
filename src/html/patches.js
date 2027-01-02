// Exact text replacements applied to the copy of the skill, never to the
// clone. `find` must occur exactly once; {{copy}} is the folder of the copy.
//
// Upstream expects the agent to work from a clone of html-skill. Here it works
// from any folder, and only the Markdown of the skill is installed.
const SKILL = 'skills/html-skill/SKILL.md';

export const PATCHES = [
  { id: 'command', file: SKILL,
    find: 'From the html-skill repository root run:\n   `node packages/generator/cli.mjs <dir>/page.json <output.html>`',
    replace: 'Run, from any folder:\n   `node "{{copy}}/packages/generator/cli.mjs" <dir>/page.json <output.html>`' },
  { id: 'dependencies', file: SKILL,
    find: 'the dependencies of `packages/generator`', replace: 'the dependencies of `{{copy}}/packages/generator`' },
  { id: 'example', file: SKILL,
    find: 'For a starting layout, copy `assets/example/`', replace: 'For a starting layout, copy `{{copy}}/example/`' },
  { id: 'example-reference', file: SKILL,
    find: '- `assets/example/`:', replace: '- `{{copy}}/example/`:' },
  { id: 'themes', file: SKILL,
    find: '- `assets/themes.png`:', replace: '- `{{copy}}/themes.png`:' },
];
