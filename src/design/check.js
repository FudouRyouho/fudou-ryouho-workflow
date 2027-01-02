import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareVersions, defaultFetchLatest, repoSlug } from '../release.js';
import { COPIED, engineSources, requireStripTypes } from './build.js';
import { PATCHES } from './patches.js';
import { designFolders } from './folders.js';
import { PIN } from './upstream.js';
import { downloadRelease, fetchSource } from '../pinned/source.js';

// Not built, but the MCP tools restate its parameters.
const ADAPTER = 'extensions/gentle-design.ts';

function designFiles(source, engine) {
  return [...source.files.keys()].filter((file) => file === ADAPTER || engine.has(file) || Object.keys(COPIED).some((folder) => file.startsWith(folder)));
}

function compare(before, after, names) {
  return [...names].sort().flatMap((file) => {
    const [was, is] = [before.files.get(file), after.files.get(file)];
    if (was === is) return [];
    return [{ file, change: was === undefined ? 'added' : is === undefined ? 'removed' : 'changed' }];
  });
}

function patchProblem(patch, source, stripTypes) {
  if (!source.files.has(patch.file)) return 'the file is gone';
  const text = source.read(patch.file).toString('utf8');
  const found = (patch.file.endsWith('.ts') ? stripTypes(text) : text).split(patch.find).length - 1;
  return found === 1 ? null : `found ${found} times`;
}

/**
 * What moving the pin to the latest release would mean for the design module.
 * The release is read from a temporary clone, so nothing of the build changes.
 */
export async function checkDesign({ dir, log, fetchLatest, pin = PIN, patches = PATCHES, stripTypes }) {
  const latest = String(await (fetchLatest ?? defaultFetchLatest(repoSlug({ repository: pin })))());
  if (!/^v?\d+(\.\d+)+[\w.-]*$/.test(latest)) throw new Error(`"${latest}" is not a release name this command understands.`);
  if (compareVersions(latest, pin.tag) <= 0) return { latest, newer: false };
  const strip = requireStripTypes(stripTypes);
  const before = fetchSource({ folders: designFolders(dir).contents, pin, log });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'frw-design-check-'));
  try {
    log(`Reading ${latest} from ${pin.url}`);
    const after = downloadRelease({ url: pin.url, tag: latest, into: temporary });
    const old = engineSources(before, strip);
    let engine = old;
    let broken;
    try { engine = engineSources(after, strip); } catch (error) { broken = error.message; }
    const names = new Set([...designFiles(before, old), ...designFiles(after, engine)]);
    return {
      latest, newer: true, commit: after.commit, broken, patches: patches.length,
      changes: compare(before, after, names),
      problems: patches.map((patch) => ({ patch, problem: patchProblem(patch, after, strip) })).filter(({ problem }) => problem),
    };
  } finally { fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5 }); }
}

/** What `--json` answers: the same facts, without the text of the patches. */
export function checkData(result, { pin = PIN }) {
  const data = { pin: pin.tag, ...result };
  if (result.newer) data.problems = result.problems.map(({ patch, problem }) => ({ id: patch.id, file: patch.file, problem }));
  return data;
}

export function printCheck(result, { log, pin = PIN }) {
  if (!result.newer) return log(`design: ${pin.tag} is the latest gentle-shell release.`);
  log(`design: built from ${pin.tag}, latest is ${result.latest} (${result.commit})`);
  if (!result.changes.length) return log('Nothing of the design changed: moving the pin is safe to try.');
  log(`Design files that changed: ${result.changes.length}`);
  for (const { file, change } of result.changes) log(`  ${change}: ${file}`);
  if (result.broken) log(`It would not build: ${result.broken}`);
  if (result.problems.length) {
    log(`Patches that no longer match: ${result.problems.length} of ${result.patches}`);
    for (const { patch, problem } of result.problems) log(`  ${patch.id} (${patch.file}): ${problem}`);
  } else log(`All ${result.patches} patches still match.`);
}
