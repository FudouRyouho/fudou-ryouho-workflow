# Release and distribution

## Channel

GitHub tags and releases. There is no npm registry publication: it needs an account and is hard to undo, and the audience today is one person on a few machines.

Once the tag is published, install this version:

```sh
npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.14.1
```

## Versioning

Semantic versioning, tags named `vX.Y.Z` (lightweight, created by GitHub when the release is published; v0.1.0 to v0.4.0 are annotated). While the major version is 0, a minor bump may change behavior. The version lives in `package.json` only.

## Release process

1. Branch `release/vX.Y.Z` from `main`. Tests pass: `npm test`.
2. `npm version <patch|minor|major> --no-git-tag-version`, then commit as `chore(release): X.Y.Z` together with the notes for this version in this file.
3. Check the packed tarball (see Verified below). The owner approves the delivery once, with its notes; then publish the branch (`flow publish`) and open the pull request.
4. After the checks pass, merge the pull request (`flow merge <pr> --head <commit>`) and bring the merge commit back to the hub and the PC (`flow pull`).
5. `flow release vX.Y.Z --commit <merge commit> --generate-notes`, once the checks of that commit pass. GitHub creates the tag, and the command brings it to the hub and the PC.
6. `flow clean release/vX.Y.Z` deletes the release branch on GitHub, the hub and the PC.

A release is outward-facing: it is created only on the owner's explicit order.

## Self-update

`upgrade` compares the installed version with the latest GitHub release (public API, no credentials) and prints the exact `npm install -g github:...#vX.Y.Z` command. It never installs by itself. It also checks the local Unison version against the version in the configured `unisonRemote` path (Unison must match on every machine), without contacting the hub. `upgrade --sync` runs `sync` after the check.

## Verified

- `npm pack` contains only `bin`, `src`, `modules`, `LICENSE`, `README.md` and `package.json` (v0.8.0: 55 files, 63.6 kB; v0.9.0: 59 files, 70.9 kB).
- Installing the packed tarball into a temporary prefix creates the `fudou-ryouho-workflow` command, and `install` works from it.

- Installing from the `github:` specifier, both into a temporary prefix and globally (v0.2.0). Installing the printed command over v0.1.0 leaves v0.2.0.
- On Windows the global command is found from a fresh terminal: npm puts the shim in `%APPDATA%\npm`, which the Node installer already adds to the PATH.
- `upgrade` against the real GitHub API reports the installed version as the latest.
- The complete flow, run once for v0.2.0: release branch, pull request, merge commit, pull back to the hub and the PC, annotated tag, GitHub release.

- Releases v0.5.0 and v0.5.1 followed the process above. For each, the packed tarball was installed into an isolated prefix with an isolated home: `install` creates the command, `doctor engram --fix` repairs a broken `.claude.json` keeping its other keys, `restore` returns to the original state and no temporary file is left. v0.5.1 was also driven with piped answers and on a real terminal.
- CI runs the suite on Windows and Ubuntu with Node 22 and 24; the mode and symbolic link tests are skipped on Windows and covered on Ubuntu.
- The update path, with v0.7.0: an isolated v0.6.0 installed from GitHub reported the new release, the command it printed installed it, and `sync` migrated the rules.

## v0.14.1: html-skill v0.2.0

- Changed: `html build` fetches html-skill v0.2.0. Its code and diagram engines come in the release, so there is no `npm install` in the copy. Diagrams still need an installed Chrome, Edge or Chromium.
- Changed: `html build` also checks that the new copy highlights code. It does not check diagrams.
- The copy grows from about 1.6 MB to 11 MB. Dependencies installed in the previous copy are deleted with it.
- html-skill asks for Node 24 or later. Generating pages was checked on Windows with Node 24, not on Linux, macOS or Node 22.

After updating, run `html build` and then `html install` if you use html-skill.

## v0.14.0: one approval per delivery

- New: `flow clean` lists the branches already merged. With names, it deletes them on GitHub, the hub and the PC, and keeps any branch with a copy that holds something not merged.
- New: `flow release <tag> --commit <commit>` creates the tag and the GitHub release on a merged commit whose checks are green, and brings the tag to the hub and the PC.
- Changed: `/skill-workflow` stops once, with the branch ready. One yes covers publishing, the pull request, the checks, the merge, the update of the hub and the PC, and the deletion of the branch; for a release, also the tag and the milestone. It asks again only when something fails or changes, something could be lost, or a decision is yours. Only you can start it.
- Changed: the agent states the criteria and starts working. It waits for you first only when one of them depends on your decision.

