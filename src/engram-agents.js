import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { parse } from 'smol-toml';

function known(entry, config) {
  const { command, args } = entry;
  if (typeof command !== 'string' || !Array.isArray(args) || !args.every(x => typeof x === 'string')) return false;
  const exe = path.win32.basename(command).toLowerCase().replace(/\.exe$/, '');
  if (exe === 'engram') return equal(args, ['mcp']) || equal(args, ['mcp', '--tools=agent']);
  if (exe === 'ssh') {
    const { host, hubHome } = config.values;
    const cmd = 'exec env ENGRAM_DATA_DIR=' + hubHome + '/.engram ENGRAM_CLOUD_AUTOSYNC=0 ' +
      config.engram.remoteBinary + ' mcp --tools=agent';
    // Frozen on purpose: these are the shapes older versions wrote, so they must keep matching.
    return equal(args, ['-T',host,cmd]) ||
      equal(args,['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8',host,cmd]);
  }
  return exe === 'node' && args.length === 1 && /engram-launcher-poc[\\/]launch\.cjs$/.test(args[0]);
}

function editToml(text, desired, exists) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(nl);
  if (!exists) return [...lines, '[mcp_servers.engram]', 'command = ' + JSON.stringify(desired.command),
    'args = ' + JSON.stringify(desired.args), ''].join(nl);
  const header = lines.findIndex(l => l.trim() === '[mcp_servers.engram]');
  if (header < 0) throw new Error();
  for (let i = header + 1; i < lines.length && !/^\s*\[/.test(lines[i]); i++) {
    const key = /^\s*(command|args)\s*=/.exec(lines[i])?.[1];
    if (!key) continue;
    if (lines[i].includes('#')) throw new Error();
    lines[i] = key + ' = ' + JSON.stringify(desired[key]);
  }
  return lines.join(nl);
}

// An FRW launcher entry: node <install>/src/engram-launcher.js <dir>/config.json.
// Returns the launcher path so another installation is recognized, not replaced.
function launcherOf({command,args}) {
  if (path.win32.basename(command ?? '').toLowerCase().replace(/\.exe$/,'') !== 'node') return;
  if (!Array.isArray(args) || args.length !== 2 || !args.every(x => typeof x === 'string')) return;
  const [script,config] = args;
  return path.win32.basename(script) === 'engram-launcher.js' && path.win32.basename(config) === 'config.json' ? script : undefined;
}

const object = value => value && typeof value === 'object' && !Array.isArray(value);

function inspect(name, file, config, desired) {
  const row = (status, detail) => ({ name, file, status, detail });
  let before;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1) return row('unknown', 'Not a regular standalone file');
    before = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(file));
  } catch (error) {
    return error.code === 'ENOENT' ? row('skipped','No configuration found') : row('unknown','Cannot safely read configuration');
  }
  try {
    const toml = name === 'codex';
    const decode = toml ? parse : JSON.parse;
    const data = decode(before);
    const key = toml ? 'mcp_servers' : 'mcpServers';
    if (!object(data) || (key in data && !object(data[key]))) throw new Error();
    const servers = data[key] ??= toml ? Object.create(null) : {};
    const entry = servers.engram;
    let detail = entry ? 'Replace known transport' : 'Add Engram MCP';
    if (entry !== undefined) {
      if (!object(entry) || 'url' in entry || (entry.type && entry.type !== 'stdio')) throw new Error();
      if (entry.enabled === false) return row('skipped', 'Engram MCP disabled');
      if (entry.command === desired.command && equal(entry.args,desired.args)) return row('ok','Launcher configured');
      const other = launcherOf(entry);
      if (other && fs.existsSync(other)) return row('ok','Launcher configured (other installation: ' + other + ')');
      if (other) detail = 'Launcher missing: replace';
      else if (!known(entry,config)) return row('unknown','Custom MCP preserved');
    }
    servers.engram = Object.assign(entry ?? (toml ? Object.create(null) : {}), desired);
    const after = toml ? editToml(before,desired,!!entry) : JSON.stringify(data,null,2) + '\n';
    if (!equal(decode(after),data)) throw new Error();
    return { ...row('issue',detail), before, after };
  } catch {
    return row('unknown','Malformed or unsupported configuration; preserved');
  }
}

export function inspectAgents({home,env,config,desired}) {
  const codex = path.join(env.CODEX_HOME || path.join(home,'.codex'),'config.toml');
  const claude = path.join(env.CLAUDE_CONFIG_DIR || home,'.claude.json');
  const pi = fs.existsSync(env.PI_CODING_AGENT_DIR || path.join(home,'.pi','agent'));
  return [
    inspect('codex',codex,config,desired),
    inspect('claude',claude,config,desired),
    { name:'pi', status: !pi ? 'skipped' : !env.ENGRAM_URL ? 'unknown' :
      env.ENGRAM_URL === config.engram?.httpEndpoint ? 'ok' : 'issue',
      detail: pi ? 'Native HTTP: process ENGRAM_URL only; extension not verified' : 'No agent directory' },
  ];
}
