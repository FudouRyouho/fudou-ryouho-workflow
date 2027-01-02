# Audit

Before the stop, audit the branch:

1. Take the criteria of this task, and those of the originating issue, if any. For a pull request that
   already exists, read them from its body.
2. Record the commit. Audit its full diff against the default branch.
3. Report each criterion and each rule of the project that applies as met, not met or not verified,
   with its evidence.

Before the merge, confirm that the pull request head (`gh pr view <pr> --json headRefOid`) is that
commit and that its checks are green. No checks yet is not green. Use `--no-checks` only when the
repository has none and the user accepted that at the stop.

A new commit voids the audit: audit again. If only a fix for a failed check changed, show that
fix and ask.
