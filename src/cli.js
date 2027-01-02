import { projectCommand } from './projects.js';
import { doctor } from './doctor.js';
import { engramCommand } from './engram-save.js';
import { guardFiles, removeGuard } from './engram-guard.js';
import { runStatus } from './status.js';
import { runFlow } from './flow.js';
import fs from 'node:fs';
import os from 'node:os';
import readline from 'node:readline';
import path from 'node:path';
import { configPath, dataDir, loadConfig, saveConfig, validateSetting } from './config.js';
import { configCommand, targetCommand } from './config-cmd.js';
import { syncAll } from './sync.js';
import { checkCli, checkUnison, printCli, printUnison, defaultRun } from './upgrade.js';
import { defaultFetchLatest, repoSlug } from './release.js';
import { PACKAGE_JSON } from './paths.js';
import { optionValue } from './option-value.js';
import { refuseDirectory, resolveTarget, uniqueTargets } from './targets.js';
import { createJournal } from './journal.js';
import { latestSnapshot, listSnapshots, restoreSnapshot } from './backup.js';
import { purgeDataDir, uninstallAll } from './uninstall.js';
import { runMenu } from './tui.js';
import { designCommand } from './design/command.js';
import { designInstalled } from './design/install.js';
import { htmlCommand } from './html/command.js';
import { htmlInstalled } from './html/install.js';
import { skillsCommand, skillsInstalled } from './skills-cmd.js';
import { cliVersion } from './version.js';
import { jsonResult, jsonError } from './json-output.js';

const HELP = `Run with no arguments in a terminal to open the interactive menu.

Usage:
  fudou-ryouho-workflow install [--target claude]... [--file <path>]...
                                [--host <h>] [--gh-user <u>] [--unison-remote <p>] [--hub-home <p>]
  fudou-ryouho-workflow project status [name|path] [git|unison] [--json]
  fudou-ryouho-workflow project flow push|publish|pull [name|path] [--dry-run] [--json]
  fudou-ryouho-workflow project flow merge <pr> [name|path] --head <commit> [--no-checks] [--dry-run] [--json]
  fudou-ryouho-workflow project setup [path] [--dry-run]  Connect this PC to a hub that already exists and pull its private files
  fudou-ryouho-workflow project list | show <name|path> | add [path] [--name alias]
  fudou-ryouho-workflow project discover [roots...] [--apply] | enable|disable <name|path>  [--json]
  fudou-ryouho-workflow status [--path <checkout>] [--json]  Combined Git and Unison summary; no sync
  fudou-ryouho-workflow status unison [--path <checkout>]  Compare manifests and preview private changes; no sync
  fudou-ryouho-workflow status git [--path <checkout>]  SSH hub and last-known GitHub status; no sync
  fudou-ryouho-workflow flow push [--path <checkout>] [--dry-run] [--expect <preview>] [--json]  Push the current branch to the hub
  fudou-ryouho-workflow flow publish [--path <checkout>] [--dry-run] [--expect <preview>] [--json]  Push to the hub, then from the hub to GitHub
  fudou-ryouho-workflow flow pull [--path <checkout>] [--dry-run] [--expect <preview>] [--json]  Update the default branch from GitHub through the hub
  fudou-ryouho-workflow flow merge <pr> --head <commit> [--no-checks] [--path <checkout>] [--dry-run] [--json]  Merge an audited pull request
  fudou-ryouho-workflow flow clean [<branch>...] [--path <checkout>] [--dry-run] [--json]  List merged branches; with names, delete them on GitHub, the hub and this PC
  fudou-ryouho-workflow flow release <tag> --commit <commit> --notes-file <file>|--generate-notes [--no-checks] [--path <checkout>] [--dry-run] [--json]  Tag and release a merged commit whose checks are green
  fudou-ryouho-workflow sync [--dry-run]
  fudou-ryouho-workflow config path|show [--json]|get <key>|set <key> <value>
  fudou-ryouho-workflow doctor [engram [--remote|--fix|--projects|--project <name|path>]] [--json]  Local checks, project identity, remote probes or confirmed repair
  fudou-ryouho-workflow target list|add|remove claude|--file <path>
  fudou-ryouho-workflow uninstall [--dry-run] [--purge] [--target claude|--file <path>]...
  fudou-ryouho-workflow backup list
  fudou-ryouho-workflow restore <snapshot-id>|--latest [--dry-run]
  fudou-ryouho-workflow upgrade [--sync | --json]  check only: new release, local Unison; --sync then syncs
  fudou-ryouho-workflow engram save <file> --title <title> [--topic <key>] [--type <type>]  Save a whole file to the hub memory
  fudou-ryouho-workflow design build  Fetch the pinned gentle-shell release and build its design engine
  fudou-ryouho-workflow design check [--json]  Say what the latest gentle-shell release changes in the design; never moves the pin or what is installed
  fudou-ryouho-workflow design install|uninstall [--dry-run]  Add or remove the design skills and server in Claude Code
  fudou-ryouho-workflow design mcp  Serve the design tools and canvas to an agent over stdio (started by the agent)
  fudou-ryouho-workflow html build  Fetch the pinned html-skill release, the generator of offline HTML pages
  fudou-ryouho-workflow html install|uninstall [--dry-run]  Add or remove the html-skill skill in Claude Code
  fudou-ryouho-workflow skills install|uninstall [--dry-run]  Add or remove the optional skills (/grilling, /grill-mvp, /versioning) in Claude Code

Missing values are asked interactively. Config lives in ~/.fudou-ryouho-workflow/.`;

