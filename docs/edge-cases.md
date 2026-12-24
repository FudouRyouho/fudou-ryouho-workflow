# Edge cases

Known pitfalls found while testing. Each lists symptom, cause and handling.

## 1. Engram pins the project identity

- **Symptom**: after repointing `origin`, Engram still reports the old project name.
- **Cause**: Engram stores the identity in `.git/engram-project-identity.json` on first use; `git remote set-url` does not change it.
- **Handling**: write `{"project_name": "<name>"}` in `.engram/config.json`, which takes precedence, and add `/.engram/config.json` to `.git/info/exclude`. Verify with `mem_current_project`.

## 2. Projects with `.engram/config.json` are unaffected

A project whose name is fixed by `.engram/config.json` does not depend on `origin` or on the identity file, so case 1 does not apply to it.

## 3. Moving the folder triggers a Unison rescan

Unison ties its state to the local path. The first sync after a move rescans everything. Expected, not an error. See [unison.md](unison.md).

## 4. Windows refuses to move a folder that is some process's cwd

- **Symptom**: a move or rename of the project folder fails.
- **Cause**: any process whose working directory is inside it (open shells, orphaned dev servers) holds it.
- **Handling**: close those processes first; check for orphaned servers.

## 5. Folder name differs from the project name

Example: project `study` in `F:\projects\study`. Never derive `<name>` from the path. See [naming.md](naming.md).

## 6. Before `origin` exists

A repository with no remote is detected by tools under its folder name. If that equals the future `<name>`, nothing changes after setup; otherwise treat it as a rename (case 1).

## 7. A file both tracked and listed in the manifest

Two sources of truth. Untrack it and ignore it. See [unison.md](unison.md).

## 8. Local refs that must not leave the machine

Tools may create refs such as `refs/time-machine/*`. Pushes name the branch explicitly and never use `--all` or `--mirror`.

## 9. Conflicts and mass deletions in Unison

Conflicts are skipped in batch mode; emptying a listed directory aborts. Neither has been exercised round-trip across two real machines. See [verification-status.md](verification-status.md).

## 10. The hub already has the bare repository

- **Symptom**: the plan proposes `mkdir`, `git init --bare` and `remote add` for a hub that already holds `~/projects/<name>/<name>.git` (for example from an earlier, interrupted setup).
- **Cause**: the plan was built from GitHub state only; the hub was never inspected, so Case B was assumed.
- **Handling**: the trigger authorizes one read-only SSH probe before the plan. Existing hub state is marked "already present, skipped"; mismatches (no `github` remote, missing `<default>` branch) go to the owner as a decision. See [setup.md](setup.md).

## Remote Engram

An unreachable HUB, an unverified repository or missing session evidence does not authorize a repair. Unknown transports are preserved. See [recovery](engram.md#recovery-and-removal).
