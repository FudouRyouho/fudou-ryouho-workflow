import fs from 'node:fs';
import nodeModule from 'node:module';
import path from 'node:path';
import { PATCHES } from './patches.js';
import { renameFolder } from './rename.js';
import { fetchSource, PIN } from './upstream.js';
import { smokeTest } from './smoke.js';

export const ENTRY = 'lib/gentle-design.ts';

// Release folder of everything that is copied, and its place in the build.
// Skills are installed under the name they declare.
export const COPIED = {
  'assets/design-canvas/': 'assets/design-canvas/',
  'skills/design/': 'skills/gentle-design/',
  'skills/gentle-ui-design/': 'skills/gentle-ui-design/',
};
const REQUIRED = [ENTRY, 'skills/design/SKILL.md', 'skills/gentle-ui-design/SKILL.md'];

// Static, side-effect and dynamic imports of code whose types are already
// stripped. A form this misses still fails: the smoke test loads the result.
const IMPORTS = /^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*(["'])([^"']+)\1|^\s*import\s*(["'])([^"']+)\3|\bimport\s*\(\s*(["'])([^"']+)\5/gm;

// Node warns that the type stripper is experimental; the version check and the
// smoke test already cover what that warning is about.
function withoutExperimentalWarning(action) {
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...rest) => {
    if (rest[0] !== 'ExperimentalWarning' && rest[0]?.type !== 'ExperimentalWarning') emit.call(process, warning, ...rest);
  };
  try { return action(); } finally { process.emitWarning = emit; }
}

function patcher(patches) {
  const pending = new Set(patches);
  return {
    apply(file, text) {
      for (const patch of patches.filter((p) => p.file === file)) {
        const parts = text.split(patch.find);
        if (parts.length !== 2) throw new Error(`Patch "${patch.id}" must match once in ${file}, found ${parts.length - 1} times. Nothing was built.`);
        text = parts.join(patch.replace);
        pending.delete(patch);
      }
      return text;
    },
    touches: (file) => patches.some((p) => p.file === file),
    finish() {
      for (const patch of pending) throw new Error(`Patch "${patch.id}" names ${patch.file}, which is not part of the build. Nothing was built.`);
    },
  };
}

// Everything the entry point reaches, so upstream can add or move modules
// without a list to maintain here.
function compileEngine(source, patch, stripTypes) {
  const output = new Map();
  const queue = [ENTRY];
  while (queue.length) {
    const file = queue.pop();
    if (output.has(file)) continue;
    const code = patch.apply(file, stripTypes(source.read(file).toString('utf8')));
    output.set(file, code.replace(IMPORTS, (statement, q1, from, q2, effect, q3, dynamic) => {
      const specifier = from ?? effect ?? dynamic;
      if (specifier.startsWith('node:')) return statement;
      const target = path.posix.join(path.posix.dirname(file), specifier);
      if (!/^\.\.?\//.test(specifier) || !target.endsWith('.ts') || !source.files.has(target)) {
        throw new Error(`${file} imports "${specifier}", which is neither a node: module nor a TypeScript file of the release. Nothing was built.`);
      }
      queue.push(target);
      const at = statement.lastIndexOf(specifier);
      return statement.slice(0, at) + specifier.replace(/\.ts$/, '.js') + statement.slice(at + specifier.length);
    }));
  }
  return output;
}

/** The TypeScript files the engine is made of; fails when it could not be built. */
export function engineSources(source, stripTypes) {
  if (!source.files.has(ENTRY)) throw new Error(`there is no ${ENTRY}.`);
  return new Set(compileEngine(source, patcher([]), stripTypes).keys());
}

export function requireStripTypes(stripTypes = nodeModule.stripTypeScriptTypes) {
  if (typeof stripTypes !== 'function') throw new Error(`This command needs Node 22.13 or later; this is ${process.version}.`);
  return (code) => withoutExperimentalWarning(() => stripTypes(code));
}

function writeBuild({ stage, source, pin, patches, stripTypes }) {
  for (const file of REQUIRED) if (!source.files.has(file)) throw new Error(`${pin.tag} has no ${file}. Nothing was built.`);
  const patch = patcher(patches);
  const engine = compileEngine(source, patch, stripTypes);
  const files = new Map([...engine].map(([file, code]) => [file.replace(/\.ts$/, '.js'), code]));
  for (const file of source.files.keys()) {
    const folder = Object.keys(COPIED).find((prefix) => file.startsWith(prefix));
    if (!folder) continue;
    const content = source.read(file);
    files.set(COPIED[folder] + file.slice(folder.length), patch.touches(file) ? patch.apply(file, content.toString('utf8')) : content);
  }
  patch.finish();
  files.set('LICENSE', source.read('LICENSE'));
  files.set('package.json', '{ "type": "module" }\n');
  files.set('build.json', JSON.stringify({ tag: pin.tag, commit: pin.commit, patches: patches.map((p) => p.id) }, null, 2) + '\n');
  for (const [file, content] of files) {
    const target = path.join(stage, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
}

// The build that works stays reachable until the new one has taken its place.
function replaceBuild(stage, current) {
  const previous = current + '.previous';
  if (fs.existsSync(current)) {
    fs.rmSync(previous, { recursive: true, force: true, maxRetries: 5 });
    renameFolder(current, previous);
  }
  try {
    renameFolder(stage, current);
  } catch (error) {
    if (fs.existsSync(previous)) renameFolder(previous, current);
    throw error;
  }
  fs.rmSync(previous, { recursive: true, force: true, maxRetries: 5 });
}

export async function buildDesign({ dir, log, pin = PIN, patches = PATCHES, stripTypes }) {
  const strip = requireStripTypes(stripTypes);
  const root = path.join(dir, 'design');
  fs.mkdirSync(root, { recursive: true });
  const source = fetchSource({ root, pin, log });
  const stage = fs.mkdtempSync(path.join(root, 'build-'));
  try {
    writeBuild({ stage, source, pin, patches, stripTypes: strip });
    await smokeTest(stage);
    const current = path.join(root, 'current');
    replaceBuild(stage, current);
    return { dir: current, tag: pin.tag, commit: pin.commit };
  } finally { fs.rmSync(stage, { recursive: true, force: true, maxRetries: 5 }); }
}
