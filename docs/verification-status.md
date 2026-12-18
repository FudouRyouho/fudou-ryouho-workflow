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

- Setup from "inicia el workflow de sync-bare": hub directories, bare repository, private GitHub repository, `origin`, first "push local", manifest sync, then data sync (1 item, 0 failures), then the first "push remoto".

CLI (Windows, Claude Code target, temporary HOME and data directory, copy of a real `CLAUDE.md`):

- `install`, idempotent `sync`, config change with `--dry-run` and `sync`, backup before every write, content outside the markers byte-identical.
- Automated tests: `npm test`.

## Not verified

| Item | Why it matters |
|---|---|
| "pull remoto" and the fast-forward check after it | Least tested step of the lifecycle |
| Unison round trip on a real project: conflict, deletion | Verified only between two local roots |
| A second machine (CachyOS / Linux) | Linux section is untested |
| `pre-receive` hook on the bare repository | Planned to reject pushes touching private paths; not built |
| GitHub token scoped to one repository | The hub still holds a broad credential |
| Reminder at session close | Specified, never exercised |
| CLI install on a real `CLAUDE.md` | Only tested on a copy; a manually written copy of the block would duplicate |
| CLI on Linux; Pi target | Out of the 0.1 scope |

## Follow-up

- Run "pull remoto" after a real merge on GitHub.
- Provoke a conflict and a deletion on a real project.
- Set up the second machine from scratch using only these docs and the CLI.
- Build and test the `pre-receive` hook.
- Replace the broad token with a repository-scoped credential.
- Exercise Unison without `-batch` for item-by-item review.
