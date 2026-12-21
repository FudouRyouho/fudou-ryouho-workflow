# JSON output

`--json` is accepted by `project` (every subcommand), `doctor` and `upgrade`. The command prints one line of JSON and nothing else.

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
| `project status` | `{ name, git, unison }` (a channel not asked for is absent) |
| `doctor` | `{ configured: false, mode, setup }` when Engram is off or unset |
| `doctor engram` | `{ configured: true, tools, agents, projects, remote }` |
| `upgrade` | `{ cli, unison }` |

In `doctor engram`, `projects` is `null` unless `--projects` or `--project` is given, and `remote` is `null` unless `--remote` is given. `agents` and `projects` rows carry only `name`, `status` and `detail`; the files behind them are never included.

`doctor --fix` and `upgrade --sync` refuse `--json`: they ask questions or write files.
