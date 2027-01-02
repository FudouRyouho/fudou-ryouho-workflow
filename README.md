# fudou-ryouho-workflow

A small CLI that keeps one block of agent rules in sync across rule files such as Claude Code's `CLAUDE.md`. It owns a personal workflow ("sync-bare": PC <-> hub <-> GitHub, with Unison for files Git ignores) and makes it reproducible on a new machine.

## Status

Version 0.14.1 updates html-skill to v0.2.0, which generates code and diagrams with nothing to install. Version 0.14.0 adds `flow clean`, which deletes merged branches on GitHub, the hub and the PC, and `flow release`, which tags and releases a merged commit; `/skill-workflow` now asks for one approval per delivery (see [docs/release.md](docs/release.md)). Version 0.13.0 adds `skills install`, with the optional `/grilling`, `/grill-mvp` and `/versioning` skills, and `html`, which keeps a pinned copy of html-skill to generate offline HTML pages. Version 0.12.0 adds `project setup`, which connects a PC to a hub that already exists and pulls its private files. Version 0.11.1 fixes the Unison preview of `status`, which now works with the `ssh` of Git for Windows and on large projects. Version 0.11.0 closes gaps found setting up the hub: the guide covers a second PC, `flow pull` lists the files it removed from disk, `Manifest Blocked` names the path, and the Unison sync leaves out `.env` and Claude settings. Version 0.10.0 fixes the findings of an audit: `restore --latest` can be repeated, text outside the block is kept, more writes are refused before they happen and errors name what failed (see [docs/release.md](docs/release.md)). Version 0.9.0 blocks the local Engram store in remote mode (`doctor engram --fix`) and adds `engram save <file>`; it refuses to write what it cannot do safely, refuses option values that are missing or start with `--`, and reports what changed when a command fails halfway. Version 0.8.0 adds Design to the menu and `design check --json`, follows `CLAUDE_CONFIG_DIR` for the Claude rules and skill, and fixes a menu that ignored the keyboard after Esc on a Windows console. Version 0.7.0 delivers branches with `flow`, installs the `/skill-workflow` skill for Claude Code, and adds the `design` module, which serves the gentle-shell design canvas to Claude Code (see [docs/flows/design-engine.md](docs/flows/design-engine.md)); where the skill is installed, the rules block in `CLAUDE.md` is shorter. Version 0.6.0 gives every `--json` command one envelope (see [docs/json.md](docs/json.md)) and adds `--json` to `status`, `doctor`, `upgrade` and `config show`; it changes the JSON of the `project` commands. Version 0.5.1 fixes piped prompts and makes file writes atomic, and declares Node 22 or newer. Version 0.5.0 separates global and project diagnosis: `doctor engram --project` and `--projects` check the Engram identity of registered projects, and `docs/architecture.md` maps the CLI. Version 0.4.0 added remote Engram diagnostics and selective MCP repair for Codex and Claude Code. Pi is diagnostic-only. Local project management and read-only Git and Unison status remain available.

## How it works

