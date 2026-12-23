# Flow: Engram diagnosis

Commands: `doctor [engram [--remote|--fix|--projects|--project <name|path>]]`, and the launcher that agents run.
Modules: `doctor.js`, `engram-agents.js`, `engram-launcher.js`, `engram-projects.js`,
`engram-guard.js`, `engram-save.js`, `config.js`, `backup.js`. User guide: [engram.md](../engram.md). Back to the
[architecture map](../architecture.md).

FRW manages the desired transport settings, not the Engram database, runtime or
SSH tunnel. Engram runs on the hub, which cannot see the client's working
directory, so the client resolves the project identity and passes `--project`.

## Identity: one primitive, three consumers

`resolveIdentity(cwd)` (in `engram-launcher.js`) runs the local
`engram hook resolve-hook-project` and accepts a project only when its source is
`git_remote` or `config`. A basename fallback or `unknown` is refused.

| Consumer | Where | Purpose |
|---|---|---|
| `checkProjects` | `doctor engram --project`, `--projects` | One row per project, from the registry or a selector. |
| `probeRemote` | `doctor --remote` | Build the SSH probe for the current directory. |
| launcher process | agent start | Choose `--project` for the remote server. |

## doctor

```mermaid
flowchart TD
  start(["doctor [engram] [--remote or --fix]"]) --> cfg["loadConfig"]
  cfg --> mode{"engram.mode is remote?"}
  mode -- "unset or off" --> skip(["Say not configured or off<br/>list the missing config set commands<br/>exit 0"])
  mode -- yes --> val["Validate mode, remoteBinary, httpEndpoint<br/>and the packaged launcher"]
  val --> want["Desired entry:<br/>node + engram-launcher.js + config.json"]
  want --> rows["Global section: tools engram, jq, ssh<br/>and inspectAgents: codex, claude, pi"]
  rows --> extra{"Any argument?"}
  extra -- yes --> note["Projects section after Global<br/>(--project, --projects), or the<br/>repository-identity pointer;<br/>then Session hook: unknown"]
  extra -- no --> flag
  note --> flag{"Second argument"}
  flag -- "--remote" --> remote["HTTP /health<br/>probeRemote over SSH"]
  flag -- "--fix" --> fix["repair"]
  flag -- "none, --project, --projects" --> none(["Remote checks: skipped"])
```

Agent rows (`engram-agents.js`):

| Status | When |
|---|---|
| ok | The entry equals the desired launcher, or points to a launcher file of another FRW installation that exists. |
| issue | The entry is missing, is a known transport (local `engram`, direct SSH, prototype) or a launcher whose file is gone. A repair is planned. |
| skipped | No configuration file, or the Engram MCP is explicitly disabled. |
| unknown | A custom command, an unsupported layout or a file that cannot be read safely. Preserved. |

Pi is checked only through `ENGRAM_URL`; FRW never installs a second Pi MCP.

Local store rows (`engram-guard.js`), read without opening any database:

| Row | `ok` when | `--fix` |
|---|---|---|
| `local-store` | `ENGRAM_DATA_DIR` points at a file and `~/.engram` was not written after it. | Nothing to repair by itself. |
| `guard` | The block, the Claude deny rules and the rules section for Claude and Codex are present. | Installs what is missing, after a preview; `uninstall` removes it. |

### doctor --remote

```mermaid
flowchart LR
  r(["--remote"]) --> h["fetch httpEndpoint/health<br/>5 s, no redirects"]
  r --> p["resolveIdentity(cwd)"]
  p --> s["SSH to the hub:<br/>engram mcp --project NAME"]
  s --> q["mem_current_project"]
  q --> c{"process_override equals NAME?"}
  c -- yes --> ok(["Remote MCP: ok"])
  c -- no --> bad(["Remote MCP: unknown"])
```

This checks the proposed connection, not the running agent.

### doctor --fix

```mermaid
flowchart TD
  f(["--fix"]) --> cand["Rows that have a planned change"]
  cand --> pick["Choose agents<br/>menu multi-select or comma list"]
  pick --> plan["Show files and launcher path"]
  plan --> ok{"Confirmed?"}
  ok -- no --> cancel(["Cancelled; nothing written"])
  ok -- yes --> same{"Config and files unchanged since the plan?"}
  same -- no --> stale(["Run doctor again"])
  same -- yes --> snap["createSnapshot of the files"]
  snap --> write["Write each file"]
  write --> again["Inspect again"]
  again --> good{"Every row ok?"}
  good -- yes --> prune(["pruneSnapshots; restart the agents"])
  good -- no --> undo(["Restore the originals"])
```

Only files that exist are repaired. Explicitly disabled entries are skipped
without a prompt or a backup.

## Launcher process

```mermaid
flowchart LR
  a["Agent starts the MCP:<br/>node engram-launcher.js config.json"] --> l["loadConfig; mode must be remote"]
  l --> i["resolveIdentity(process cwd)"]
  i --> bad{"Verified?"}
  bad -- no --> stop(["Exit 2: refuse to connect"])
  bad -- yes --> ssh["ssh -T ... engram mcp --tools=agent --project NAME<br/>stdio inherited"]
```

The launcher is one user-level entry per agent, not one per repository. A
repository only needs a verifiable identity: a Git remote or an Engram config.
