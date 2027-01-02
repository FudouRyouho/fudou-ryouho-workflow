import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { patcher, replaceBuild, writeFiles } from '../pinned/build.js';
import { fetchSource, workFolder } from '../pinned/source.js';
import { htmlFolders } from './folders.js';
import { PATCHES } from './patches.js';

// The html-skill release the copy is made from. The tag is what people read;
// the commit is what is trusted.
export const PIN = {
  url: 'https://github.com/FudouRyouho/html-skill.git',
  tag: 'v0.2.0',
  commit: '0bbe71bb8be9c65c2f8a4204132fd2ce665923b9',
};

const CLI = 'packages/generator/cli.mjs';
const SKILL = 'skills/html-skill/';
const EXAMPLE = SKILL + 'assets/example/';
const THEMES = SKILL + 'assets/themes.png';
const REQUIRED = ['LICENSE', CLI, SKILL + 'SKILL.md'];

// Place in the copy of a file of the release; undefined when it is not copied.
function placeOf(file) {
  // The example and the theme sheet cannot carry the mark of an installed file.
  if (file.startsWith(EXAMPLE)) return 'example/' + file.slice(EXAMPLE.length);
  if (file === THEMES) return 'themes.png';
  if (file.startsWith(SKILL) && !file.endsWith('.md')) throw new Error(`${file} is not Markdown, so it could not be installed. Nothing was built.`);
  return file === 'LICENSE' || file.startsWith('packages/') || file.startsWith(SKILL) ? file : undefined;
}

function copyOf({ source, pin, current }) {
  for (const file of REQUIRED) if (!source.files.has(file)) throw new Error(`${pin.tag} has no ${file}. Nothing was built.`);
  const copy = current.replaceAll('\\', '/');
  const patch = patcher(PATCHES.map((p) => ({ ...p, replace: p.replace.replaceAll('{{copy}}', () => copy) })));
  const contents = source.readAll([...source.files.keys()].filter(placeOf));
  const files = new Map([...contents].map(([file, content]) =>
    [placeOf(file), patch.touches(file) ? Buffer.from(patch.apply(file, content.toString('utf8'))) : content]));
  patch.finish();
  files.set('build.json', Buffer.from(JSON.stringify({ tag: pin.tag, commit: pin.commit, patches: PATCHES.map((p) => p.id) }, null, 2) + '\n'));
  return files;
}

function isCopy(dir, files) {
  return [...files].every(([file, content]) => {
    try { return fs.readFileSync(path.join(dir, file)).equals(content); } catch { return false; }
  });
}

// A page of its own, with highlighted code but no diagram: a diagram needs an
// installed browser.
function smokeTest(stage, work) {
  const dir = fs.mkdtempSync(path.join(work, 'page-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.json'), JSON.stringify({ title: 'Smoke test', components: ['note.json', 'code.json'] }));
    fs.writeFileSync(path.join(dir, 'note.json'), JSON.stringify({ type: 'note', label: 'Note', kind: 'warning', body: 'It works.' }));
    fs.writeFileSync(path.join(dir, 'code.json'), JSON.stringify({ type: 'code', language: 'javascript', source: 'const works = true;' }));
    const output = path.join(dir, 'page.html');
    // The engine under test is the one in the copy, not one the user points to.
    const env = { ...process.env };
    delete env.WLG_HIGHLIGHT_JS_DIR;
    const { status, stderr, error } = spawnSync(process.execPath, [path.join(stage, CLI), path.join(dir, 'page.json'), output], { encoding: 'utf8', env, timeout: 60000 });
    if (error || status !== 0) throw new Error(`The generator failed with Node ${process.version}: ${error?.message ?? stderr.trim()}. Nothing was replaced.`);
    if (!fs.existsSync(output) || !fs.readFileSync(output, 'utf8').includes('Smoke test')) throw new Error('The generator wrote no page. Nothing was replaced.');
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

export function buildHtml({ dir, log, pin = PIN }) {
  const folders = htmlFolders(dir).contents;
  const source = fetchSource({ folders, pin, log });
  const files = copyOf({ source, pin, current: folders.current });
  const built = { dir: folders.current, tag: pin.tag, commit: pin.commit };
  // Replacing a good copy would gain nothing and delete whatever was added to it.
  if (isCopy(folders.current, files)) return { ...built, unchanged: true };
  const stage = workFolder(folders);
  try {
    writeFiles(stage, files);
    smokeTest(stage, folders.work);
    replaceBuild(stage, folders);
    return built;
  } finally { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 5 }); }
}