The CLI injects a rules block between two markers and leaves the rest of the file as it was (with the
Claude target it also installs the [`/skill-workflow` skill](#documentation) in its own directory):

```
<!-- fudou-ryouho-workflow:sync-bare -->
...rules rendered from modules/sync-bare/...
<!-- /fudou-ryouho-workflow:sync-bare -->
```

- Idempotent: running `sync` twice changes nothing the second time. `install` followed by `uninstall` returns a file byte for byte, except at the end of the file: appending the block drops trailing blank lines, and a file without a final newline gains one. Line endings and trailing spaces outside the block are kept.
- Before a run changes existing files, one snapshot of them is written to `~/.fudou-ryouho-workflow/backups/<id>/` with a `manifest.json` (original path, sha256, size, CLI version). If the snapshot fails, nothing is written. The newest 10 snapshots are kept (`backupKeep` in `config.json`); directories without a manifest are left alone.
- If `sync`, `install`, `uninstall`, `restore`, `upgrade --sync`, `design install|uninstall` or `html install|uninstall` fails after it started writing, it names the file and the cause, lists what changed and what did not, and gives the `restore <id>` command that undoes it. It does not roll back by itself, and says what `restore` cannot undo: created files, the Windows user variable and what `--purge` deleted.
- A target is one file: the same path given twice, or under another capitalisation on Windows, is saved once. `target add` and `install` refuse a directory.
- `sync`, `install`, `uninstall` and `restore` refuse to rewrite a file that has another hard link, before writing anything: the other name would be left with the old content.
- Malformed markers (orphan, duplicated, reversed) make the CLI refuse to write.
- Rule templates contain placeholders. Your own values (host, GitHub user, Unison path, hub home directory) are asked at `install`, stored in `~/.fudou-ryouho-workflow/config.json` and never committed.

## Install

Once a release exists (see [docs/release.md](docs/release.md)):

```sh
npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.14.1
```

From a clone, run the commands below with `node bin/fudou-ryouho-workflow.js` instead of `fudou-ryouho-workflow`.

## Interactive menu

Run the command with no arguments in a terminal:

```sh
fudou-ryouho-workflow
```

It offers Install / reconfigure, Sync (preview or apply), Check for updates, Backups and restore, Doctor, Configuration, Projects, Design, HTML pages, Uninstall and Exit. The menu only asks questions and then runs the same commands listed below, so it behaves exactly like the command line. Destructive steps (restore, uninstall, purge) and the design ones that write ask for confirmation, with "No" as the default, and show a preview first, except building the design engine, which only says what it will do. Esc or Ctrl+C goes back.

The menu needs a real terminal. Where there is none (a pipe, a script, some Git Bash windows) the command prints the help text instead, as it always did; use the commands or another terminal.

## Usage

```sh
fudou-ryouho-workflow install --target claude
fudou-ryouho-workflow sync --dry-run
fudou-ryouho-workflow sync
fudou-ryouho-workflow upgrade
```

| Command | What it does |
|---|---|
| `install` | Asks for your values and targets (`--target claude` or `--file <path>`), saves them and runs a sync. |
| `project status [name or path] [git or unison]` | [Inspect a project](#inspect-a-project-from-any-directory) from anywhere; add `--json` for structured results. |
| `project setup [path] [--dry-run]` | [Connect this PC to an existing hub](#connect-this-pc-to-an-existing-hub) and pull its private files. |
| `project flow push\|publish\|pull [name or path] [--dry-run] [--json]` | `flow` for a registered project or a path, from anywhere. A disabled project selected by name is refused. |
| `project flow merge <pr> [name or path] --head <commit>` | `flow merge` for a registered project or a path. |
| `flow merge <pr> --head <commit> [--no-checks]` | Merge a pull request only if its head is the audited commit and every check is green; `--no-checks` accepts one that has no checks. Never deletes a branch. |
| `flow clean [<branch>...] [--path <checkout>] [--dry-run] [--json]` | Without names, lists the branches already merged and deletes nothing. With names, deletes them on GitHub, the hub and the PC. A branch with a copy that holds something not merged is left everywhere. See [delivery flow](docs/flows/flow-delivery.md#clean). |
| `flow release <tag> --commit <commit> --notes-file <file>\|--generate-notes [--no-checks]` | Creates the tag and the GitHub release on a merged commit whose checks are green, then brings the tag to the hub and the PC. See [delivery flow](docs/flows/flow-delivery.md#release). |
| `flow pull [--path <checkout>] [--dry-run] [--json]` | Brings the default branch from GitHub to the hub, then fast-forwards the PC and switches to it. |
| `status` | Inspect Git and Unison together. Each section retains its own evidence; exit 2 if incomplete, 1 if neither can start. |
| `status unison` | Compare private manifests and preview pending actions. See [Unison status](#inspect-private-synchronization). |
| `status git` | Compare the active branch with the hub and its last-known GitHub ref. See [Git status](#inspect-git-synchronization). |
| `flow push\|publish [--path <checkout>] [--dry-run] [--json]` | Sends the current branch to the hub; `publish` then sends it from the hub to GitHub. Never forces. See [delivery flow](docs/flows/flow-delivery.md). |
| `sync [--dry-run]` | Re-renders the block from the saved config, updates every target and, with the Claude target, the skill files. |
| `config path\|show\|get <key>\|set <key> <value>` | Reads and edits `config.json`. Keys: `host`, `ghUser`, `unisonRemote`, `hubHome`, `backupKeep` and the `engram.*` settings. `set` applies the same validation as `install` and writes nothing on invalid input. `host` takes no port (set it in `~/.ssh/config`); Engram also needs `hubHome` as a full path, without `~`. Run `sync` afterwards. A corrupt config is reported with its path. |
| `target list\|add\|remove claude\|--file <path>` | Manages where the block is written. `--file` paths are stored absolute. Removing a target leaves the block already written there in place. |
| `uninstall [--dry-run] [--purge] [--target claude\|--file <path>]...` | Removes only the rules block from the targets (the configured ones, or just the ones you name; no config needed then). Everything else in the files is left as it was, and the target files are never deleted. With the Claude target it also removes the files of the installed skill. Changed files are snapshotted first, so `restore --latest` undoes it. If any target has malformed markers nothing is written. Without `--target` or `--file`, or with `--purge`, it also removes the Engram block that `doctor engram --fix` installed. `--purge` also deletes `config.json`, the snapshots in `backups/`, the design engine and the html-skill copy from the data directory (nothing else, and the directory only if it ends up empty); the backups are gone with it. |
| `engram save <file> --title <t>` | Saves a whole file to the hub memory, without the local `engram` CLI. See [memories stay on the hub](docs/engram.md#memories-stay-on-the-hub). |
| `design build` | Fetches a pinned [gentle-shell](https://github.com/Gentleman-Programming/gentle-shell) release and builds its design engine in the data directory. Needs Node 22.13+. See [design engine](docs/flows/design-engine.md). |
| `design check [--json]` | Says what the latest gentle-shell release changes in the design module, and which text patches would stop matching. Never moves the pin or changes what is installed; it may download the pinned release to the data directory. See [design engine](docs/flows/design-engine.md#moving-the-pin). |
| `design install\|uninstall [--dry-run]` | Adds or removes the design skills and the `design` MCP server in Claude Code. Needs `design build` first. See [design engine](docs/flows/design-engine.md#install). |
| `design mcp` | Serves the design tools, the canvas and its inbox to an agent over stdio. The agent starts it. See [design engine](docs/flows/design-engine.md#serve). |
| `html build` | Fetches a pinned [html-skill](https://github.com/FudouRyouho/html-skill) release, which generates offline HTML pages, into the data directory. See [html-skill](docs/flows/html-skill.md). |
| `html install\|uninstall [--dry-run]` | Adds or removes the html-skill skill in Claude Code. Needs `html build` first. See [html-skill](docs/flows/html-skill.md#install). |
| `skills install\|uninstall [--dry-run]` | Adds or removes the optional skills in Claude Code: `/grilling`, `/grill-mvp` and `/versioning`. See [optional skills](docs/flows/rules-sync.md#optional-skills). |
| `backup list` | Lists the snapshots (newest first) with the files each one holds. |
| `restore <id>\|--latest [--dry-run]` | Puts the files of a snapshot back at their original paths. It verifies every file against its checksum first and refuses the whole restore on any mismatch. Files that would change are snapshotted first, so a restore can be undone with `restore <id>` of the "pre-restore" snapshot. `--latest` skips those, so repeating it changes nothing. `restore` never removes a file: one that a command created, or that `restore` recreated, stays. `--latest` refuses, naming it, when the newest snapshot is damaged. Works without a config. Run `sync` afterwards if you want the current rules back. |
| `upgrade [--sync]` | Check only: compares the installed version with the latest GitHub release (prints the install command, never runs it) and the local Unison version with the one in your configured remote path. Never contacts the hub. With `--sync` it then runs `sync`. |

In Git Bash, flags whose value starts with `/` are rewritten to Windows paths. Prefix the command with `MSYS_NO_PATHCONV=1` or let `install` ask for the values; `install` refuses non-POSIX hub paths.

Targets: `claude` is `~/.claude/CLAUDE.md`, or `CLAUDE.md` in the folder of `CLAUDE_CONFIG_DIR` when that variable is set, as in Claude Code. Each folder is separate: run the commands with the same value the sessions use. `--file` takes any Markdown path.

Tests: `npm test` (Node 22+). They create many small git repositories in the temporary folder, so they are much slower when it is on a mechanical disk: point `TEMP` and `TMP` (`TMPDIR` on Linux) to a folder on an SSD for that run. Heavy dependencies are loaded only where they are used: [`@clack/prompts`](https://github.com/bombshell-dev/clack) by the menu, and the [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) with `zod` by `design mcp`.

### Manage local projects

A project is a Git checkout, including one without a remote, commits or a
Unison manifest. The local registry is `projects.json` in the CLI data
directory, independent of installation settings. No agents or hub are needed.

```sh
fudou-ryouho-workflow project add . --name study
fudou-ryouho-workflow project discover ~/projects ~/experiments
fudou-ryouho-workflow project discover ~/projects ~/experiments --apply
fudou-ryouho-workflow project list --json
fudou-ryouho-workflow project show study
fudou-ryouho-workflow project disable study
fudou-ryouho-workflow project enable study
```

Discovery previews immediate child repositories only. Use `--apply` to add
candidates and remember those roots; omit roots on later runs to reuse them.
Bare repositories and linked worktrees are reported but not added. Register
exceptions by path. Adding a path twice keeps its enabled state. Missing
directories stay registered. Disabling never modifies a checkout.

A recognized hub origin supplies the default name; otherwise the directory
name is a local label, not proof of a remote. If names or origin URLs collide,
select an absolute path or a path beginning with `./`. Use `--json` for
machine-readable results without remote URLs; the shape is described in
[docs/json.md](docs/json.md).

### Connect this PC to an existing hub

For a GitHub clone whose hub repository and `sync` folder already exist:

```sh
fudou-ryouho-workflow project setup [path] [--dry-run]
```

It points `origin` to the hub, pulls the paths of the hub `.unison-paths`, compares path and size of every file, writes `.engram/config.json` and registers the project. It asks before writing, so it needs a terminal. The pull only creates files: it never changes the hub or a file of this PC, so it cannot restore what you deleted here, and it warns that the next normal sync deletes that from the hub. An edit of the same size that keeps the date is not detected. `.env` and Claude settings are left out; it prints the `scp` commands. It does not create a hub: use `/skill-workflow` for that.

### Inspect a project from any directory

```sh
fudou-ryouho-workflow project status study
fudou-ryouho-workflow project status study git
fudou-ryouho-workflow project status study unison --json
fudou-ryouho-workflow doctor engram --project study
fudou-ryouho-workflow project status ./another-checkout
fudou-ryouho-workflow status git --path ./another-checkout
```

Use a registered name, an explicit checkout path, or omit the selector inside a
checkout. An explicit path does not need registration. Use a path for a project
named `git` or `unison` to avoid the channel keyword. Only selection by name reads the registry and requires an enabled entry.
Both commands accept the current checkout or a path even if the registry is invalid. The name in the diagnostic comes from
the actual hub origin, not a registry alias.

Unlike local `list`, `show` and `discover`, **status queries the configured hub
over SSH**. Without a channel it runs both summaries, retaining partial results.
GitHub is not contacted. The Engram identity of a project is not a status
channel: use `doctor engram --project <name or path>` (local, no SSH or HTTP). JSON reports include the exit code and the selected
sections; a missing comparison has a reason, not zero counts. For the current
checkout, standalone `status`, `status git` and `status unison` remain available
without consulting the registry. Append `--path <checkout>` to any of the three
to inspect another checkout.

The interactive menu always starts at the main menu. Under **Projects**, choose
**Open current repository**, **Open by path**, or **Registered projects**.
Opening a checkout is local. Only selecting a workflow status channel, or
confirming **Push to hub**, **Publish to GitHub** or **Pull default branch**,
contacts the hub. They show the branch first and default to not continuing; they
are hidden for a disabled project. After a check, select another channel or go back to the same project.
Registration changes refresh the project menu. **Change project** returns to
Projects; **Back** or cancel goes up one level. Discovery asks before applying.

### Inspect private synchronization

Run `fudou-ryouho-workflow status unison` from the checkout. It requires a matching
hub origin, configured `host`, `hubHome` and `unisonRemote`, and existing Unison
history on both sides. It does not query Git history or GitHub.

```text
Project: study
Unison
  Manifest     Synchronized
  Files        ↑ 1  ↓ 1  Conflicts: 1
```

↑ means PC to hub, ↓ hub to PC. These are **proposed actions**, including
deletions. A directory action may cover multiple files. Conflicts are separate.
A divergent manifest stops the check before any file preview. The command
does not show a diff, propagate changes or initialize missing histories.

Exit `0` means a completed inspection, even with conflicts. Exit `2` means
inspection was blocked or incomplete. Exit `1` means invalid usage, configuration
or repository context. See [Unison inspection](docs/unison.md#read-only-status)
for the supported environment and limitations.

### Inspect Git synchronization

Run `fudou-ryouho-workflow status git` inside the checkout. It uses the active
branch, even when it is not `main`. Configure the CLI host first. The origin
must point to that host's `projects/<name>/<name>.git` (relative to the SSH
home, or absolute under the configured `hubHome`).

```text
Project: study
Branch: master
Git
  PC ↔ Hub      ↑ 1 commit  ↓ 0 commits  Ahead
  Hub ↔ GitHub  ↑ 0 commits  ↓ 0 commits  Synchronized (last known; GitHub not queried)
```

↑ counts commits unique to the left side; ↓ counts commits unique to the right.
Both nonzero means diverged, not a prediction about merge conflicts.
The second row uses the hub's cached `github/<branch>` only. It may be stale.

The CLI makes one noninteractive SSH query with strict host verification,
without SSH agent or multiplexed connection reuse. It reads reachable commit
IDs from the hub, not file contents. It never fetches, updates refs, runs
Unison or contacts GitHub. Shallow history, unavailable refs or a failed
query can leave a row incomplete (30 seconds and 16 MiB per process).

Exit codes: `0` both comparisons available, even with pending commits;
`2` missing or incomplete evidence (other results are retained); `1` invalid
usage, configuration or repository context. Diagnostics go to stdout.

## Documentation

- [docs/overview.md](docs/overview.md): goal, principles, components, document map.
- [docs/architecture.md](docs/architecture.md): maintainer map of commands, layers, state and menus, with a flow per responsibility.
- `modules/sync-bare/rules.md`: the rules template, the source of truth for commands.
- `modules/skill-workflow/`: the `/skill-workflow` skill. `install` and `sync` write it to
  `~/.claude/skills/skill-workflow/` (or under `CLAUDE_CONFIG_DIR`) when the Claude target is configured; only you can invoke it.
  `uninstall` removes its files, and a skill of that name that the CLI did not write is left alone.
  Where it is installed, the Claude `CLAUDE.md` gets the short block of
  `modules/sync-bare/rules-claude.md`, which only proposes the skill; other targets keep the
  full rules.
- `modules/grilling/`, `modules/grill-mvp/` and `modules/versioning/`: the optional skills. Only `skills install` writes them.

## Credits

The marker-section idea comes from [gentle-ai](https://github.com/Gentleman-Programming/gentle-ai) (MIT), which injects managed sections into agent rule files. This project reimplements the concept in a much smaller form and shares no code with it.

`/grilling` comes from [mattpocock/skills](https://github.com/mattpocock/skills) (MIT); its license is in `modules/grilling/LICENSE.md`.

## License

MIT, see [LICENSE](LICENSE).

## Remote Engram (v0.4.0)

Run `fudou-ryouho-workflow doctor` for local diagnostics. Use `doctor engram --project <name or path>` or `--projects` to check the Engram identity of one or every registered project (local only), `doctor engram --remote` for explicit HTTP/SSH checks, or `doctor engram --fix` to review and repair selected Codex and Claude MCP entries and to block the local `engram` store. The interactive menu offers the same flow under Doctor. Selection is per run, independent of Markdown targets. Pi is diagnostic-only. See [configuration and recovery](docs/engram.md).
