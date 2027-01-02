# Session lifecycle

The phrases below belong to the full rules. With the `/skill-workflow` skill the same steps run
through `flow push`, `publish`, `merge`, `pull`, `release` and `clean`. The invocation covers the work and
the push to the hub; one yes, with the branch ready, covers the rest.

1. **Open**: "pull local", then "realiza el unison sync". Nothing is edited locally yet, so only incoming changes apply. The agent reminds the owner if either is pending.
2. **Work** on a feature branch and commit.
3. **Close**: the agent lists what is pending and asks.
4. **Publish** with "push remoto", only when ordered.
5. **PR, review and merge** happen on GitHub.
6. **Bring the result back**: "pull remoto", then, if the owner agrees, "pull local" on each PC. This is the least tested step; see [verification-status.md](verification-status.md).

## Why "pull remoto" stops

"pull remoto" only updates the hub's `<default>` from GitHub. The agent stops there and checks whether the local branch fast-forwards. It recommends "pull local" only when there is no divergence and no probable conflict; otherwise it reports the problem and recommends nothing. Merging is a decision, not a side effect.

## Review on demand

"push local" is already the review gate. A deeper look at what would reach GitHub is available only when the owner asks: the commit list and the diff stat of the branch against `github/<default>`, read on the hub. It is never run proactively, so no extra mandatory step is added to the existing development rules.
