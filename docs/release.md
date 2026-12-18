# Release and distribution

## Channel

GitHub tags and releases. There is no npm registry publication: it needs an account and is hard to undo, and the audience today is one person on a few machines.

Install a specific version:

```sh
npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.2.0
```

## Versioning

Semantic versioning, tags named `vX.Y.Z`. While the major version is 0, a minor bump may change behavior. The version lives in `package.json` only.

## Release process

1. Tests pass: `npm test`.
2. Everything intended is committed on `main`, and `main` is on GitHub ("push local", then "push remoto").
3. `npm version <patch|minor|major>` bumps `package.json` and creates the commit and the `vX.Y.Z` tag.
4. Push the commit and the tag to GitHub through the hub, with an explicit "push remoto" naming the branch and the tag.
5. `gh release create vX.Y.Z --generate-notes`.

A release is outward-facing: it is created only on the owner's explicit order.

## Self-update

`upgrade` compares the installed version with the latest GitHub release (public API, no credentials) and prints the exact `npm install -g github:...#vX.Y.Z` command. It never installs by itself. It also checks the local Unison version against the version in the configured `unisonRemote` path (Unison must match on every machine), without contacting the hub. `upgrade --sync` runs `sync` after the check.

## Verified

- `npm pack` contains only `bin`, `src`, `modules`, `LICENSE`, `README.md` and `package.json` (14 files, 7.9 kB).
- Installing the packed tarball into a temporary prefix creates the `fudou-ryouho-workflow` command, and `install` works from it.

- Installing from the `github:` specifier (v0.1.0, temporary prefix).
- `upgrade` against the real GitHub API reports v0.1.0 as latest.

## Not verified

- The update path end to end (`upgrade` reporting a release newer than the installed one and the printed command working): it needs a second release.