After updating, run `sync` to get the new rules and skill, and `skills install` again if you use `/versioning`. On every PC, update before you run `sync`: the new skill needs the new commands.

## v0.13.0: optional skills

- New: `skills install|uninstall [--dry-run]`, also in the menu, adds three skills to Claude Code that only you can start: `/grilling` interviews you about a plan, `/grill-mvp` cuts an idea down to its MVP, and `/versioning` defines a project's versioning rules or prepares a release with them.
- New: `html build` and `html install|uninstall`, also in the menu, fetch html-skill v0.1.1 and add its skill, which generates offline HTML pages.
- Both are optional: `sync` never installs them, and a skill of yours with the same name is left alone.
- `uninstall --purge` also deletes the html-skill copy. It leaves the installed skills and names the command that removes them.

After updating, run `skills install`, or `html build` and then `html install`, for the ones you want.

## v0.12.0: project setup

- New: `project setup [path] [--dry-run]` connects a GitHub clone to a hub that already exists, pulls the paths of the hub `.unison-paths`, compares path and size, writes `.engram/config.json` and registers the project.
- It does not create hubs: use `/skill-workflow`.
- The pull only creates files on this PC. It does not restore what you deleted here, and it warns that the next normal sync deletes that from the hub.
- `.env` and Claude settings are left out; it prints the `scp` commands.
- The `/skill-workflow` setup guide now offers the command. After updating, run `sync`.

## v0.11.1: Unison preview

- `status unison` works when `ssh` is the one Git for Windows ships, which mangled the command sent to the hub and ended in `unrecognized Unison preview`.
- The preview waits up to 10 minutes instead of 60 seconds, so large projects finish.
- It compares files as the sync command does.
- Its failures name the cause: a time limit, an error code or the exit code.

## v0.11.0: hub setup gaps

- The `/skill-workflow` setup guide covers a PC that is not connected to an existing hub, writes `.engram/config.json` instead of deleting the identity file, and probes more of the hub.
- The Unison guide gives a first manifest pull that cannot write the hub, and compares path and size after a sync.
- `flow pull` lists the files it removed from disk and the `git restore` command for each.
- `Manifest Blocked` names the path in the two Git exclusion errors, and identity errors say how to create `.engram/config.json`.
- **Breaking, while on 0.x:** the sync command and `status unison` leave out `.env`, `.env.*`, Claude settings and Claude worktrees. Copy them yourself.

After updating, run `sync`.

## v0.10.0: audit fixes

- `restore --latest` skips pre-restore snapshots, so repeating it changes nothing, and refuses when the newest snapshot is damaged.
- `install`, `sync` and `uninstall` keep line endings and trailing spaces outside the managed block.
- The CLI refuses to rewrite a file with another hard link and to add a directory as a target; the same file is saved as one target.
- `uninstall --purge` keeps foreign content in `backups/` and can be run again after a partial failure.
- Errors name what failed: the file with bad markers, a missing `git`, a missing option, a BOM or unreadable config.
- **Breaking, while on 0.x:** a `host` with a port is refused; set the port in `~/.ssh/config`. A saved one is still read, but `install` refuses it.
- **Breaking, while on 0.x:** `doctor --json` with a half set Engram config exits 0 with the setup list.

After updating, run `sync`.

## v0.9.0: safe writes and remote Engram

- `doctor engram --fix` blocks the local Engram store in remote mode and installs the matching deny rules and agent rules; `uninstall` removes them. `engram save <file>` stores a whole file in the hub memory.
- The CLI refuses before writing: files that are not UTF-8, ignored files that `flow pull` would overwrite, a user variable it cannot read and files it cannot edit safely.
- `uninstall` takes one snapshot, so `restore --latest` returns every file it changed.
- **Breaking, while on 0.x:** an option with no value, an empty one or one that starts with `--` is refused. `install --host ""` used to ask for the value.
- A command that fails after it started writing lists what changed and what did not, and gives the `restore <id>` command. It does not roll back.

