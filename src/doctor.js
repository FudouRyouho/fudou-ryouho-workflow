import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { loadConfig, configPath, validateSetting } from './config.js';
import { inspectAgents } from './engram-agents.js';
import { inspectGuard, applyGuard } from './engram-guard.js';
import { remoteArgs, probeRemote } from './engram-launcher.js';
import { checkProjects } from './engram-projects.js';
import { writeFileAtomic } from './atomic-write.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';
import { cliVersion } from './version.js';
import { jsonResult } from './json-output.js';

const launcher = fileURLToPath(new URL('./engram-launcher.js', import.meta.url));

const SETUP = {
  remoteBinary: 'engram.remoteBinary <absolute path of engram on the hub>',
  httpEndpoint: 'engram.httpEndpoint <tunnel URL, for example http://127.0.0.1:7437>',
  mode: 'engram.mode remote',
};

// Name only what is missing; never installs or writes anything.
function setupHint(engram = {}) {
  return Object.entries(SETUP)
    .filter(([key]) => key === 'mode' ? engram.mode !== 'remote' : !engram[key])
    .map(([, setting]) => '  fudou-ryouho-workflow config set ' + setting);
}

async function choose(rows, {ui, ask}) {
  const options = rows.map(r => ({value:r.name, label:r.name, hint:r.detail}));
  if (ui) return ui.multiselect({message:'What should be repaired?',options,required:false});
  const input = await ask('Repair (' + options.map(o => o.value).join(', ') + '), comma separated; blank cancels: ');
  return input?.trim() ? input.trim().split(/\s*,\s*/) : [];
}

async function repair(rows, inspect, config, io) {
  const {dir,ui,log,ask} = io;
  const candidates = rows.filter(r => r.after || r.changes);
  if (!candidates.length) { log('No repairs available.'); return; }
  const names = await choose(candidates,io);
  if (!names?.length) { log('Cancelled.'); return; }
  const selected = candidates.filter(r => names.includes(r.name));
  if (selected.length !== names.length) throw new Error('Select only listed items, once each: ' + candidates.map(r => r.name).join(', ') + '.');
  const plan = selected.map(r => r.detail + ': ' + r.file).join('\n') +
    (selected.some(r => r.after) ? '\nUse launcher: ' + launcher : '') + '\nBack up original files under ' + path.join(dir,'backups');
  log(plan);
  const approved = ui ? await ui.confirm({message:plan + '\nApply?',initialValue:false}) :
    (await ask('Apply these changes? Type yes to confirm: '))?.trim() === 'yes';
  if (!approved) { log('Cancelled.'); return; }

  const keep = resolveKeep(config);
  const current = inspect();
  if (!isDeepStrictEqual(config,loadConfig(dir)) ||
      selected.some(row => !current.some(other => isDeepStrictEqual(row,other)))) {
    throw new Error('Configuration changed. Run doctor again.');
  }
  const files = selected.flatMap(r => r.changes ? r.changes.filter(c => c.before !== null).map(c => c.file) : [r.file]);
  const snapshot = createSnapshot({dir,files,cliVersion:cliVersion()});
  log('Backup: ' + snapshot.id);
  const touched = [];
  const undo = [];
  try {
    for (const row of selected.filter(r => r.changes)) undo.push(applyGuard(row,io));
    for (const row of selected.filter(r => r.after)) {
      const stat = fs.lstatSync(row.file);
      if (!stat.isFile() || stat.nlink !== 1 || fs.readFileSync(row.file,'utf8') !== row.before) {
        throw new Error('Configuration changed.');
      }
      touched.push(row);
      writeFileAtomic(row.file,row.after);
    }
    const checked = inspect();
    for (const row of selected) {
      if (row.changes) {
        if (checked.some(r => r.name === row.name && r.changes)) throw new Error('Verification failed.');
        const left = checked.find(r => r.name === row.name);
        log(row.name + (left.status === 'ok' ? ': installed. Restart agents and terminals so they pick it up.' : ': installed, still pending: ' + left.detail));
        log('To remove it, undo it with "uninstall", not "restore": restore only returns the edited files.');
        continue;
      }
      if (!checked.some(r => r.name === row.name && r.status === 'ok')) throw new Error('Verification failed.');
      log(row.name + ': launcher configured. Restart agent to verify runtime.');
    }
  } catch {
    let restored = undo.reverse().map(revert => revert()).every(Boolean);
    for (const row of touched.reverse()) {
      try {
        if (!fs.lstatSync(row.file).isFile()) throw new Error();
        writeFileAtomic(row.file,row.before);
      } catch { restored = false; }
    }
    throw new Error('Repair failed. ' + (restored ? 'Original files restored.' : 'Check backup ' + snapshot.id));
  }
  pruneSnapshots(dir,keep);
}

