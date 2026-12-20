# Setup rationale

Commands live in `modules/sync-bare/rules.md` (Setup plan). This explains the decisions behind them.

## Plan first, one approval

The setup creates remote state (hub directories, a bare repository, possibly a GitHub repository). The agent presents the entire plan, marks every external-effect step, and stops. One approval then covers the whole plan, including the initial manifest sync, so the owner is not asked step by step. See [authorization.md](authorization.md).

## Detect before planning

The plan must describe reality, so the agent checks both sides before presenting it: GitHub (does the repository exist) and the hub (do the bare repository and `sync` directory already exist, which remotes and branches does the bare have). The hub check is a single read-only SSH probe covered by the trigger phrase; see [authorization.md](authorization.md). Without it the plan can propose steps over existing state; see [edge-cases.md](edge-cases.md) case 10.

## Case A and Case B

The agent first detects whether the GitHub repository exists.

- **Case A (no repository)**: the bare repository is created first, then the GitHub repository (`gh repo create` is the only external effect that is not an SSH step), then the PC `origin` is pointed at the hub. The first publication to GitHub is deliberately left out and is a separate "push remoto".
- **Case B (repository exists, public or private)**: the bare repository is built by hand and the PC's existing `origin` is repointed.

## Why not `git clone --bare` in Case B

`git clone --bare` does not configure the fetch refspec, so `git fetch github` would not fill `github/*` and later diffs against `github/<default>` would silently have nothing to compare. Building the bare repository by hand (init, remote, fetch, branch) configures it correctly.

## Public repositories

A public repository changes nothing here: its history is already public. Private working files stay private only because they are never committed, so `.gitignore` is checked before the first `git add`.

## `.gitignore` and the manifest

`/.unison-paths` is added to `.gitignore` because the manifest is infrastructure, not project content. Editing `.gitignore` leaves a tracked change; the plan states it and the agent never commits it unasked.

Candidate manifest entries are proposed inside the plan (ignored directories that Git does not track), so the owner approves everything at once rather than answering a separate question.

## Manifest first

The manifest is synced and shown before the data. That makes the owner see exactly which paths will travel before anything moves. On every additional machine, the same applies: pull the manifest, review the list, then pull the data.

## Engram

If the repository already used Engram, repointing `origin` is not enough. See [edge-cases.md](edge-cases.md).

## Optional remote Engram settings

After installation, use Configuration → Change a value or:

```sh
fudou-ryouho-workflow config set engram.remoteBinary /home/user/go/bin/engram
fudou-ryouho-workflow config set engram.httpEndpoint http://127.0.0.1:7437
fudou-ryouho-workflow config set engram.mode remote
```

Reuse the configured SSH host and absolute hubHome. The remote data directory is
hubHome/.engram. Setting mode to off disables the launcher, not a rollback.
These keys neither select agents nor modify Markdown targets.
