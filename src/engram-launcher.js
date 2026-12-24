import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { SSH_BASE } from './ssh-options.js';

const validProject = s => typeof s === 'string' && /^[a-z0-9][a-z0-9_.-]*$/.test(s) && s !== 'unknown';
const absolute = s => typeof s === 'string' && /^\/(?:[\w.-]+\/)*[\w.-]+$/.test(s);

export function resolveIdentity(cwd, env = process.env, run = spawnSync) {
  const result = run('engram', ['hook', 'resolve-hook-project'], {
    input: JSON.stringify({ cwd }), cwd, env, encoding: 'utf8', timeout: 10000, windowsHide: true,
  });
  if (result.status === 0) {
    let data;
    try { data = JSON.parse(result.stdout); } catch { /* No verified identity. */ }
    if (validProject(data?.project) && ['git_remote','config'].includes(data.project_source)) return data.project;
  }
  if (result.error?.code === 'ENOENT') throw new Error('engram is not in the PATH.');
  throw new Error('No verified Engram identity; refusing remote connection. Create .engram/config.json in the repository with {"project_name": "<hub repository name>"}.');
}

export function remoteArgs(config, project) {
  const { host, hubHome } = config.values ?? {};
  const bin = config.engram?.remoteBinary;
  if (typeof hubHome === 'string' && hubHome.startsWith('~')) {
    throw new Error('"hubHome" must be a full path for Engram, such as /home/you, without ~.');
  }
  if (typeof host !== 'string' || !/^[\w][\w.@:-]*$/.test(host) || !absolute(bin) ||
      !absolute(hubHome) || !validProject(project)) throw new Error('Invalid remote Engram settings.');
  const command = 'exec env ENGRAM_DATA_DIR=' + hubHome + '/.engram ENGRAM_CLOUD_AUTOSYNC=0 ' +
    bin + ' mcp --tools=agent --project ' + project;
  return [...SSH_BASE,host,command];
}

// One MCP tool call over SSH. Never log remote output or create a session.
export function callRemote(args, name, params, cwd, env, start = spawn) {
  return new Promise((resolve, reject) => {
    const child = start('ssh', args, { env, windowsHide:true, stdio:['pipe','pipe','ignore'] });
    const timer = setTimeout(() => finish(), 15000);
    let buffer = '', initialized = false, done = false;
    function finish(data) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      if (data) resolve(data);
      else reject(new Error('Remote MCP verification unavailable.'));
    }
    function send(message) {
      child.stdin.write(JSON.stringify({jsonrpc:'2.0', ...message}) + '\n');
    }
    child.once('error', () => finish());
    child.once('close', () => finish());
    child.stdin.on('error', () => finish());
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (done) return;
      buffer += chunk;
      if (buffer.length > 1024 * 1024) return finish();
      const lines = buffer.split('\n');
      buffer = lines.pop();
      try {
        for (const line of lines) {
          if (!line.trim()) continue;
          const {id, result, error} = JSON.parse(line);
          if (error || result?.isError) return finish();
          if (id === 1 && !initialized && result?.protocolVersion) {
            initialized = true;
            send({method:'notifications/initialized'});
            send({id:2,method:'tools/call',params:{name,arguments:params}});
          } else if (id === 2 && initialized) {
            return finish(JSON.parse(result.content[0].text));
          }
        }
      } catch { finish(); }
    });
    send({id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'frw',version:'1'}}});
  });
}

export async function readProject(args, cwd, env, start = spawn) {
  const data = await callRemote(args, 'mem_current_project', {cwd}, cwd, env, start);
  if (data.project_source !== 'process_override') throw new Error('Remote MCP verification unavailable.');
  return data.project;
}

export async function probeRemote(config, cwd, env = process.env, run = spawnSync, call = readProject) {
  const project = resolveIdentity(cwd, env, run);
  const found = await call(remoteArgs(config, project), cwd, env);
  if (found !== project) throw new Error('Remote identity mismatch.');
  return project;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = loadConfig(path.dirname(process.argv[2]));
    if (config?.engram?.mode !== 'remote') throw new Error();
    const args = remoteArgs(config, resolveIdentity(process.cwd()));
    const child = spawn('ssh', args, { stdio:'inherit', windowsHide:true });
    child.on('error', () => { process.exitCode = 1; });
    child.on('exit', code => { process.exitCode = code ?? 1; });
  } catch (error) {
    // Every message here is raised on this PC; nothing comes from the hub.
    process.stderr.write(`Engram launcher: ${error.message || 'verify configuration and repository identity.'}\n`);
    process.exitCode = 2;
  }
}
