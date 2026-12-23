# Audit before merge

1. Read the accepted criteria from the pull request body and the originating issue, if any.
2. Record the head commit (`gh pr view <pr> --json headRefOid`). Audit that commit's full diff.
3. Report each criterion as met, not met or not verified, with its evidence.
4. Checks must be green. A pull request with no checks yet is not green. Use
   `flow merge --no-checks` only when the repository has no checks and the user accepted that.
5. A new commit voids the audit: audit again.

The verdict unlocks a merge only under the condition the user wrote in the invocation.
