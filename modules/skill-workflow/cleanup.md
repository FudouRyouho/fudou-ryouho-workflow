# Delete merged branches

Only on the user's order, for the branches the order covers. Never the default branch.

1. `fudou-ryouho-workflow flow pull`, when ordered or already done, so the local default branch is current.
2. For each branch, `git merge-base --is-ancestor <branch> <default>`. If it fails, the branch is not
   merged: leave it and report it. A squash or rebase merge also fails here.
3. Delete on GitHub from the hub: `ssh {{host}} 'git -C ~/projects/<name>/<name>.git push github --delete <branch>'`.
4. Delete on the hub: `git push origin --delete <branch>`.
5. Delete on the PC: `git branch -d <branch>`. Never `-D`.

Report what was deleted in each place and the commit each branch pointed to.
