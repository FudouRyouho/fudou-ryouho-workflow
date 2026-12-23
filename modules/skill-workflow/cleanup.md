# Delete merged branches

Only on the user's order, for the branches the order covers. Never the default branch.

1. `fudou-ryouho-workflow flow pull`, when ordered or already done, so the local default branch is current.
2. Refresh every copy: `git fetch --prune origin`, and
   `ssh {{host}} 'git -C ~/projects/<name>/<name>.git fetch --prune github'`.
3. For each branch, run `git merge-base --is-ancestor <ref> <default>` on every copy that exists:
   `<branch>` and `origin/<branch>` on the PC, `<branch>` and `github/<branch>` on the hub. A remote
   copy can hold commits the local one lacks. If any check fails, leave the branch everywhere and
   report it. A squash or rebase merge also fails here.
4. Delete on GitHub from the hub: `ssh {{host}} 'git -C ~/projects/<name>/<name>.git push github --delete <branch>'`.
5. Delete on the hub: `git push origin --delete <branch>`.
6. Delete on the PC: `git branch -d <branch>`. Never `-D`.

Report what was deleted in each place and the commit each branch pointed to.
