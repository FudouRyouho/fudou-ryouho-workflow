import { formatGit, statusGit } from './status-git.js';
import { statusUnison } from './status-unison.js';
import { jsonResult } from './json-output.js';

function inspect(check, values, io) {
  try { return check(values, io); }
  catch (error) { return { code: 1, error: error.message }; }
}

function print({ name, git, unison }, log) {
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
}

export function runStatus({ channel, cwd, config }, io) {
  const context = { ...io, cwd };
  const git = channel !== 'unison' ? inspect(statusGit, config, context) : undefined;
  const unison = channel !== 'git' ? inspect(statusUnison, config, context) : undefined;
  const results = [git, unison].filter(Boolean);
  const code = results.every(r => r.code === 1) ? 1 : results.some(r => r.code) ? 2 : 0;
  const report = { name: git?.name ?? unison?.name, git, unison, code };
  if (io.json) io.log(jsonResult(code, { name: report.name, git, unison }));
  else if (channel && results[0].error) io.log('Error: ' + results[0].error);
  else print(report, io.log);
  return code;
}