// Commands that answer with the JSON envelope when given --json.
const JSON_COMMANDS = ['project', 'status', 'flow', 'doctor', 'upgrade', 'config', 'design'];

const FLAG_TO_KEY = { '--host': 'host', '--gh-user': 'ghUser', '--unison-remote': 'unisonRemote', '--hub-home': 'hubHome' };
const OPTIONS = ['--dry-run', '--sync', '--latest', '--purge', '--target', '--file', ...Object.keys(FLAG_TO_KEY)];

// `accepts` lists the options of the command: one that is ignored would do
// something else than what was asked ("install --dry-run" used to write).
function parse(args, command, accepts, { positional = false } = {}) {
  const opts = { targets: [], values: {}, dryRun: false, sync: false, latest: false, purge: false, ids: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (OPTIONS.includes(a) && !accepts.includes(a)) throw new Error(`"${command}" does not accept "${a}".`);
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--sync') opts.sync = true;
    else if (a === '--latest') opts.latest = true;
    else if (a === '--purge') opts.purge = true;
    else if (positional && !a.startsWith('--')) opts.ids.push(a);
    else if (a === '--target') opts.targets.push({ name: optionValue(args, i++) });
    else if (a === '--file') opts.targets.push({ file: path.resolve(optionValue(args, i++)) });
    else if (FLAG_TO_KEY[a]) opts.values[FLAG_TO_KEY[a]] = optionValue(args, i++);
    else throw new Error(`Unknown option "${a}".`);
  }
  return opts;
}

// One interface for the whole run: with piped input a new interface per
// question loses the lines the previous one already buffered. Created on first
// use, so commands that never ask do not hold stdin open.
export function createAsker(input = process.stdin, output = process.stdout) {
  let rl;
  let lines;
  let closed = false;
  return {
    async ask(question) {
      if (!rl) {
        rl = readline.createInterface({ input, output, crlfDelay: Infinity });
        lines = rl[Symbol.asyncIterator]();
        rl.on('close', () => { closed = true; });
      }
      // Lines already read are still answers, but a closed interface cannot prompt.
      if (closed) output.write(question);
      else { rl.setPrompt(question); rl.prompt(); }
      const next = await lines.next();
      return (next.value ?? '').trim();
    },
    close() { rl?.close(); },
  };
}

const CHANGING = ['created', 'updated', 'removed', 'restored', 'recreated'];

function report(log, results, dryRun) {
  for (const r of results) log(`${dryRun && CHANGING.includes(r.status) ? `would be ${r.status}` : r.status}: ${r.file}`);
}

