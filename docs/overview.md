# Overview

## Goal

- Git carries versioned files: PC -> hub bare repository -> GitHub.
- Unison carries working files that Git ignores (notes, mockups, context) between machines, with the hub as the center.
- The hub is a staging area. Nothing reaches GitHub unless the owner orders it.
- "push local" is the review gate: it lands changes on the hub, not on GitHub, so anything that must not go public can be stopped there.

## Principles

1. Git carries what is versioned; Unison carries what Git ignores. The hub is the center of both.
2. Nothing reaches GitHub without an explicit order. The hub is the only exit door.
3. The trigger phrase is the authorization. See [authorization.md](authorization.md).
4. The agent never infers. It presents a plan before any external effect and stops.
5. Names are derived, not assumed. See [naming.md](naming.md).
6. Unison never touches Git data and never resolves conflicts on its own. See [unison.md](unison.md).
7. Commands have one source of truth: the module templates in `modules/sync-bare/`, which the CLI injects into agent rule files. These docs explain why and do not repeat commands.
8. Verified and unverified behavior are declared. See [verification-status.md](verification-status.md).

## Components

```
PC (Windows / Linux)           hub (Debian)                                 GitHub
working tree  --push local-->  ~/projects/<name>/<name>.git  --push remoto-->  <gh-user>/<name>
working tree  --unison sync->  ~/projects/<name>/sync/
working tree  <--pull local--  <name>.git  <--pull remoto--  GitHub
```

| Piece | Role |
|---|---|
| Working tree (one per PC) | Where editing happens. |
| `<name>.git` | Bare repository. `origin` of every PC. Has the remote `github`. |
| `sync/` | Unison replica. Never contains `.git`. |
| GitHub | PRs, review, merge to `<default>`. |

A bare repository has no working tree: it stores Git objects, not readable files, so Unison must never write into it. A Docker deploy clone, when a project has one, is a third and separate directory and is never the Unison replica.

| Where | Remote | Points to |
|---|---|---|
| PC | `origin` | the bare repository on the hub |
| PC | (no `github`) | the hub is the only exit door |
| Bare | `github` | GitHub |

Some tools create local refs (for example `refs/time-machine/*`) that must not leave the machine. That is why pushes to GitHub always name the branch and never use `--all` or `--mirror`.

## Scope of this repository

The project and repository are agnostic. The infrastructure (host, GitHub account, Unison binary path) is the owner's and never appears in committed files: the templates use placeholders, and the CLI asks for the values at `install` and keeps them in `~/.fudou-ryouho-workflow/config.json`, outside the repository.

## Map

| Document | Responsibility |
|---|---|
| [naming.md](naming.md) | `<name>` and variables |
| [authorization.md](authorization.md) | Triggers as authorization |
| [lifecycle.md](lifecycle.md) | Session flow, on-demand review |
| [setup.md](setup.md) | Why the setup plan looks the way it does |
| [unison.md](unison.md) | Manifest and sync behavior |
| [edge-cases.md](edge-cases.md) | Known pitfalls |
| [migration.md](migration.md) | Moving off `repo.git` |
| [release.md](release.md) | Channel, versioning, release process |
| [verification-status.md](verification-status.md) | Tested, untested, follow-up |
| [architecture.md](architecture.md) | Command, layer, state and menu maps; links to the flows |
| [flows/](flows/rules-sync.md) | One diagram set per responsibility: rules sync, delivery, projects and status, Engram diagnosis, design engine, html-skill |

## Doctor

[Remote Engram](engram.md) checks agent configuration independently of project registration and rule sync. Repair reuses local inspection and requires selection and confirmation.
