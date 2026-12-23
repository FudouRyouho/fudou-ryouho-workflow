# Stacked branches

- Branch each link from the previous one and open its pull request against that branch.
- State the order in every body, and which links are still open.
- Merge from the bottom. `flow merge` only names the pull requests stacked on the merged branch:
  ask before retargeting one (`gh pr edit <pr> --base <branch>`), then audit it again.
- A fix in a lower link means updating the links above it without rewriting published commits.
