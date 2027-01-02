# Flow: delivery

Commands: `flow` (push, publish, pull, merge, clean, release) and `project flow`.
Modules: `flow.js`, `flow-clean.js`, `flow-release.js`, `flow-common.js`, `projects.js`, `status-common.js`.
Back to the [architecture map](../architecture.md).

The responsibility: run the deterministic git and ssh steps that move a branch,
so that nobody composes those lines by hand.

| Command | Effect |
|---|---|
| `flow push` | Pushes the current branch to the hub. |
| `flow publish` | `flow push`, then from the hub to GitHub. |
| `flow pull` | On the hub, default branch and tags from GitHub; then the PC fast-forwards and switches to it. Files the update removed from disk are listed with the `git restore` command that brings each back, untracked. |
| `flow merge <pr> --head <commit>` | `gh pr merge` from the PC, only for the audited commit. The repository is read from the hub's `github` remote. |
| `flow clean [<branch>...]` | Lists merged branches; with names, [deletes them](#clean) in every copy. |
| `flow release <tag> --commit <commit>` | [Tags and releases](#release) a merged commit. |
| `project flow push\|publish\|pull [name\|path]` | The same for a registered project or a path, from any directory. A name must be registered and enabled. |

```mermaid
flowchart TD
  cmd(["flow push or publish"]) --> pre{"Preflight<br/>named branch, origin is the configured hub,<br/>push URL equals fetch URL"}
  pre -- refused --> stop1["exit 1, nothing sent"]
  pre -- ok --> push["git push origin branch"]
  push -- rejected --> stop2["exit 1, GitHub not attempted"]
  push -- publish --> hub["on the hub: git push github branch<br/>then compare both tips with the local commit"]
  push -- "push only" --> done["exit 0"]
  hub -- failed --> partial["exit 2, the hub keeps the branch"]
  hub -- same commit --> done
```

- Never forces. Only `clean` deletes branches, and only the ones named.
- `merge` refuses a closed, draft or unmergeable pull request, another head,
  and failing or pending checks. A pull request with no checks needs
  `--no-checks`. It does not audit, pull or retarget stacked pull requests: it
  names them. It is not in the project menu. If `gh` accepts the merge but it
  cannot be confirmed, `merged` is `null` and the exit code is 2.
- `pull` refuses uncommitted tracked changes, and never overwrites an ignored
  file that the update tracks. A hub that is only ahead of GitHub
  keeps its commits; a divergence on the hub or the PC stops it, and the
  checkout stays on its branch. A tag moved on GitHub also stops the hub step:
  tags are never overwritten. Exit 1: PC not touched. Exit 2: hub updated,
  PC not.
- The commit found by the preflight is what is sent, on both hops.
- `--expect "<destination> <branch> <commit>"` refuses when any of them differs
  from a previous `--dry-run`; the menu uses it after its confirmation.
- Uncommitted changes are listed and do not block: only commits travel.
- `--dry-run` runs nothing and prints what would run in POSIX shell form,
  including the script sent to the hub. `--path` selects a checkout.
- `--json` uses the [envelope](../json.md).
- Both transports use the isolated ssh options: no agent, no shared connection.
- The command does not decide whether publishing is authorized.

## `pull` results

`hub`: `synced` (it holds GitHub's default branch and tags) or `failed`.
`pc`: `updated`, `already up to date`, `ahead of the hub`, `not touched` or `failed`.

## Clean

`flow clean` reads every copy of each branch: GitHub and the hub, after a
`fetch --prune` on the hub, and the PC. Without names it only lists. With names
it deletes GitHub's copy first, then the hub's and the PC's.

```mermaid
flowchart TD
  cmd(["flow clean branch..."]) --> tip{"Does the PC have GitHub's<br/>latest default branch?"}
  tip -- no --> pull["exit 1: run flow pull"]
  tip -- yes --> merged{"Every copy contained<br/>in GitHub's default branch?"}
  merged -- no --> kept["Kept everywhere, with the reason"]
  merged -- yes --> free{"Default branch, base of an open<br/>pull request, or checked out?"}
  free -- yes --> kept
  free -- no --> del["Delete on GitHub, hub, PC"]
```

- A squash or rebase merge leaves commits that the default branch does not
  contain, so the branch is kept.
- Each remote deletion carries the commit that was checked
  (`--force-with-lease`) and is atomic: if one copy moved meanwhile, that step
  deletes nothing.
- A failure stops there. Run it again: it goes on with the copies that are left.
- A branch checked out in any worktree is kept; removing a worktree is up to you.
- Exit 0: everything named is gone, or the list was printed. Exit 1: refused,
  nothing deleted. Exit 2: something named is still there.

## Release

`flow release <tag>` refuses before creating anything when the commit is not one
the default branch was at (the merge commit, not one of the merged branch), its
checks are not green, or the tag exists on another commit. A commit without checks needs
`--no-checks`. A tag with a suffix, such as `v1.0.0-rc.1`, makes a prerelease.

Then `gh release create` makes the tag and the release, and only that tag is
fetched to the hub and the PC; the checkout stays on its branch. Exit 2 means that
the release was not confirmed or the tag did not reach a copy: run the same
command again, and an existing release is not created twice. It does not change
the version number, close milestones or deploy.

`clean` and `release` are not in `project flow` or the project menu; use `--path`.