// Network checks; they return data and print nothing.
async function checkRemote(config, {cwd,env}) {
  let http;
  try {
    const response = await fetch(new URL('/health',config.engram.httpEndpoint), {
      redirect:'error',signal:AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
    http = response.ok ? {status:'ok'} : {status:'issue',code:response.status};
  } catch { http = {status:'unknown',reason:'unreachable'}; }
  let mcp;
  try { mcp = {status:'ok',detail:await probeRemote(config,cwd,env)}; }
  catch (err) { mcp = {status:'unknown',detail:err.message}; }
  return {http,mcp};
}

function printRemote({http,mcp}, log) {
  log('HTTP: ' + (http.status === 'ok' ? 'ok' : http.status === 'issue' ? 'issue (' + http.code + ')' : 'unknown (' + http.reason + ')'));
  log('Remote MCP: ' + mcp.status + ' — ' + mcp.detail);
}

const USAGE = 'Usage: doctor [engram [--remote|--fix|--projects|--project <name|path>]]';

function parse(args) {
  if (!args.length) return {};
  const [scope, flag, value, ...extra] = args;
  const bare = ['--remote','--fix','--projects'];
  if (scope !== 'engram' || extra.length) throw new Error(USAGE);
  if (flag === undefined) return { engram: true };
  if (bare.includes(flag) && value === undefined) return { engram: true, flag };
  if (flag === '--project' && value && !value.startsWith('--')) return { engram: true, flag, selector: value };
  throw new Error(USAGE);
}

const TOOLS = [['engram',['version']],['jq',['--version']],['ssh',['-V']]];

const launcherSetting = dir => ({command:process.execPath,args:[launcher,path.resolve(configPath(dir))]});

// Local, read-only checks as data. Callers decide how to show them.
export function diagnose(config, io, {flag,selector} = {}) {
  const {dir,env,home,identity} = io;
  const agents = inspectAgents({home,env,config,desired:launcherSetting(dir)});
  const projects = flag === '--projects' || flag === '--project'
    ? checkProjects(dir,{selector,env,identity}) : null;
  const tools = TOOLS.map(([name,args]) => {
    const result = spawnSync(name,args,{env,encoding:'utf8',timeout:3000,windowsHide:true});
    return {name,available:result.status === 0};
  });
  const guard = inspectGuard(io);
  return {tools,agents,projects,guard};
}

// Only what a reader needs: the agent rows also hold the files' contents.
const plain = rows => rows.map(({name,status,detail}) => ({name,status,detail}));

function printReport({tools,agents,projects,guard}, scoped, log) {
  log('Engram — remote');
  log('Global');
  for (const tool of tools) log('  ' + tool.name + ': ' + (tool.available ? 'ok' : 'issue (not available)'));
  for (const row of [...agents,...guard]) log('  ' + row.name + ': ' + row.status + ' — ' + row.detail);
  if (!scoped) return;
  if (projects) {
    log('Projects');
    if (!projects.length) log('  No registered projects.');
    for (const row of projects) log('  ' + row.name + ': ' + row.status + ' — ' + row.detail);
  } else log('Repository identity: run "doctor engram --project <name|path>" or "doctor engram --projects"');
  log('Session hook: unknown (requires host confirmation)');
}

export async function doctor(args, io) {
  const {dir,env,home,log,cwd = process.cwd(),json} = io;
  io = {...io, platform: io.platform ?? process.platform};
  const parsed = parse(args);
  if (json && parsed.flag === '--fix') throw new Error('--json cannot be combined with --fix.');
  const config = loadConfig(dir);
  const incomplete = config?.engram?.mode === 'remote' && (!config.engram.remoteBinary || !config.engram.httpEndpoint);
  if (!config?.engram?.mode || config.engram.mode === 'off' || incomplete) {
    if (json) {
      log(jsonResult(0,{configured:false,mode:config?.engram?.mode ?? null,setup:setupHint(config?.engram).map(line => line.trim())}));
      return 0;
    }
    log('Engram: ' + (config?.engram?.mode === 'off' ? 'off' : 'not configured') + ' (checks skipped).');
    log('To enable them:');
    for (const line of setupHint(config?.engram)) log(line);
    return 0;
  }
  for (const key of ['mode','remoteBinary','httpEndpoint']) {
    validateSetting('engram.' + key,config.engram[key]);
  }
  remoteArgs(config,'validation');
  if (!fs.existsSync(launcher)) throw new Error('Missing packaged launcher; reinstall FRW.');
  const inspect = () => [...inspectAgents({home,env,config,desired:launcherSetting(dir)}), ...inspectGuard(io)];
  const report = diagnose(config,io,parsed);
  if (json) {
    const remote = parsed.flag === '--remote' ? await checkRemote(config,{cwd,env}) : null;
    log(jsonResult(0,{configured:true,tools:report.tools,agents:plain(report.agents),guard:plain(report.guard),projects:report.projects && plain(report.projects),remote}));
    return 0;
  }
  printReport(report,args.length > 0,log);
  if (parsed.flag === '--remote') printRemote(await checkRemote(config,{cwd,env}),log);
  else log('Remote checks: skipped');
  if (parsed.flag === '--fix') await repair([...report.agents,...report.guard],inspect,config,io);
  return 0;
}
