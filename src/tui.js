import { openCheckout } from './projects.js';
import { loadConfig, setting, SETTING_KEYS } from './config.js';
import { listSnapshots } from './backup.js';
import { resolveTarget } from './targets.js';

// What each field looks like, shown inside the empty field. Paths on the hub are Linux paths.
const EXAMPLES = { host: 'user@host', ghUser: 'your-github-user', unisonRemote: '/home/user/.local/bin/unison', hubHome: '/home/user', backupKeep: '10' };
const HUB_PATHS = ['unisonRemote', 'hubHome'];

/** Short, plain validation messages for the menu (the command line keeps its own, flag-oriented ones). */
const friendly = (key) => (value) => {
  const v = (value ?? '').trim();
  if (HUB_PATHS.includes(key)) return /^(\/|~)/.test(v) ? undefined : `Use the path on the hub (Linux), starting with "/". Example: ${EXAMPLES[key]}`;
  if (key === 'backupKeep') return /^[1-9]\d*$/.test(v) ? undefined : 'Enter a whole number, 1 or more.';
  return v ? undefined : 'Required.';
};

/**
 * The menu is a thin layer: it only turns the user's answers into the arguments of the existing
 * commands and runs them through `run`, so it cannot behave differently from the command line.
 * `ui` is injected (clack in real use, a script in tests). A cancelled prompt (null) goes back one level.
 */
