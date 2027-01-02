# Delete merged branches

For a task that is only this. In a delivery, the yes already covers its own branches.

1. `fudou-ryouho-workflow flow pull` if the default branch may be behind. It switches the checkout to it.
2. `fudou-ryouho-workflow flow clean` lists the merged branches and the ones it keeps, with the reason.
   It deletes nothing.
3. If the invocation already covers them (by name, or "the merged ones"), go on. Otherwise show the
   list and wait.
4. `fudou-ryouho-workflow flow clean <branch>...` deletes them on GitHub, the hub and the PC.

Leave what it keeps. Do not delete a copy by hand. A squash or rebase merge is kept too: report it.
A branch checked out in a worktree needs that worktree removed first. Before asking, look at its
uncommitted and ignored files, which would be lost, and name them.
