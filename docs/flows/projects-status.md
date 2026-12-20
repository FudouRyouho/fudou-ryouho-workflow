# Flow: projects and status

Commands: `project` (list, show, add, discover, enable, disable, status) and
`status`. Modules: `projects.js`, `status.js`, `status-common.js`,
`status-git.js`, `status-unison.js`, `status-engram.js`. Back to the
[architecture map](../architecture.md).

The responsibility: know which checkouts exist (a local registry) and report
the state of a checkout's workflow without changing anything.

## Registry

`projects.json` lives in the data directory (read and written by `registry.js`, which
`doctor` also uses), is separate from `config.json`, and
is written atomically. A project is a Git checkout; no remote or manifest is
required to register it. An invalid registry is never replaced silently.

| Command | Effect |
|---|---|
| `project list`, `show <name\|path>` | Read the registry. |
| `project add [path] [--name alias]` | Register a checkout. |
| `project discover [roots...]` | Preview candidates; `--apply` registers them and remembers the roots. |
| `project enable`, `disable` | Toggle the preference; never touches the checkout. |

If names or origins collide, name-only selection is refused: select by absolute
path or a path starting with `./`.

## Status

```mermaid
flowchart TD
  cmd(["project status [selector] [channel]"]) --> sel{"Selector"}
  sel -- "path" --> cwd["Use the path<br/>no registration needed"]
  sel -- "name" --> reg["Registry entry must exist and be enabled"]
  reg --> cwd
  sel -- "none" --> here["Current directory"]
  here --> cwd
  cwd --> run["runStatus(channel, cwd, config)"]

  run --> g{"Git channel?<br/>none or git"}
  g -- yes --> git["status-git<br/>origin must be host:projects/NAME/NAME.git<br/>one SSH read of the hub bare repo"]
  run --> u{"Unison channel?<br/>none or unison"}
  u -- yes --> uni["status-unison<br/>local .unison-paths vs hub over SSH<br/>then a read-only unison preview"]
  run --> e{"Engram channel?<br/>engram, or none when engram.mode is remote"}
  e -- yes --> eng["status-engram<br/>engram hook resolve-hook-project<br/>local only: no SSH, no HTTP"]

  git --> out["Print sections or --json<br/>exit 0, 2 (partial) or 1 (every channel failed)"]
  uni --> out
  eng --> out
```

Notes:

- `status [git|unison] [--path <checkout>]` shares `runStatus` but does not know
  the `engram` channel and never reads the registry.
- GitHub is never contacted: the Hub to GitHub line is the last known state.
- Only `git` and `unison` use SSH, with `BatchMode=yes` and a trusted host key.
- An unverified Engram identity exits 2, like other partial results.
