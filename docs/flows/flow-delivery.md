# Flow: delivery

Commands: `flow` (push, publish, pull, merge) and `project flow`. Modules: `flow.js`, `projects.js`, `status-common.js`.
Back to the [architecture map](../architecture.md).

The responsibility: run the deterministic git and ssh steps that move a branch,
so that nobody composes those lines by hand.

| Command | Effect |
|---|---|
| `flow push` | Pushes the current branch to the hub. |
| `flow publish` | `flow push`, then from the hub to GitHub. |
| `flow pull` | On the hub, default branch and tags from GitHub; then the PC fast-forwards and switches to it. Files the update removed from disk are listed with the `git restore` command that brings each back, untracked. |
| `flow merge <pr> --head <commit>` | `gh pr merge` from the PC, only for the audited commit. The repository is read from the hub's `github` remote. |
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

- Never forces and never deletes a branch.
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