export async function main(argv, io = {}) {
  const env = io.env ?? process.env;
  const home = io.home ?? os.homedir();
  const platform = io.platform ?? process.platform;
  const log = io.log ?? console.log;
  const asker = io.ask ? undefined : createAsker();
  const ask = io.ask ?? asker.ask;
  const dir = dataDir(env, home);
  const journal = createJournal();
  const [cmd, ...rest] = argv;

  try {
    const interactive = io.interactive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
    if (!cmd && interactive) {
      const ui = io.ui ?? await (await import('./ui-clack.js')).createClackUi();
      const run = async (args, doctorUi) => {
        const lines = [];
        const code = await main(args, { ...io, interactive: false, ui: doctorUi, log: (m) => lines.push(m) });
        return { code, text: lines.join('\n') };
      };
      return await runMenu({ ui, run, dir, home, env });
    }
    if (cmd === 'doctor') return await doctor(rest.filter((a) => a !== '--json'), { ...io, dir, home, env, log, ask, json: rest.includes('--json') });
    if (cmd === 'engram') return await engramCommand(rest, { ...io, dir, env, log });
    if (cmd === 'project') return await projectCommand(rest, { ...io, dir, home, env, log, ask, interactive });
    if (cmd === 'flow') {
      const args = rest.filter((a) => a !== '--json');
      return runFlow(args, { ...io, env, log, config: loadConfig(dir)?.values ?? {}, json: rest.includes('--json') });
    }
    if (cmd === 'status') {
      const args = rest.filter((a) => a !== '--json');
      const channel = ['git', 'unison'].includes(args[0]) ? args.shift() : undefined;
      if (args.length && (args.length !== 2 || args[0] !== '--path' || !args[1] || args[1].startsWith('--'))) {
        throw new Error('Usage: fudou-ryouho-workflow status git | status unison | status [--path <checkout>] [--json]');
      }
      const cwd = args.length ? path.resolve(args[1]) : io.cwd;
      return runStatus({ channel, cwd, config: loadConfig(dir)?.values ?? {} }, { ...io, home, env, log, json: rest.includes('--json') });
    }
    if (cmd === 'design') return await designCommand(rest, { ...io, dir, home, env, log, report, journal });
    if (cmd === 'html') return htmlCommand(rest, { ...io, dir, home, env, log, report, journal });
    if (cmd === 'skills') return skillsCommand(rest, { dir, home, env, log, report, journal });
    if (cmd === 'sync') {
      const { dryRun } = parse(rest, cmd, ['--dry-run']);
      const config = loadConfig(dir);
      if (!config) { log('No config found. Run "install" first.'); return 1; }
      report(log, syncAll({ config, dir, home, env, platform, dryRun, journal }), dryRun);
      return 0;
    }
    if (cmd === 'uninstall') {
      const opts = parse(rest, cmd, ['--dry-run', '--purge', '--target', '--file']);
      const config = loadConfig(dir);
      const targets = opts.targets.length ? opts.targets : config?.targets;
      if (!targets) { log('No config found. Run "install" first, or name the files with --file / --target.'); return 1; }
      // The block covers the whole PC, so naming targets leaves it in place.
      const guard = !opts.targets.length || opts.purge;
      const block = { config, dir, home, env, platform, run: io.run, journal };
      // Whatever would stop the removal of the block stops it before the first write.
      const also = guard ? guardFiles(block) : [];
      // Named before the first write, so a failure can also list what never ran.
      if (!opts.dryRun) {
        if (guard) journal.expect(removeGuard({ ...block, dryRun: true }).map((r) => r.file));
        if (opts.purge) journal.expect(purgeDataDir({ dir, dryRun: true }).paths);
      }
      report(log, uninstallAll({ targets, config, dir, home, env, dryRun: opts.dryRun, cliVersion: io.version, also, journal }), opts.dryRun);
      if (guard) report(log, removeGuard({ ...block, dryRun: opts.dryRun }), opts.dryRun);
      if (opts.purge) {
        const { paths, hadBackups, kept } = purgeDataDir({ dir, dryRun: opts.dryRun, journal });
        for (const p of paths) log(`${opts.dryRun ? 'would delete' : 'deleted'}: ${p}`);
        if (kept) log(`kept: ${kept} holds files this CLI did not make`);
        if (hadBackups && !opts.dryRun) log('Note: the backups are gone, including the snapshot of this run, so this cannot be undone with "restore".');
        if (designInstalled({ home, env })) log('Note: the design skills and server are still in Claude Code. Remove them with "design uninstall".');
        if (htmlInstalled({ home, env })) log('Note: the html-skill skill is still in Claude Code and no longer works. Remove it with "html uninstall".');
        if (skillsInstalled({ home, env })) log('Note: the optional skills are still in Claude Code. Remove them with "skills uninstall".');
      }
      return 0;
    }
    if (cmd === 'config' || cmd === 'target') {
      const code = (cmd === 'config' ? configCommand : targetCommand)(rest, { dir, home, env, log });
      if (code !== null) return code;
    }
    if (cmd === 'backup' && rest[0] === 'list') {
      parse(rest.slice(1), 'backup list', []);
      const snaps = listSnapshots(dir);
      if (!snaps.length) log('No backups.');
      for (const { id, manifest } of snaps) {
        log(`${id}  ${manifest.createdAt}  ${manifest.files.length} file(s)  (cli ${manifest.cliVersion})`);
        for (const f of manifest.files) log(`  ${f.original}`);
      }
      return 0;
    }
    if (cmd === 'restore') {
      const opts = parse(rest, cmd, ['--dry-run', '--latest'], { positional: true });
      if (opts.latest === (opts.ids.length > 0) || opts.ids.length > 1) {
        log('Specify exactly one of: a snapshot id, or --latest. See "backup list".');
        return 1;
      }
      const id = opts.latest ? latestSnapshot(dir) : opts.ids[0];
      if (!id) { log('No backups to restore from.'); return 1; }
      const { results, preRestore } = restoreSnapshot({ dir, id, dryRun: opts.dryRun, cliVersion: io.version ?? cliVersion(), journal });
      report(log, results, opts.dryRun);
      if (preRestore) log(`pre-restore snapshot: ${preRestore} (restore it by id to undo)`);
      if (!opts.dryRun && results.some((r) => r.status === 'recreated')) log('"restore" does not remove the files it recreated, not even when you undo this run.');
      return 0;
    }
    if (cmd === 'upgrade') {
      const json = rest.includes('--json');
      const opts = parse(rest.filter((a) => a !== '--json'), cmd, ['--sync']);
      if (json && opts.sync) throw new Error('--json cannot be combined with --sync.');
      const config = loadConfig(dir);
      if (opts.sync && !config) { log('No config found. Run "install" first.'); return 1; }
      const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
      const slug = repoSlug(pkg);
      const cli = await checkCli({ current: io.version ?? pkg.version, slug, fetchLatest: io.fetchLatest ?? defaultFetchLatest(slug) });
      const unison = checkUnison({ run: io.run ?? defaultRun, unisonRemote: config?.values?.unisonRemote });
      if (json) { log(jsonResult(0, { cli, unison })); return 0; }
      printCli(cli, log);
      printUnison(unison, log);
      if (opts.sync) report(log, syncAll({ config, dir, home, env, platform, dryRun: false, journal }), false);
      return 0;
    }
    if (cmd === 'install') {
      const opts = parse(rest, cmd, ['--target', '--file', ...Object.keys(FLAG_TO_KEY)]);
      const previous = loadConfig(dir);
      const values = { ...previous?.values, ...opts.values };
      for (const [flag, key] of Object.entries(FLAG_TO_KEY)) {
        if (!values[key]) values[key] = await ask(`${flag.slice(2)}: `);
        if (!values[key]) throw new Error(`Missing ${flag}: no value was given.`);
      }
      for (const key of ['host', 'unisonRemote', 'hubHome']) validateSetting(key, values[key]);
      let targets = opts.targets.length ? opts.targets : previous?.targets ?? [];
      if (!targets.length) {
        const answer = await ask('Targets (comma separated: claude, or a file path): ');
        targets = answer.split(',').map((s) => s.trim()).filter(Boolean)
          .map((s) => (s === 'claude' ? { name: s } : { file: s }));
      }
      if (!targets.length) { log('At least one target is required.'); return 1; }
      targets = uniqueTargets(targets, { home, env });
      for (const target of targets) refuseDirectory(resolveTarget(target, { home, env }));
      const config = { ...previous, values, targets };
      journal.expect([configPath(dir)]);
      const results = syncAll({ config, dir, home, env, platform, dryRun: false, journal });
      journal.write(configPath(dir), previous ? 'updated' : 'created', () => saveConfig(dir, config));
      report(log, results, false);
      return 0;
    }
    log(HELP);
    return 1;
  } catch (err) {
    if (JSON_COMMANDS.includes(cmd) && rest.includes('--json')) log(jsonError(err.message));
    else for (const line of ['Error: ' + err.message, ...journal.report()]) log(line);
    return 1;
  } finally {
    asker?.close();
  }
}