export async function runMenu({ ui, run, dir, home, env }) {
  const asked = (title, result, okTitle) => ui.show(result.code === 0 ? okTitle ?? title : title, result.text || '(nothing to report)', result.code !== 0);
  const exec = async (title, argv) => asked(title, await run(argv));
  const config = () => { try { return loadConfig(dir); } catch { return null; } };

  const pickTarget = async () => {
    const kind = await ui.select({ message: 'Which file?', options: [
      { value: 'claude', label: 'Claude Code', hint: resolveTarget({ name: 'claude' }, { home, env }) },
      { value: 'file', label: 'Another file…' },
    ] });
    if (kind === null) return null;
    if (kind === 'claude') return ['claude'];
    const file = await ui.text({ message: 'Path of the Markdown file' });
    return file ? ['--file', file] : null;
  };

  const install = async () => {
    const current = config();
    const answers = {};
    for (const [flag, key, label] of [
      ['--host', 'host', 'Hub SSH address (user@host)'],
      ['--gh-user', 'ghUser', 'GitHub user'],
      ['--unison-remote', 'unisonRemote', 'Path of the Unison binary on the hub'],
      ['--hub-home', 'hubHome', 'Home directory on the hub'],
    ]) {
      const value = await ui.text({ message: label, placeholder: EXAMPLES[key], initialValue: current?.values?.[key], validate: friendly(key) });
      if (value === null) return;
      answers[flag] = value.trim();
    }
    if (Object.values(answers).some((v) => !v)) { ui.show('Install', 'Every value is required.', true); return; }
    let targetArgs = [];
    if (!current?.targets?.length) {
      const picked = await pickTarget();
      if (!picked) return;
      targetArgs = picked[0] === 'claude' ? ['--target', 'claude'] : picked;
    }
    await exec('Install', ['install', ...Object.entries(answers).flat(), ...targetArgs]);
  };

  const sync = async () => {
    const mode = await ui.select({ message: 'Sync', options: [
      { value: 'preview', label: 'Preview', hint: 'show what would change, write nothing' },
      { value: 'apply', label: 'Apply', hint: 'a backup is taken first' },
    ] });
    if (mode) await exec('Sync', mode === 'preview' ? ['sync', '--dry-run'] : ['sync']);
  };

  const upgrade = async () => {
    const mode = await ui.select({ message: 'Upgrade', options: [
      { value: 'check', label: 'Check only', hint: 'new release? matching Unison?' },
      { value: 'check_sync', label: 'Check, then sync' },
    ] });
    if (mode) await exec('Upgrade', mode === 'check' ? ['upgrade'] : ['upgrade', '--sync']);
  };

  const backups = async () => {
    const action = await ui.select({ message: 'Backups', options: [
      { value: 'list', label: 'List snapshots' },
      { value: 'restore', label: 'Restore a snapshot' },
    ] });
    if (action === 'list') return exec('Backups', ['backup', 'list']);
    if (action !== 'restore') return undefined;
    const snaps = listSnapshots(dir);
    if (!snaps.length) { ui.show('Backups', 'No backups.', false); return undefined; }
    const id = await ui.select({ message: 'Which snapshot?', options: snaps.map((s) => ({ value: s.id, label: s.id, hint: `${s.manifest.files.length} file(s)` })) });
    if (!id) return undefined;
    const preview = await run(['restore', id, '--dry-run']);
    asked('Restore preview', preview);
    if (preview.code !== 0) return undefined;
    if (await ui.confirm({ message: 'Apply this restore? (the current files are snapshotted first)', initialValue: false })) await exec('Restore', ['restore', id]);
    return undefined;
  };

  const targets = async () => {
    const action = await ui.select({ message: 'Targets', options: [
      { value: 'list', label: 'List' }, { value: 'add', label: 'Add' }, { value: 'remove', label: 'Remove' },
    ] });
    if (action === 'list') return exec('Targets', ['target', 'list']);
    if (action === 'add') {
      const picked = await pickTarget();
      return picked ? exec('Targets', ['target', 'add', ...picked]) : undefined;
    }
    if (action === 'remove') {
      const current = config();
      if (!current) return exec('Targets', ['target', 'list']);
      const file = await ui.select({ message: 'Remove which target?', options: current.targets.map((t) => ({ value: resolveTarget(t, { home, env }), label: resolveTarget(t, { home, env }) })) });
      return file ? exec('Targets', ['target', 'remove', '--file', file]) : undefined;
    }
    return undefined;
  };

  const configuration = async () => {
    const action = await ui.select({ message: 'Configuration', options: [
      { value: 'show', label: 'Show' }, { value: 'set', label: 'Change a value' }, { value: 'targets', label: 'Targets' },
    ] });
    if (action === 'show') return exec('Configuration', ['config', 'show']);
    if (action === 'targets') return targets();
    if (action !== 'set') return undefined;
    const key = await ui.select({ message: 'Which value?', options: SETTING_KEYS.map((k) => ({ value: k, label: k })) });
    if (!key) return undefined;
    const current = config();
    const value = await ui.text({ message: `New value for ${key}`, placeholder: EXAMPLES[key], initialValue: String(key === 'backupKeep' ? current?.backupKeep ?? '' : setting(current, key) ?? ''), validate: friendly(key) });
    return value === null ? undefined : exec('Configuration', ['config', 'set', key, value]);
  };

  const uninstall = async () => {
    const preview = await run(['uninstall', '--dry-run']);
    asked('Uninstall preview', preview);
    if (preview.code !== 0) return;
    if (!(await ui.confirm({ message: 'Remove the rules block from these files? (a backup is taken first)', initialValue: false }))) return;
    const purge = await ui.confirm({ message: 'Also delete the saved config, all backups, the design engine and the html-skill copy? This cannot be undone.', initialValue: false });
    if (purge === null) return;
    await exec('Uninstall', purge ? ['uninstall', '--purge'] : ['uninstall']);
  };

  // Shows what the command would do, and runs it only after a yes.
  const installOrRemove = async (title, command, action) => {
    const preview = await run([command, action, '--dry-run']);
    asked(`${title} preview`, preview);
    if (preview.code !== 0 || !/^would be /m.test(preview.text)) return undefined;
    const message = action === 'install' ? 'Write these files? (a backup of the ones that change is taken first)' : 'Remove these from Claude Code? (a backup is taken first)';
    return await ui.confirm({ message, initialValue: false }) ? exec(title, [command, action]) : undefined;
  };

  const design = async () => {
    const action = await ui.select({ message: 'Design', options: [
      { value: 'build', label: 'Build the engine', hint: 'downloads the pinned gentle-shell release' },
      { value: 'install', label: 'Install in Claude Code', hint: 'needs the engine; shows a preview first' },
      { value: 'check', label: 'Check for a newer release', hint: 'changes nothing that is installed' },
      { value: 'uninstall', label: 'Uninstall from Claude Code', hint: 'keeps the engine' },
    ] });
    if (!action) return undefined;
    if (action === 'check') return exec('Design', ['design', 'check']);
    if (action === 'build') {
      const message = 'Download the pinned gentle-shell release and build its design engine? It can take a while, and installs nothing in Claude Code.';
      return await ui.confirm({ message, initialValue: false }) ? exec('Design', ['design', 'build']) : undefined;
    }
    return installOrRemove('Design', 'design', action);
  };

  const html = async () => {
    const action = await ui.select({ message: 'HTML pages', options: [
      { value: 'build', label: 'Get html-skill', hint: 'downloads the pinned release' },
      { value: 'install', label: 'Install in Claude Code', hint: 'needs html-skill; shows a preview first' },
      { value: 'uninstall', label: 'Uninstall from Claude Code', hint: 'keeps the copy of html-skill' },
    ] });
    if (!action) return undefined;
    if (action === 'build') {
      const message = 'Download the pinned html-skill release? It installs nothing in Claude Code.';
      return await ui.confirm({ message, initialValue: false }) ? exec('HTML pages', ['html', 'build']) : undefined;
    }
    return installOrRemove('HTML pages', 'html', action);
  };

  const skills = async () => {
    const action = await ui.select({ message: 'Skills', options: [
      { value: 'install', label: 'Install in Claude Code', hint: '/grilling, /grill-mvp and /versioning; shows a preview first' },
      { value: 'uninstall', label: 'Uninstall from Claude Code' },
    ] });
    return action ? installOrRemove('Skills', 'skills', action) : undefined;
  };

  const back = { value: 'back', label: 'Back' };

  const statusMenu = async (project) => {
    for (;;) {
      const channel = await ui.select({ message: 'Projects / ' + project.name + ' / Workflow status', options: [
        { value: 'all', label: 'Git and Unison' },
        { value: 'git', label: 'Git' },
        { value: 'unison', label: 'Unison' },
        back,
      ] });
      if (!channel || channel === 'back') return;
      const args = ['status'];
      if (channel !== 'all') args.push(channel);
      await exec('Workflow status — ' + project.name, [...args, '--path', project.path]);
    }
  };

  // Preview from --dry-run, then the same command for real.
  const flow = async (project, step, title) => {
    const argv = ['project', 'flow', step, project.path];
    const preview = await run([...argv, '--dry-run', '--json']);
    const answer = JSON.parse(preview.text);
    if (preview.code !== 0) return ui.show(title, answer.error, true);
    const { branch, commit, destination, uncommitted } = answer.data;
    const pull = step === 'pull';
    const lines = ['Branch: ' + branch + ' @ ' + commit.slice(0, 7)];
    if (!pull && uncommitted.length) lines.push('Not committed (will not be sent): ' + uncommitted.join(', '));
    lines.push(pull ? 'Brings: GitHub → hub → this checkout' : 'Sends to: ' + (step === 'publish' ? 'hub → GitHub' : 'hub'));
    lines.push('Hub: ' + destination);
    ui.show(title, lines.join('\n'), false);
    if (!(await ui.confirm({ message: pull ? 'Pull the default branch and switch to it?' : step === 'publish' ? 'Publish ' + branch + ' to GitHub?' : 'Push ' + branch + ' to the hub?', initialValue: false }))) return undefined;
    return exec(title, [...argv, '--expect', [destination, branch, commit].join(' ')]);
  };

  const projectMenu = async (project) => {
    for (;;) {
      const options = [{ value: 'status', label: 'Workflow status', hint: 'queries the configured hub over SSH' }];
      if (project.enabled !== false && !project.unavailable) {
        options.push({ value: 'push', label: 'Push to hub' }, { value: 'publish', label: 'Publish to GitHub' },
          { value: 'pull', label: 'Pull default branch' });
      }
      if (project.canRegister) options.push({ value: 'add', label: 'Register project' });
      if (project.enabled !== undefined) {
        options.push({ value: 'show', label: 'Inspect registration' });
        options.push(project.enabled ? { value: 'disable', label: 'Disable project' }
          : { value: 'enable', label: 'Enable project' });
      }
      options.push({ value: 'engram', label: 'Diagnose Engram', hint: 'local identity check' });
      options.push({ value: 'change', label: 'Change project' }, back);
      const registration = project.unavailable ? 'Registration unavailable'
        : project.enabled === undefined ? 'Not registered' : project.enabled ? 'Enabled' : 'Disabled';
      const action = await ui.select({
        message: 'Projects / ' + project.name + ' · ' + registration + ' · ' + project.path, options,
      });
      if (!action || action === 'back' || action === 'change') return action;
      if (action === 'status') {
        await statusMenu(project);
        continue;
      }
      if (['push', 'publish', 'pull'].includes(action)) {
        const titles = { push: 'Push to hub', publish: 'Publish to GitHub', pull: 'Pull default branch' };
        await flow(project, action, titles[action] + ' — ' + project.name);
        continue;
      }
      if (action === 'engram') {
        await exec('Engram — ' + project.name, ['doctor', 'engram', '--project', project.path]);
        continue;
      }
      const result = await run(['project', action, project.path]);
      asked('Registration', result);
      if (!result.code && action !== 'show') {
        const updated = await run(['project', 'show', project.path, '--json']);
        if (updated.code) asked('Registration', updated);
        else project = JSON.parse(updated.text).data;
      }
    }
  };

  const registered = async () => {
    for (;;) {
      const list = await run(['project', 'list', '--json']);
      if (list.code) return asked('Projects', list);
      const { projects } = JSON.parse(list.text).data;
      if (!projects.length) return ui.show('Projects', 'No projects found.', false);
      const options = projects.map(p => ({
        label: p.name, value: p.path, hint: (p.enabled ? '' : 'disabled · ') + p.path,
      }));
      const chosen = await ui.select({ message: 'Registered projects', options: [...options, back] });
      if (!chosen || chosen === 'back') return;
      const entry = projects.find(p => p.path === chosen);
      if (await projectMenu(entry) === 'change') return;
    }
  };

  const projects = async () => {
    for (;;) {
      const action = await ui.select({ message: 'Projects', options: [
        { value: 'current', label: 'Open current repository' },
        { value: 'path', label: 'Open by path' },
        { value: 'list', label: 'Registered projects' },
        { value: 'add', label: 'Register a checkout' },
        { value: 'discover', label: 'Discover in a folder' },
        back,
      ] });
      if (!action || action === 'back') return;
      if (action === 'list') {
        await registered();
        continue;
      }
      const folder = action === 'current' ? '.' : (await ui.text({
        message: action === 'discover' ? 'Discovery root' : 'Checkout path', placeholder: '.',
      }))?.trim();
      if (!folder) continue;
      if (action === 'discover') {
        const args = ['project', 'discover', folder];
        const result = await run(args);
        asked('Candidates', result);
        if (!result.code && await ui.confirm({ message: 'Register candidates and remember this root?', initialValue: false })) {
          await exec('Projects', [...args, '--apply']);
        }
        continue;
      }
      if (action === 'add') {
        const result = await run(['project', 'add', folder]);
        asked('Registration', result);
        if (result.code) continue;
      }
      try { await projectMenu(openCheckout(dir, folder)); }
      catch (error) { ui.show('Projects', error.message, true); }
    }
  };

  // Enabled registered projects only; returns a folder or undefined.
  const pickProject = async () => {
    const list = await run(['project', 'list', '--json']);
    if (list.code) { asked('Projects', list); return undefined; }
    const options = JSON.parse(list.text).data.projects.filter(p => p.enabled)
      .map(p => ({ label: p.name, value: p.path, hint: p.path }));
    if (!options.length) { ui.show('Projects', 'No enabled registered projects.', false); return undefined; }
    const chosen = await ui.select({ message: 'Registered projects', options: [...options, back] });
    return chosen && chosen !== 'back' ? chosen : undefined;
  };

  const doctor = async () => {
    await exec('Engram', ['doctor','engram']);
    for (;;) {
      const action = await ui.select({ message:'Doctor — Engram', options:[
        {value:'fix',label:'Review fixes'},
        {value:'remote',label:'Check remote (HTTP and SSH)'},
        {value:'project',label:'Check a project'},
        {value:'projects',label:'Check all registered projects'},
        {value:'again',label:'Run again'},
        {value:'back',label:'Back'},
      ] });
      if (!action || action === 'back') return;
      const args = ['doctor','engram'];
      if (action === 'project') {
        const folder = await pickProject();
        if (!folder) continue;
        args.push('--project', folder);
      } else if (action !== 'again') args.push('--' + action);
      asked('Engram', await run(args,ui));
    }
  };
  const actions = { install, sync, upgrade, doctor, backups, config: configuration, projects, design, html, skills, uninstall };
  ui.intro('fudou-ryouho-workflow');
  for (;;) {
    const choice = await ui.select({ message: 'What do you want to do?', options: [
      { value: 'install', label: 'Install / reconfigure' },
      { value: 'sync', label: 'Sync the rules' },
      { value: 'upgrade', label: 'Check for updates' },
      { value: 'doctor', label: 'Doctor' },
      { value: 'backups', label: 'Backups and restore' },
      { value: 'config', label: 'Configuration' },
      { value: 'projects', label: 'Projects' },
      { value: 'design', label: 'Design' },
      { value: 'html', label: 'HTML pages' },
      { value: 'skills', label: 'Skills' },
      { value: 'uninstall', label: 'Uninstall' },
      { value: 'exit', label: 'Exit' },
    ] });
    if (choice === null || choice === 'exit') break;
    try { await actions[choice](); } catch (err) { ui.show(choice, `Error: ${err.message}`, true); }
  }
  ui.outro('Bye');
  return 0;
}
