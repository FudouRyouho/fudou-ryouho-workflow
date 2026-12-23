# Remote Engram

FRW manages the desired transport settings, not the Engram database, runtime,
SSH tunnel or session lifecycle. This workflow targets Windows clients and a
POSIX HUB. Use a trusted installation of FRW in a stable location.

## Configure

Use Configuration → Change a value, or follow [setup](setup.md#optional-remote-engram-settings).
The existing host must be a trusted SSH destination and hubHome an absolute
POSIX path. Use the remote executable's absolute path. The launcher expects
the remote store at hubHome/.engram. Use an existing tunnel for the HTTP
endpoint. FRW does not install tools, persist credentials or set ENGRAM_URL.

## Diagnose

    fudou-ryouho-workflow doctor
    fudou-ryouho-workflow doctor engram
    fudou-ryouho-workflow doctor engram --remote
    fudou-ryouho-workflow doctor engram --project <name|path>
    fudou-ryouho-workflow doctor engram --projects

The first two commands stay local and global: they inspect user configuration
and tools, never a repository. `--project` checks one repository (a registered
name, or any path) and `--projects` every registered, enabled project: each row
says whether Engram has a verified identity there (a Git remote or an Engram
config), never opens SSH or HTTP, and never repairs. A disabled project is
skipped; a missing path is an issue. Only --remote
resolves the identity of the current directory, to build its SSH probe.
Without engram.mode set to remote the checks are skipped; the command says
whether Engram is not configured or off and lists the `config set` commands for
the settings still missing. A missing, disabled or unconfigured integration is
not a request to install one. Checks report ok, issue, skipped or unknown. Exit 0 means the command ran, not that all
checks passed. An invalid command, incomplete remote settings or a failed
repair returns 1.

Only --remote (Doctor → Check remote) contacts the configured HTTP /health
endpoint and attempts SSH. The SSH probe runs the desired MCP transport and
requests mem_current_project. This checks the proposed connection, not the
running agent. A successful MCP probe is not evidence of hook registration.
Do not infer a broken hook from an unknown result.

The packaged launcher calls engram hook resolve-hook-project with the agent's
working directory (tested resolver: Engram 3.7.2). An unverified project or a
basename fallback stops before SSH. Start agents in a verified repository.
No projects.json entry is required. The launcher passes --project to the HUB
and inherits stdio. It requires Node, Engram and SSH on the client and an
already trusted host key. jq is relevant to hooks, not the transport itself.

## Repair

    fudou-ryouho-workflow doctor engram --fix

1. Close clients that may rewrite their settings. Inspect the detected user
   configuration files. The CLI accepts comma-separated names. The menu uses
   Doctor → Review fixes and a multi-select. Choose again on every run.
2. Check the proposed paths. Confirm with yes in the CLI or explicitly accept
   the menu prompt. No selection or cancellation leaves files alone.
3. FRW snapshots existing files, updates the selected entries and checks them
   again. A clean second run needs no backup. A stale plan must be rerun.
4. Restart affected clients. Confirm the project inside each client, and
   check host registration separately. Recheck after external configuration
   tools run; FRW never watches or intercepts them.

Supported files are CODEX_HOME/config.toml (default ~/.codex/config.toml)
and ~/.claude.json (or CLAUDE_CONFIG_DIR/.claude.json). Detection is based
on existing files, not executable discovery. FRW can add a missing entry or
replace a recognized local MCP, matching direct SSH command or prototype.
A launcher entry written by another FRW installation (for example the repo
checkout versus the global npm copy) is reported ok while its file exists, and
offered for replacement when that file is missing.
Explicitly disabled entries are skipped without prompting or creating a backup.
Unrecognized transports and unsupported TOML layouts are left for review.
Claude JSON may be reformatted. Pi only reports the process ENGRAM_URL when
its agent directory exists. FRW never installs a second Pi MCP, rewrites
hooks or changes Markdown targets.

## Recovery and removal

Backups may contain private agent settings. Keep the FRW data directory
private and outside synchronized folders. Use backup list and restore <id>
--dry-run before restore <id>. Snapshots restore complete files: compare any
changes made since the repair first. Retention is shared with rule backups.
If an update fails, check the reported backup before restarting clients.

The entry references the installed FRW package and its configuration by
absolute path. Before removing or relocating FRW, restore or manually
remove the managed entries. Turning the mode off does not remove them.
An uninstall of Markdown rules does not uninstall MCP integrations.

## Memories stay on the hub

The `engram` command on the PC ignores `ENGRAM_URL`: `engram save` or `engram
search` use a second store in `~/.engram`. In remote mode, `doctor engram`
reports it (`local-store` and `guard`) and `doctor engram --fix` installs, after
a preview:

- a block: `ENGRAM_DATA_DIR` points at the file `engram-local-disabled.txt` in
  your home folder, so the local CLI fails instead of writing. Windows sets the
  user variable; other systems print the `export` line for your shell profile;
- deny rules and the same variable in Claude Code's `settings.json`;
- an "Engram is remote only" section in the Claude and Codex instructions.

Restart agents and terminals afterwards. The old local store is never deleted.
`uninstall` without `--target` or `--file` (or with `--purge`) removes what
`--fix` added, recorded in `engram-guard.json` in the
data directory; a block or rule you made yourself stays. `restore` does not undo
`--fix`. After an `uninstall`, `restore --latest` returns the edited and deleted
files, but not the Windows user variable; run `doctor engram --fix` again for it.

To store a whole file in the hub memory without copying it into a message:

```
fudou-ryouho-workflow engram save <file> --title <title> [--topic <key>] [--type <type>]
```

The project is the one of the current checkout. Files over 50000 bytes and files
that are not UTF-8 text are refused.

If the Windows user variable cannot be read, `doctor engram` reports `unknown`
and neither `--fix` nor `uninstall` changes the block. `uninstall` also stops,
naming the file, when it cannot safely edit one that holds FRW content.
