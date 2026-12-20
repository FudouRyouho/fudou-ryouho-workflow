# Verification status

## Verified

Proof of concept:

- Push to the bare repository, push to GitHub by branch, diff from the hub against `github/<default>`.
- Unison between two roots: initial push, pull on a second root, edits in both directions, repeated run with no changes, partial deletion, conflict skipped, abort on emptying a directory, ignored binaries, unlisted files not synced.

Real projects (`rainmeter-dashboard`, `study`, migrated to `F:\projects\`):

- Complete Case B setup (existing GitHub repository).
- "push local", "push remoto", and the commit arriving on GitHub.
- Unison with `odd/` (2 items, 0 failures).
- `<name>` derivation by the compound rule.

This repository (Case A, first run on a repository born with the current rules):

- Setup from "inicia el workflow de sync-bare": hub directories, bare repository, GitHub repository (created private, later made public), `origin`, first "push local", manifest sync, then data sync (1 item, 0 failures), then the first "push remoto".

CLI (Windows, Claude Code target, temporary HOME and data directory, copy of a real `CLAUDE.md`):

- `install`, idempotent `sync`, config change with `--dry-run` and `sync`, backup before every write, content outside the markers byte-identical.
- Automated tests: `npm test`.

CLI 0.2.0 (Windows, Claude Code target):

- Real install on the owner's own `CLAUDE.md`: the block was inserted, `sync` is idempotent, and the file outside the markers is byte-identical to the original.
- Human-driven test of the interactive menu in PowerShell: install, show configuration, sync, list snapshots, restore. A restore from a snapshot brought a real `CLAUDE.md` back after a test run had changed it.
- `install` followed by `uninstall` on a copy of the real `CLAUDE.md` returns the original byte for byte.
- Release flow with a pull request: branch, pull request, merge commit, "pull remoto" with the fast-forward check, "pull local", tag, GitHub release.
- Global install from the `github:` specifier; the command is found from a fresh PowerShell and `upgrade` reports the installed version as the latest.

CLI 0.2.0 (Linux, CachyOS, Node 26, Unison 2.54.0):

- `npm ci && npm test`: 81 of 81 pass.
- Real install on the owner's `CLAUDE.md`; `sync --dry-run` reports `unchanged`.
- Isolated trial with a throwaway `HOME`: `install`, `sync --dry-run`, `config set` and `sync`, `backup list`, `uninstall` returns the original file byte for byte. On Linux a temporary `HOME` does isolate the `claude` target; the real `CLAUDE.md` checksum did not change.
- Clone from the hub, then Unison sync of the manifest and `odd/` (40 KiB): 0 skipped, 0 failed, no conflicts.

## Not verified

| Item | Why it matters |
|---|---|
| Unison round trip on a real project: conflict, deletion | Verified only between two local roots |
| `pre-receive` hook on the bare repository | Planned to reject pushes touching private paths; not built |
| GitHub token scoped to one repository | The hub still holds a broad credential |
| Reminder at session close | Specified, never exercised |
| `upgrade` reporting a release newer than the installed one | Needs a release after 0.2.0; covered only by tests with a simulated answer (0.1.0 has no `upgrade`) |
| `uninstall` and `--purge` on the real files | Only tested on copies and temporary directories |
| The `claude` target while testing | It always points to the real home; moving the data directory does not isolate it, so a practice run changed the real file once (restored from a snapshot) |
| Pi target | Out of the 0.2 scope |

## Follow-up

- Provoke a conflict and a deletion on a real project.
- Repeat the Linux setup from scratch using only these docs and the CLI.
- Build and test the `pre-receive` hook.
- Replace the broad token with a repository-scoped credential.
- Exercise Unison without `-batch` for item-by-item review.

## Remote Engram (unreleased)

Windows: verified an isolated npm tarball installation outside the checkout with synthetic Codex and Claude settings, cancellation, combined repair, no-op second run and full restore. Scripted TUI tested separately. The installed Engram 3.7.2 resolver identified the real checkout.

The packaged doctor passed the real HTTP health check and SSH MCP identity probe. Running each generated Codex and Claude command over stdio returned the expected project via `process_override`. This verifies the launcher, not client startup or hook registration. No real agent settings were changed.