After updating, run `sync`. In remote Engram mode, run `doctor engram --fix` to install the block.

## v0.8.0: design in the menu

- The menu has a Design entry: check, build, install and uninstall. The steps that write ask first; building the engine explains what it will do, and the others show a preview.
- `design check --json` answers with the envelope of `docs/json.md`.
- **Breaking, while on 0.x:** with `CLAUDE_CONFIG_DIR` set, the Claude target and the `/skill-workflow` skill are in that folder, as in Claude Code, instead of `~/.claude`. What an earlier version wrote to `~/.claude` stays there: run `uninstall` before updating to remove it, or delete it by hand.
- On a Windows console, the menu after an Esc received no key until Enter. It answers the first key now.

After updating, run `sync`.

## v0.7.0: delivery and design

- `flow push`, `publish`, `pull` and `merge` move a branch between the PC, the hub and GitHub; the project menu offers the first three.
- `sync` installs the `/skill-workflow` skill for the Claude target, and `uninstall` removes it.
- **Breaking, while on 0.x:** where that skill is installed, the block in `CLAUDE.md` only forbids unordered publishing and proposes the skill. The trigger phrases (`push local`, `pull remoto` and the rest) are no longer in it. Other targets keep the full rules.
- `design build`, `check`, `install`, `uninstall` and `mcp`: the design engine of a pinned gentle-shell release, served to Claude Code. `design build` needs Node 22.13 or later.
- **Breaking, while on 0.x:** a command refuses the options it does not use and writes nothing. `install --dry-run` and `upgrade --sync --dry-run` used to ignore the option and write.
- `design install` and `design uninstall` write nothing when a file changed after it was read.
- The MCP SDK and `zod` raise the installed packages from 8 to 103 (26 MB). Only `design mcp` loads them.

After updating, run `sync` to install the skill and shorten the block, and `design build` then `design install` to use the canvas.

## v0.6.0: one JSON contract

- Every `--json` command answers with `{ schema, ok, code, data }` or `{ schema, ok, code, error }`; the shapes are in `docs/json.md`.
- **Breaking, while on 0.x:** the JSON of `project list|show|add|discover|enable|disable|status` is wrapped in that envelope, and its error form `{ error, code }` is now `{ schema, ok, code, error }`. Read `data`. The menu was migrated.
- New `--json`: `status`, `doctor`, `upgrade` and `config show`. `doctor --fix` and `upgrade --sync` refuse it. `doctor` rows never include the files behind them.
- `doctor` and `upgrade` compute their result as data and print it separately; their text output is unchanged. The launcher and the status probes share one set of ssh options.
- `docs/release.md` describes the release flow used since v0.5.0.

Checked on the packed tarball installed into a temporary prefix with an isolated home: `project list --json`, `config show --json` and `doctor --json` answer with the envelope, and the text commands print as before.

## v0.5.1: fixes

- Prompts read every answer from one `readline` interface, so `install` and `doctor engram --fix` no longer hang on piped input (#7).
- `sync`, `uninstall`, `restore`, `config`, the project registry and the doctor repair write files through a temporary file and a rename, keeping the mode and writing through symbolic links (#10).
- `engines` is now `>=22`: Node 20 is out of support and `npm test` cannot run there (#9). npm only warns on older versions.
- CI runs the suite on Windows and Ubuntu with Node 22 and 24 (#8).

Checked on the packed tarball installed into a temporary prefix (see v0.5.0): same install, repair and restore cycle.

## v0.5.0: global and project diagnosis

- `doctor` stays global; `doctor engram --project <name|path>` and `--projects` check the Engram identity of projects (local, read-only). Output is grouped into Global and Projects.
- `doctor` recognizes a launcher written by another FRW installation.
- `docs/architecture.md` and `docs/flows/` map the CLI; `test/docs-map.test.js` keeps them in step.
- Behavior changes while on 0.x: `project status` has no `engram` channel (it was never released) and doctor rows are indented under a Global heading.

Before tagging, check the packed tarball as for v0.4.0 (no `docs/`, `test/` or `odd/` inside).

## v0.4.0: remote Engram

Check the installed tarball outside the checkout, including the launcher, TOML dependency and an isolated repair/restore cycle. Do not publish local settings, agent backups or investigation files. See [verification status](verification-status.md).
