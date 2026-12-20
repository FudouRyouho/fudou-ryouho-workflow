import { formatGit, statusGit } from './status-git.js';
import { statusUnison } from './status-unison.js';
import { statusEngram } from './status-engram.js';

function inspect(check, values, io) {
  try { return check(values, io); }
  catch (error) { return { code: 1, error: error.message }; }
}

function print({ name, git, unison, engram }, log) {
  if (name) log('Project: ' + name);
  if (git?.branch) log('Branch: ' + git.branch);
  if (git?.error) log('Git: ' + git.error);
  else if (git) {
    log('Git');
    log('  PC ↔ Hub      ' + formatGit(git.pcHub));
    log('  Hub ↔ GitHub  ' + formatGit(git.hubGitHub) + ' (last known; GitHub not queried)');
  }
  if (unison?.error) log('Unison: ' + unison.error);
  else if (unison) {
    log('Unison');
    log('  Manifest     ' + unison.manifest);
    log('  Files        ' + unison.files);
  }
  if (engram) {
    log('Engram');
    log('  Identity  ' + (engram.project ?? engram.reason));
  }
}

export function runStatus({ channel, cwd, config, engram: settings }, io) {
  const context = { ...io, cwd };
  const git = !channel || channel === 'git' ? inspect(statusGit, config, context) : undefined;
  const unison = !channel || channel === 'unison' ? inspect(statusUnison, config, context) : undefined;
  // Included by default only for users who configured remote Engram.
  const engram = channel === 'engram' || (!channel && settings?.mode === 'remote') ? statusEngram(context) : undefined;
  const results = [git, unison, engram].filter(Boolean);
  const code = results.every(r => r.code === 1) ? 1 : results.some(r => r.code) ? 2 : 0;
  const report = { name: git?.name ?? unison?.name ?? engram?.project, git, unison, engram, code };
  if (io.json) io.log(JSON.stringify(report));
  else if (channel && results[0].error) io.log('Error: ' + results[0].error);
  else print(report, io.log);
  return code;
}
