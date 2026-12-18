# Release and distribution

## Channel

GitHub tags and releases. There is no npm registry publication: it needs an account and is hard to undo, and the audience today is one person on a few machines.

Install a specific version:

```sh
npm install -g github:FudouRyouho/fudou-ryouho-workflow#v0.1.0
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

Not built yet (T9). The plan is to compare the installed version with the latest GitHub release and report, never to update silently.

## Verified

- `npm pack` contains only `bin`, `src`, `modules`, `LICENSE`, `README.md` and `package.json` (14 files, 7.9 kB).
- Installing the packed tarball into a temporary prefix creates the `fudou-ryouho-workflow` command, and `install` works from it.

## Not verified

- Installing from the `github:` specifier: it needs the first tag to exist.
