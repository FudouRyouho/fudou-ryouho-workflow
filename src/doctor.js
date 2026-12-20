import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { loadConfig, configPath, validateSetting } from './config.js';
import { inspectAgents } from './engram-agents.js';
import { remoteArgs, probeRemote } from './engram-launcher.js';
import { createSnapshot, pruneSnapshots, resolveKeep } from './backup.js';
import { cliVersion } from './version.js';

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
  if (ui) return ui.multiselect({message:'Repair which agents?',options,required:false});
  const input = await ask('Agents (' + options.map(o => o.value).join(', ') + '), comma separated; blank cancels: ');
  return input?.trim() ? input.trim().split(/\s*,\s*/) : [];
}

async function repair(rows, inspect, config, io) {
  const {dir,ui,log,ask} = io;
  const candidates = rows.filter(r => r.after);
  if (!candidates.length) { log('No repairs available.'); return; }
  const names = await choose(candidates,io);
  if (!names?.length) { log('Cancelled.'); return; }
  const selected = candidates.filter(r => names.includes(r.name));
  if (selected.length !== names.length) throw new Error('Select only listed agents, once each.');
  const plan = selected.map(r => r.detail + ': ' + r.file).join('\n') +
    '\nUse launcher: ' + launcher + '\nBack up original files under ' + path.join(dir,'backups');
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
  const snapshot = createSnapshot({dir,files:selected.map(r=>r.file),cliVersion:cliVersion()});
  log('Backup: ' + snapshot.id);
  const touched = [];
  try {
    for (const row of selected) {
      const stat = fs.lstatSync(row.file);
      if (!stat.isFile() || stat.nlink !== 1 || fs.readFileSync(row.file,'utf8') !== row.before) {
        throw new Error('Configuration changed.');
      }
      touched.push(row);
      fs.writeFileSync(row.file,row.after);
    }
    const checked = inspect();
    for (const row of selected) {
      if (!checked.some(r => r.name === row.name && r.status === 'ok')) throw new Error('Verification failed.');
      log(row.name + ': launcher configured. Restart agent to verify runtime.');
    }
  } catch {
    let restored = true;
    for (const row of touched.reverse()) {
      try {
        if (!fs.lstatSync(row.file).isFile()) throw new Error();
        fs.writeFileSync(row.file,row.before);
      } catch { restored = false; }
    }
    throw new Error('Repair failed. ' + (restored ? 'Original files restored.' : 'Check backup ' + snapshot.id));
  }
  pruneSnapshots(dir,keep);
}

async function remoteChecks(config, {log,cwd,env}) {
  try {
    const response = await fetch(new URL('/health',config.engram.httpEndpoint), {
      redirect:'error',signal:AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
    log('HTTP: ' + (response.ok ? 'ok' : 'issue (' + response.status + ')'));
  } catch { log('HTTP: unknown (unreachable)'); }
  try {
    log('Remote MCP: ok — ' + await probeRemote(config,cwd,env));
  } catch (err) { log('Remote MCP: unknown — ' + err.message); }
}

export async function doctor(args, io) {
  if (args.length && (args[0] !== 'engram' || args.length > 2 ||
      (args.length === 2 && !['--remote','--fix'].includes(args[1])))) {
    throw new Error('Usage: doctor [engram [--remote|--fix]]');
  }
  const {dir,env,home,log,cwd = process.cwd()} = io;
  const config = loadConfig(dir);
  if (!config?.engram?.mode || config.engram.mode === 'off') {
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
  const desired = {command:process.execPath,args:[launcher,path.resolve(configPath(dir))]};
  const inspect = () => inspectAgents({home,env,config,desired});
  const rows = inspect();
  log('Engram — remote');
  for (const tool of ['engram','jq','ssh']) {
    const args = tool === 'ssh' ? ['-V'] : [tool === 'engram' ? 'version' : '--version'];
    const result = spawnSync(tool,args,{env,encoding:'utf8',timeout:3000,windowsHide:true});
    log(tool + ': ' + (result.status === 0 ? 'ok' : 'issue (not available)'));
  }
  for (const row of rows) log(row.name + ': ' + row.status + ' — ' + row.detail);
  if (args.length) {
    log('Repository identity: run "project status [name|path] engram"');
    log('Session hook: unknown (requires host confirmation)');
  }
  if (args[1] === '--remote') await remoteChecks(config,{...io,cwd});
  else log('Remote checks: skipped');
  if (args[1] === '--fix') await repair(rows,inspect,config,io);
  return 0;
}
