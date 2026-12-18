# fudou-ryouho-workflow

A small CLI that keeps one block of agent rules in sync across rule files such as Claude Code's `CLAUDE.md`. It owns a personal workflow ("sync-bare": PC <-> hub <-> GitHub, with Unison for files Git ignores) and makes it reproducible on a new machine.

## Status

Version 0.2.0 (released on GitHub). Scope: Claude Code on Windows. Other agents (Pi) and Linux come later, once this path is fully tested.

## How it works

The CLI injects a rules block between two markers and never touches anything outside them:

```
<!-- fudou-ryouho-workflow:sync-bare -->
...rules rendered from modules/sync-bare/...
<!-- /fudou-ryouho-workflow:sync-bare -->
```

- Idempotent: running `sync` twice changes nothing the second time. `install` followed by `uninstall` returns a file byte for byte, except that trailing blank lines at the end of the file are normalized when the block is appended.
- Before a run changes existing files, one snapshot of them is written to `~/.fudou-ryouho-workflow/backups/<id>/` with a `manifest.json` (original path, sha256, size, CLI version). If the snapshot fails, nothing is written. The newest 10 snapshots are kept (`backupKeep` in `config.json`); directories without a manifest are left alone.
- Malformed markers (orphan, duplicated, reversed) make the CLI refuse to write.
- Rule templates contain placeholders. Your own values (host, GitHub user, Unison path, hub home directory) are asked at `install`, stored in `~/.fudou-ryouho-workflow/config.json` and never committed.

## Install

Once a release exists (see [docs/release.md](docs/release.md)):

```sh
npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.2.0
```

From a clone, run the commands below with `node bin/fudou-ryouho-workflow.js` instead of `fudou-ryouho-workflow`.

## Interactive menu

Run the command with no arguments in a terminal:

```sh
fudou-ryouho-workflow
```

It offers Install / reconfigure, Sync (preview or apply), Check for updates, Backups and restore, Configuration, Uninstall and Exit. The menu only asks questions and then runs the same commands listed below, so it behaves exactly like the command line. Destructive steps (restore, uninstall, purge) show a preview and ask for confirmation, with "No" as the default. Esc or Ctrl+C goes back.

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
| `sync [--dry-run]` | Re-renders the block from the saved config and updates every target. |
| `config path\|show\|get <key>\|set <key> <value>` | Reads and edits `config.json`. Keys: `host`, `ghUser`, `unisonRemote`, `hubHome`, `backupKeep`. `set` applies the same validation as `install` and writes nothing on invalid input. Run `sync` afterwards. A corrupt config is reported with its path. |
| `target list\|add\|remove claude\|--file <path>` | Manages where the block is written. `--file` paths are stored absolute. Removing a target leaves the block already written there in place. |
| `uninstall [--dry-run] [--purge] [--target claude\|--file <path>]...` | Removes only the rules block from the targets (the configured ones, or just the ones you name; no config needed then). Everything else in the files is left as it was, and the files are never deleted. Changed files are snapshotted first, so `restore --latest` undoes it. If any target has malformed markers nothing is written. `--purge` also deletes `config.json` and `backups/` from the data directory (nothing else, and the directory only if it ends up empty); the backups are gone with it. |
| `backup list` | Lists the snapshots (newest first) with the files each one holds. |
| `restore <id>\|--latest [--dry-run]` | Puts the files of a snapshot back at their original paths. It verifies every file against its checksum first and refuses the whole restore on any mismatch. Files that would change are snapshotted first, so a restore can be undone by restoring the "pre-restore" snapshot. Works without a config. Run `sync` afterwards if you want the current rules back. |
| `upgrade [--sync]` | Check only: compares the installed version with the latest GitHub release (prints the install command, never runs it) and the local Unison version with the one in your configured remote path. Never contacts the hub. With `--sync` it then runs `sync`. |

In Git Bash, flags whose value starts with `/` are rewritten to Windows paths. Prefix the command with `MSYS_NO_PATHCONV=1` or let `install` ask for the values; `install` refuses non-POSIX hub paths.

Targets: `claude` is `~/.claude/CLAUDE.md`; `--file` takes any Markdown path.

Tests: `npm test` (Node 20.12+). The only runtime dependency is [`@clack/prompts`](https://github.com/bombshell-dev/clack), used by the menu alone; it is loaded only when the menu opens, so the commands run without it.

## Documentation

- [docs/overview.md](docs/overview.md): goal, principles, components, document map.
- `modules/sync-bare/rules.md`: the rules template, the source of truth for commands.

## Credits

The marker-section idea comes from [gentle-ai](https://github.com/Gentleman-Programming/gentle-ai) (MIT), which injects managed sections into agent rule files. This project reimplements the concept in a much smaller form and shares no code with it.

## License

MIT, see [LICENSE](LICENSE).
