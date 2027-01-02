# JSON output

`--json` is accepted by `project` (every subcommand), `flow`, `status`, `doctor`, `upgrade`, `config show` and `design check`. The command prints one line of JSON and nothing else.

## Envelope

```json
{ "schema": 1, "ok": true,  "code": 0, "data": { } }
{ "schema": 1, "ok": false, "code": 1, "error": "message" }
```

- `code` is the process exit code, and `ok` is `code === 0`.
- A partial result keeps its `data` with `ok: false` (for example `project status` exits 2 when one channel fails and the other works).
- `schema` changes only when a field is removed or changes meaning. While the version is 0.x, such a change is listed in the release notes.
- Every error of these commands, validation errors included, is the second form. Without `--json`, errors stay plain text.

## `data` by command

| Command | `data` |
| --- | --- |
| `project list`, `project discover` | `{ roots, projects }` |
| `project show`, `add`, `enable`, `disable` | one project |
| `project status`, `status` | `{ name, git, unison }` (a channel not asked for is absent) |
| `flow push`, `flow publish` | `{ name, branch, commit, destination, uncommitted, hub, github, error? }`; with `--dry-run`, `commands` replaces `hub` and `github` |
| `project flow push`, `publish`, `pull` | as `flow`; `pull` adds `previous` and `pc` instead of `github` |
| `flow merge` | `{ name, pr, head, repository, branch, base, merged, stacked, warning?, error? }`; with `--dry-run`, `{ name, pr, head, commands }` |
| `flow clean` | `{ name, default, branches, error? }`; each branch is `{ branch, state, copies, reason?, deleted? }`, where `state` is `merged`, `kept`, `deleted` or `partial` and `copies` are the ones that exist; with `--dry-run`, `{ name, commands }` |
| `flow release` | `{ name, tag, commit, repository, github, hub, pc, url, error? }`; with `--dry-run`, `{ name, tag, commit, commands }` |
| `config show` | the stored config: `{ values, targets, version, ... }` |
| `doctor` | `{ configured: false, mode, setup }` when Engram is off or unset |
| `doctor engram` | `{ configured: true, tools, agents, guard, projects, remote }` |
| `upgrade` | `{ cli, unison }` |
| `design check` | `{ pin, latest, newer }`; when `newer` is true, also `{ commit, patches, changes, problems, broken? }` |

In `doctor engram`, `projects` is `null` unless `--projects` or `--project` is given, and `remote` is `null` unless `--remote` is given. `agents`, `guard` and `projects` rows carry only `name`, `status` and `detail`; the files behind them are never included.

In `design check`, `changes` rows are `{ file, change }` with `added`, `removed` or `changed`; `problems` rows are `{ id, file, problem }`, one per patch that no longer matches out of `patches`; `broken` says why the release would not build.

`doctor --fix`, `upgrade --sync` and the other `design` commands refuse `--json`: they ask questions or write files. Only `config show` has a machine form; for `config get`, `set` and `path`, `--json` is an ordinary argument.

Without `--json`, `config show` keeps printing the stored file, indented, as a human view. That output is not part of this contract.
