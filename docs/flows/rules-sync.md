# Flow: rules sync

Commands: `install`, `sync`, `uninstall`, `backup`, `restore`, `upgrade`, `skills`.
Modules: `cli.js`, `sync.js`, `uninstall.js`, `backup.js`, `markers.js`,
`render.js`, `targets.js`, `upgrade.js`, `config.js`, `skills-cmd.js`. Back to the
[architecture map](../architecture.md).

The responsibility: keep one marker-delimited block of rules inside each agent
file, change nothing outside the markers, and snapshot every file before it is
overwritten or removed. With the Claude target it also owns the files of
[the skill](#the-skill).

## install

The config is saved only after the sync succeeded.

```mermaid
flowchart TD
  start([install]) --> flags["Read flags<br/>--host --gh-user --unison-remote --hub-home<br/>--target --file"]
  flags --> missing{"Value missing?"}
  missing -- yes --> ask["Ask interactively"]
  missing -- no --> check
  ask --> check["validateSetting<br/>unisonRemote and hubHome"]
  check --> known{"Targets known?"}
  known -- "no" --> askt["Ask for targets"]
  known -- "yes" --> sync
  askt --> any{"At least one?"}
  any -- "no" --> fail(["Exit 1: a target is required"])
  any -- "yes" --> sync["syncAll"]
  sync --> save["saveConfig"]
  save --> done([Report each file])
```

## sync

```mermaid
flowchart TD
  start(["sync [--dry-run]"]) --> cfg{"config.json exists?"}
  cfg -- no --> stop(["Exit 1: run install"])
  cfg -- yes --> render["renderModule and skillPlan<br/>modules/ + OS template + values"]
  render --> plan["For each target:<br/>resolveTarget, read file, injectSection"]
  plan --> skill["Claude target: add the skill files"]
  skill --> need{"Dry run, or nothing changed?"}
  need -- yes --> rep(["Report: unchanged, created, updated<br/>(would be, when dry run)"])
  need -- no --> snap["createSnapshot of the existing files that change"]
  snap --> write["Write the files<br/>(temporary file, then rename)"]
  write --> prune["pruneSnapshots (backupKeep)"]
  prune --> rep
```

New files have nothing to snapshot. A file that is not UTF-8 text is refused
before anything is written. Malformed markers are refused by
`injectSection` before anything is written.

## uninstall

```mermaid
flowchart TD
  start(["uninstall [--dry-run] [--purge]"]) --> targets["Targets from --target/--file or config.json"]
  targets --> plan["injectSection with empty content<br/>removes only the block"]
  plan --> dry{"Dry run?"}
  dry -- yes --> rep([Report what would be removed])
  dry -- no --> snap["createSnapshot"]
  snap --> write["Write the files"]
  write --> purge{"--purge?"}
  purge -- no --> rep2([Report])
  purge -- yes --> del["Delete config and all backups<br/>cannot be restored"]
  del --> rep2
```

## backup and restore

`backup list` prints snapshots, newest first. `restore` takes one snapshot id or
`--latest`, snapshots the current files (`pre-restore`) so the restore can be
undone, then copies the saved files back. `--latest` skips the `pre-restore`
snapshots, so repeating it changes nothing; undo a restore with its id. Files that
a command created are not removed. `--dry-run` only reports.

## upgrade

```mermaid
flowchart TD
  start(["upgrade [--sync]"]) --> rel["checkCli: latest GitHub release vs this version"]
  rel --> uni["checkUnison: local unison -version vs the version in unisonRemote"]
  uni --> flag{"--sync?"}
  flag -- no --> done([Report; nothing is installed or written])
  flag -- yes --> sync["syncAll"]
  sync --> done
```

`upgrade` never installs a release; it prints the `npm install -g` command.

## The skill

`sync` also writes `modules/skill-workflow/` to `~/.claude/skills/skill-workflow/`,
or to the same path under `CLAUDE_CONFIG_DIR` when that variable is set,
when a configured target is the Claude `CLAUDE.md` (`skill.js`). It renders the
same placeholders and snapshots the files it replaces. `uninstall` removes only
the skill files and keeps anything else in that directory. A `skill-workflow`
without the CLI marker is reported as skipped and never touched.

With the skill installed, the Claude target gets `modules/sync-bare/rules-claude.md`
instead of the full rules. The trigger phrases live on only in the other targets.

## Optional skills

`sync` never writes these. `skills install` copies them from `modules/` to the
`skills` folder of Claude Code, all three together because `/grill-mvp` reads
`/grilling`:

| Skill | What it does |
|---|---|
| `/grilling` | Interviews you about a plan, in rounds. From [mattpocock/skills](../../modules/grilling/UPSTREAM.md), MIT. |
| `/grill-mvp` | The same interview, to cut an idea down to its MVP. |
| `/versioning` | Defines the versioning rules of a project, or prepares a release with them. |

Only the user can start them. Every installed file ends with the CLI mark, so an
update or `skills uninstall` touches only marked files, with a backup first. A
skill of the same name without the mark is skipped; the others are still
installed. After updating the CLI, run `skills install` again.

They work without this CLI's data, so `uninstall --purge` leaves them and says so.
