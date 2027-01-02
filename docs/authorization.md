# Authorization

## The trigger phrase is the authorization

This applies to targets that carry the full rules. The Claude target with the skill installed gets
the short block instead: an order in the current turn, usually a `/skill-workflow` invocation,
authorizes the steps it names and nothing else. In `/skill-workflow`, the invocation covers the work and the
push to the hub; with the branch ready the agent stops once, and a yes there authorizes the sequence it
listed until it ends. A failure, a changed scope or a possible loss stops it again.

With the full rules, each operation runs only on its exact trigger phrase. The phrase is the explicit authorization, with two limits:

- **Scope**: it covers `<host>` and that one operation, nothing else.
- **Lifetime**: it does not carry over to the next turn. A later operation needs its own phrase.

The agent never infers a trigger from context. "It looks like you want to push" is not a trigger.

`flow push`, `flow publish` and `flow pull` run these steps from the CLI, and
`flow merge`, `flow clean` and `flow release` merge a pull request, delete merged
branches and publish a version from the PC. They do not
authorize anything: an agent still needs the matching order before running them.

## Why

Remote operations are hard to undo and outward-facing. Permission to develop locally is not permission to touch the hub or GitHub. A fixed phrase is cheap for the owner to type and impossible to confuse with conversation.

## The one exception: setup

"inicia el workflow de sync-bare" does not write anything on its own. It authorizes one read-only SSH probe to `<host>` (list the hub paths, `remote -v`, `branch -a`) so the plan reflects the real hub state, then the agent presents a complete plan with the external-effect steps marked and stops. Approving that plan authorizes the whole plan, including the initial manifest sync. It does not authorize a publication to GitHub: the first "push remoto" is always a separate order.

## No ambient access

The agent never discovers or reuses SSH agents, ControlMaster sockets or other already-open channels. An open channel is not permission. The connection is made only because a trigger asked for it.

## Session close

At session close the agent lists what is pending (uncommitted changes, "push local", Unison sync), asks, and never runs any of it. This reminder is specified but not yet exercised; see [verification-status.md](verification-status.md).
