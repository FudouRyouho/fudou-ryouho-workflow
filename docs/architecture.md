# Architecture map

Maintainer map of fudou-ryouho-workflow (FRW). It answers "where does this
behavior live?" without reading every module. It is an index, not an API
reference: it stops at commands, modules, files and external systems.

## Keep it true

When you add, rename or remove a command, a module, a top-level menu entry or
a state file, update this page and the matching flow in the same change.
`test/docs-map.test.js` fails when a command, a `src/` module or a top-level
menu entry is missing here, and when a module imports one from a layer above. It cannot check the flows, so review them whenever
a command changes. The maps describe the code as it is, not as it is planned.

Reading order: the responsibilities table, then sections 1 to 4, then the flow
of the responsibility you are touching.

## Responsibilities

| Question | Commands | Flow |
|---|---|---|
| Put the managed rules block into agent files, and undo it | `install`, `sync`, `uninstall`, `backup`, `restore`, `upgrade` | [Rules sync](flows/rules-sync.md) |
| What is the workflow state of a checkout? | `status`, `project` | [Projects and status](flows/projects-status.md) |
| Does my Engram setup work, and can it be repaired? | `doctor` | [Engram diagnosis](flows/engram-diagnosis.md) |
| Send a branch to the hub and to GitHub | `flow` | [Delivery](flows/flow-delivery.md) |
| Build the design engine from gentle-shell and serve it to an agent | `design` | [Design engine](flows/design-engine.md) |
| Keep a pinned copy of html-skill and install its skill | `html` | [html-skill](flows/html-skill.md) |
| Add the optional skills that this package ships | `skills` | [Rules sync](flows/rules-sync.md#optional-skills) |
| Where do values and targets live? | `config`, `target` | [State and files](#3-state-and-files) |

## 1. Command map

Every command enters through `cli.js`. The menu is a thin layer: it turns
answers into argv and calls the same commands, so it cannot behave differently.

| Command | Module | Notes |
|---|---|---|
| `install` | `cli.js`, `sync.js`, `config.js` | Asks for missing values, syncs, then saves the config. |
| `sync` | `sync.js` | `--dry-run` writes nothing., `journal` |
| `uninstall` | `uninstall.js` | `--purge` also deletes config, backups, the design engine and the html-skill copy., `journal` |
| `backup` | `backup.js` | `backup list`., `journal` |
| `restore` | `backup.js` | Snapshots the current files first. |
| `upgrade` | `upgrade.js`, `sync.js` | Check only; `--sync` then syncs. |
| `config` | `config-cmd.js` | `path`, `show`, `get`, `set`. |
| `target` | `config-cmd.js` | `list`, `add`, `remove`. |
| `status` | `status.js` | Git and Unison only; `--path` selects a checkout. |
| `project` | `projects.js`, `project-setup.js` | Registry, `project status`, `project flow`, and `project setup`, which connects this PC to an existing hub and pulls its private files. |
| `flow` | `flow.js`, `flow-clean.js`, `flow-release.js` | `push`, `publish`, `pull`, `merge`, `clean`, `release`: the steps that write to the hub, GitHub or the checkout. |
| `design` | `design/command.js` | `design build`: fetches the pinned gentle-shell and builds its design engine and skills. `design check`: compares the pin with the latest release (`--json`). `design mcp`: serves it over stdio. `design install\|uninstall`: the skills and the server in Claude Code. |
| `html` | `html/command.js` | `html build`: fetches the pinned html-skill. `html install\|uninstall`: its skill in Claude Code. |
| `skills` | `skills-cmd.js` | `skills install\|uninstall`: `/grilling`, `/grill-mvp` and `/versioning` in Claude Code. |
| `doctor` | `doctor.js` | Engram diagnosis and repair; `--project`, `--projects` check repository identity. |
| `engram` | `engram-save.js` | `engram save`: stores a whole file in the hub memory. |

```mermaid
flowchart LR
  user([User]) --> cli["cli.js<br/>main(argv)"]
  cli -- "no argument in a terminal" --> tui["tui.js<br/>runMenu"]
  tui -- "run(argv): same commands" --> cli

  cli --> install([install])
  cli --> sync([sync])
  cli --> uninstall([uninstall])
  cli --> backup([backup, restore])
  cli --> upgrade([upgrade])
  cli --> config([config, target])
  cli --> status([status])
  cli --> flow([flow])
  flow --> flowjs["flow.js"]
  cli --> design([design])
  design --> designjs["design/command.js"]
  cli --> project([project])
  cli --> doctor([doctor])

  install --> syncjs["sync.js"]
  install --> configjs["config.js"]
  sync --> syncjs
  upgrade -- "--sync" --> syncjs
  upgrade --> upgradejs["upgrade.js"]
  uninstall --> uninstalljs["uninstall.js"]
  backup --> backupjs["backup.js"]
  config --> configcmd["config-cmd.js"]
  status --> statusjs["status.js"]
  project --> projectsjs["projects.js"]
  projectsjs -- "project status" --> statusjs
  projectsjs -- "project flow" --> flowjs
  doctor --> doctorjs["doctor.js"]
  cli --> engramsave([engram save]) --> engramsavejs["engram-save.js"]
```

## 2. Layers and modules

Imports flow down the layers. Same-layer imports are limited to these:
`projects.js` uses `status.js`, `flow.js` and `project-setup.js`, `uninstall.js` uses `sync.js` (module ids),
`sync.js` and `uninstall.js` use `skill.js`,
`flow.js` uses `flow-clean.js` and `flow-release.js`, and the three use `flow-common.js`,
`flow-common.js`, `status-git.js` and `status-unison.js` use `status-common.js`,
`project-setup.js` uses `status-common.js`, `status-unison.js`, `registry.js` and `engram-launcher.js`,
`engram-projects.js` uses `registry.js` and `engram-launcher.js`,
`engram-guard.js` uses `markers.js`,
and the `design/` modules only use each other, the `pinned/` modules, `version.js`,
the config and path modules for `design install`, and `release.js` for `design check`.
The `html/` modules only use each other and the `pinned/` modules.

```mermaid
flowchart TB
  subgraph L1["Entry"]
    direction LR
    bin["bin/fudou-ryouho-workflow.js"]
    cli["cli.js"]
    tui["tui.js"]
    uiclack["ui-clack.js"]
  end
  subgraph L2["Commands"]
    direction LR
    syncjs["sync.js"]
    uninstalljs["uninstall.js"]
    configcmd["config-cmd.js"]
    upgradejs["upgrade.js"]
    doctorjs["doctor.js"]
    engramsavejs["engram-save.js"]
    projectsjs["projects.js"]
    statusjs["status.js"]
    flowjs["flow.js, flow-clean.js, flow-release.js"]
    setupjs["project-setup.js"]
    designcmd["design/command.js"]
    htmlcmd["html/command.js"]
    skillscmd["skills-cmd.js"]
  end
  subgraph L3["Checks and services"]
    direction LR
    markers["markers.js"]
    targets["targets.js"]
    backup["backup.js"]
    statuscommon["status-common.js, flow-common.js"]
    registry["registry.js"]
    engramprojects["engram-projects.js"]
    statusgit["status-git.js"]
    statusunison["status-unison.js"]
    engramagents["engram-agents.js"]
    engramlauncher["engram-launcher.js"]
    engramguard["engram-guard.js"]
    designbuild["design/build.js, upstream.js, patches.js, smoke.js<br/>design/check.js, install.js, mcp.js, inbox.js, folders.js"]
    htmlbuild["html/build.js, patches.js, install.js, folders.js"]
    pinned["pinned/source.js, build.js, install.js, folders.js, rename.js"]
  end
  subgraph L4["Foundation"]
    direction LR
    config["config.js"]
    render["render.js"]
    atomic["atomic-write.js"]
    sshopts["ssh-options.js"]
    jsonout["json-output.js"]
    paths["paths.js"]
    release["release.js"]
    version["version.js"]
  end
  L1 --> L2 --> L3 --> L4
```

| Module | Layer | Responsibility | Imports |
|---|---|---|---|
| `cli.js` | Entry | Parses argv, dispatches every command, prints help. | most modules |
| `tui.js` | Entry | Interactive menu; builds argv and calls `run`. | `projects`, `config`, `backup`, `targets` |
| `ui-clack.js` | Entry | Prompt adapter injected into the menu (loaded only for the menu). | none |
| `sync.js` | Commands | Renders the rules module and injects it into each target. | `atomic-write`, `backup`, `markers`, `paths`, `render`, `skill`, `targets`, `version` |
| `skill.js` | Commands | Plans the files of the Claude Code skill to write or remove. | `atomic-write`, `paths`, `render`, `targets` |
| `uninstall.js` | Commands | Removes the injected block; optional purge of data. | `atomic-write`, `backup`, `design/folders`, `html/folders`, `markers`, `skill`, `sync`, `targets`, `version` |
| `config-cmd.js` | Commands | `config` and `target` commands. | `backup`, `config`, `option-value`, `targets` |
| `upgrade.js` | Commands | Release check and local Unison version check. | `release` |
| `doctor.js` | Commands | Engram diagnosis and confirmed repair; project scopes. | `atomic-write`, `backup`, `config`, `engram-agents`, `engram-guard`, `engram-launcher`, `engram-projects`, `json-output`, `version` |
| `engram-save.js` | Commands | `engram save`: sends a file to the hub memory through the remote MCP. | `config`, `engram-launcher` |
| `projects.js` | Commands | `project` subcommands: list, add, discover, enable, status, flow. | `config`, `flow`, `json-output`, `registry`, `status`, `status-common` |
| `project-setup.js` | Commands | `project setup`: hub detection, connection, create-only pull and its verification. |
| `status.js` | Commands | Composes the status channels and prints them. | `json-output`, `status-git`, `status-unison` |
| `flow.js` | Commands | `flow push`, `publish`, `pull` and `merge`. | `flow-clean`, `flow-common`, `flow-release`, `json-output`, `option-value`, `status-common` |
| `flow-clean.js` | Commands | `flow clean`: lists merged branches, or deletes the named ones in every copy. | `flow-common`, `json-output`, `status-common` |
| `flow-release.js` | Commands | `flow release`: tag and GitHub release of a merged commit. | `flow-common`, `json-output`, `option-value`, `status-common` |
| `flow-common.js` | Services | What the flow steps share: transports, project and repository checks, check results. | `status-common` |
| `design/command.js` | Commands | `design build`, `check`, `mcp`, `install` and `uninstall`; loads the server only for `mcp`. | `design/build`, `design/check`, `design/install`, `design/mcp`, `json-output` |
| `design/build.js` | Services | Follows the engine's imports, strips types, applies patches, renders the skills, and replaces the previous build once the new one works. | `design/folders`, `design/patches`, `design/smoke`, `design/upstream`, `pinned/build`, `pinned/source` |
| `design/check.js` | Services | What the latest release changes in the design files, and which patches stop matching. | `design/build`, `design/folders`, `design/patches`, `design/upstream`, `pinned/source`, `release` |
| `design/patches.js` | Services | The text replacements that make the canvas and the skill describe this CLI instead of Pi. | none |
| `design/install.js` | Services | Adds and removes the skills and the MCP server in Claude Code, with a backup. | `config`, `design/folders`, `paths`, `pinned/install` |
| `design/upstream.js` | Services | The gentle-shell pin. | none |
| `design/mcp.js` | Services | The MCP server: both upstream tools, the inbox tool, and the canvas it owns. | `design/folders`, `design/inbox`, `version` |
| `design/folders.js` | Services | The folders of the module in the data directory. | `pinned/folders` |
| `design/inbox.js` | Services | Canvas messages waiting for the agent, in memory. | none |
| `design/smoke.js` | Services | Uses a build through its tools and HTTP routes, without a browser. | none |
| `html/command.js` | Commands | `html build`, `install` and `uninstall`. | `html/build`, `html/install` |
| `skills-cmd.js` | Commands | `skills install` and `uninstall`: the optional skills of `modules/`. | `paths`, `pinned/install` |
| `html/build.js` | Services | The html-skill pin; copies the release, adapts its skill and checks that it generates a page. | `html/folders`, `html/patches`, `pinned/build`, `pinned/source` |
| `html/patches.js` | Services | The text replacements that make the skill use the copy from any folder. | none |
| `html/install.js` | Services | Adds and removes the skill in Claude Code. | `html/folders`, `pinned/install` |
| `html/folders.js` | Services | The folders of the module in the data directory. | `pinned/folders` |
| `pinned/source.js` | Services | Fetches a pinned release, checks its commit and reads its files. | `pinned/rename` |
| `pinned/build.js` | Services | Applies exact text patches, writes a build and swaps it for the previous one. | `pinned/rename` |
| `pinned/install.js` | Services | Plans and writes marked skills in Claude Code, with a backup. | `atomic-write`, `backup`, `config`, `journal`, `targets`, `version` |
| `pinned/folders.js` | Services | The folders of a pinned release in the data directory; `--purge` deletes what it lists. | none |
| `pinned/rename.js` | Services | Renames a new folder, waiting while Windows still holds its files. | none |
| `option-value.js` | Services | The value that follows an option; refuses a missing one or another option. | none |
| `journal.js` | Services | What one run has written; a failure halfway reports what changed and the snapshot that undoes it. | none |
| `markers.js` | Services | Injects, replaces or removes a marker-delimited block. | none |
| `targets.js` | Services | Resolves a target to a file path, and the folder of Claude Code (`CLAUDE_CONFIG_DIR`). | none |
| `backup.js` | Services | Snapshots, listing, pruning and restore. | `atomic-write` |
| `status-common.js` | Services | Local git, SSH, hub path quoting and project-name helpers. | `ssh-options` |
| `status-git.js` | Services | PC to Hub to GitHub comparison. | `status-common` |
| `status-unison.js` | Services | Manifest comparison and read-only Unison preview. | `status-common` |
| `engram-agents.js` | Services | Inspects and plans the Engram entry in agent config files. | none |
| `engram-guard.js` | Services | Checks, installs and removes the block on the local engram CLI, its deny rules and agent rules. | `atomic-write`, `journal`, `markers` |
| `registry.js` | Services | Reads and writes `projects.json`; inspects checkouts; selects a project by name or path. | `atomic-write`, `status-common` |
| `engram-projects.js` | Services | Local identity check of one project or every registered one. | `registry`, `engram-launcher` |
| `engram-launcher.js` | Services | Identity resolution, remote arguments, probe, and the launcher process. | `config`, `ssh-options` |
| `config.js` | Foundation | Data directory, settings validation, load and save. | `atomic-write`, `render` |
| `render.js` | Foundation | Fills the rules template with values. | none |
| `atomic-write.js` | Foundation | Replaces a file through a temporary file and a rename; keeps mode and symbolic links. Reads the files to rewrite, refusing anything that is not UTF-8. | none |
| `json-output.js` | Foundation | The one JSON envelope every `--json` command answers with (see `docs/json.md`). | none |
| `ssh-options.js` | Foundation | The ssh options every call shares, plus the isolated set used by status probes. | none |
| `paths.js` | Foundation | Package and modules locations. | none |
| `release.js` | Foundation | Latest GitHub release and version comparison. | none |
| `version.js` | Foundation | CLI version from `package.json`. | `paths` |

## 3. State and files

```mermaid
flowchart LR
  subgraph data["Data directory (FUDOU_RYOUHO_WORKFLOW_HOME)"]
    cfg[("config.json")]
    reg[("projects.json")]
    bak[("backups/ID/manifest.json")]
    eng[("design/source.git, design/current")]
    htmlcopy[("html-skill/source.git, html-skill/current")]
  end
  subgraph agents["Agent files"]
    rules["Rules file<br/>~/.claude/CLAUDE.md or --file"]
    mcp["MCP config<br/>~/.claude.json, ~/.codex/config.toml"]
    skill["Skill files<br/>~/.claude/skills/skill-workflow"]
  end
  tpl["modules/sync-bare<br/>rules template"]

  install([install]) -- writes --> cfg
  config([config, target]) -- writes --> cfg
  project([project]) -- writes --> reg
  sync([sync, uninstall, restore]) -- writes --> rules
  sync -- writes --> bak
  sync -- "writes, removes" --> skill
  tpl -.-> sync
  doctorfix(["doctor --fix"]) -- writes --> mcp
  doctorfix -- writes --> bak
  cfg -.-> status([status, doctor, launcher])
  reg -.-> project
  reg -.-> doctorcheck
  mcp -.-> doctorcheck([doctor])

  status --> hub(["Hub over SSH"])
  flow([flow]) -- "push, pull" --> hub
  hub -- "publish pushes, pull fetches" --> github
  flow -- "merge and release, with gh" --> github
  doctorcheck --> engram(["engram binary, local"])
  design([design build]) -- writes --> eng
  eng -.-> designmcp([design mcp])
  eng -.-> designinstall([design install])
  designinstall -- "skills, ~/.claude.json" --> agent
  designmcp -- "tools over stdio" --> agent(["Agent"])
  designmcp -- "canvas on loopback" --> browser(["Browser"])
  design -- "clones the pinned tag" --> shell(["gentle-shell repository"])
  html([html build]) -- writes --> htmlcopy
  html -- "clones the pinned tag" --> htmlrepo(["html-skill repository"])
  htmlcopy -.-> htmlinstall([html install])
  htmlinstall -- "skill" --> agent
  skills([skills install]) -- "optional skills" --> agent
  upgrade([upgrade]) --> releases(["GitHub releases API"])
  github(["GitHub repository"])
  doctorcheck --> http(["Engram HTTP /health"])
  doctorcheck --> hub
```

Solid arrows write, dotted arrows read. The hub and GitHub are only contacted by
`flow`, `status git|unison`, `upgrade` and `doctor --remote`; GitHub is never
queried by `status`, which shows the last known state. `design build` clones
gentle-shell from GitHub the first time it sees a pin, and `html build` does the
same with html-skill.

## 4. Menu tree

The menu has no logic of its own. Each leaf calls the command shown.

```mermaid
flowchart LR
  root{{"What do you want to do?"}}
  root --> mi["Install / reconfigure<br/>install"]
  root --> ms["Sync the rules<br/>sync, sync --dry-run"]
  root --> mu["Check for updates<br/>upgrade, upgrade --sync"]
  root --> md["Doctor<br/>doctor engram, then fixes or remote"]
  root --> mb["Backups and restore<br/>backup list, restore"]
  root --> mc["Configuration<br/>config show, config set, targets"]
  root --> mp["Projects"]
  root --> mg["Design<br/>design build, check,<br/>install, uninstall"]
  root --> mh["HTML pages<br/>html build,<br/>install, uninstall"]
  root --> mk["Skills<br/>skills install, uninstall"]
  root --> mx["Uninstall<br/>uninstall --dry-run, uninstall"]
  root --> me["Exit"]
```

```mermaid
flowchart LR
  p{{"Projects"}}
  p --> p1["Open current repository"]
  p --> p2["Open by path"]
  p --> p3["Registered projects"]
  p --> p4["Register a checkout<br/>project add"]
  p --> p5["Discover in a folder<br/>project discover"]
  p1 --> pm
  p2 --> pm
  p3 --> pm
  pm{{"Project menu"}}
  pm --> w["Workflow status<br/>status git, unison"]
  pm --> f["Push, Publish, Pull<br/>project flow push, publish, pull<br/>preview, then confirm"]
  pm --> d["Diagnose Engram<br/>doctor engram --project"]
  pm --> r["Register project<br/>project add"]
  pm --> s["Inspect registration<br/>project show"]
  pm --> e["Enable or disable<br/>project enable, disable"]
  pm --> c["Change project"]
```

The `Doctor` entry opens a loop: it first runs `doctor engram`, then offers
Review fixes (`--fix`), Check remote (`--remote`), Check a project
(`--project`, chosen from the enabled registered projects), Check all registered
projects (`--projects`), Run again and Back.
