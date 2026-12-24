---
name: skill-workflow
description: Deliver a task through the hub workflow (branch, commits, push, pull request, audit, merge).
argument-hint: <task and scope>
disable-model-invocation: true
---
<!-- fudou-ryouho-workflow:skill -->

## Activation Contract

Run only when the user invokes `/skill-workflow`. The task and its scope are `$ARGUMENTS`. With no
scope, ask for it and stop. The invocation authorizes the steps it names and nothing else.

## Hard Rules

- The user owns the criteria and every final decision. You program and plan.
- Git delivery goes through `fudou-ryouho-workflow flow`. Never compose a push, publish, pull or
  merge command yourself. If the CLI refuses, report its message and stop; do not work around it.
  The only exceptions are the steps of a [setup.md](setup.md) plan the user approved and an ordered
  [branch cleanup](cleanup.md).
- Retargeting a stacked pull request needs the user's yes ([stacked.md](stacked.md)).
- Never publish to GitHub unless the invocation or a later message orders it.
- Never merge unless ordered, and only the commit you audited.
- Delete a branch only when the user orders it, and only one already merged ([cleanup.md](cleanup.md)).
- Never force a push or rewrite published history.
- Never probe or reuse ambient SSH agents or sockets.
- The PC has no `github` remote: the hub is the only way out.
- Never show the hub diff unless asked. When asked: `ssh {{host}} 'git -C <hub> log --oneline
  github/<default>..<branch>'` and `ssh {{host}} 'git -C <hub> diff --stat github/<default> <branch>'`,
  where `<hub>` is `~/projects/<name>/<name>.git`.

## Decision Gates

| Situation | Action |
|---|---|
| Before working | Present the criteria summary. Wait for the user to accept or adjust it. |
| Before opening a pull request | Show title and body. Wait. |
| After the audit | Report it. Merge only if the invocation already set that condition and it holds. |
| Commit split or branch name unclear from the criteria | Ask. Otherwise decide. |
| Work depends on an unmerged branch | Read [stacked.md](stacked.md). |
| Repository has no hub yet, or this PC is not connected to it | Read [setup.md](setup.md). |
| The user orders deleting branches | Read [cleanup.md](cleanup.md). |
| Ignored paths must travel | Read [unison.md](unison.md), only when Unison is ordered. |

## Execution Steps

1. Build the criteria from the conversation, the project and the goal's scope. No criteria file.
2. Branch, then work in commits until the branch goal is met. Run the project's checks.
3. `fudou-ryouho-workflow flow push` sends the branch to the hub.
4. `fudou-ryouho-workflow flow publish` when the branch is closed or bounded and publishing is ordered.
5. Pull request (`gh pr create --base <base>`): write the accepted criteria in the body, so a later session audits against them.
6. Audit: read [audit.md](audit.md).
7. `fudou-ryouho-workflow flow merge <pr> --head <audited commit>`, only when ordered.
8. `fudou-ryouho-workflow flow pull`, only when ordered.

`--dry-run` shows what a step would run; `--path <checkout>` selects another checkout.

## Output Contract

Report what was done, the commit and where it is (PC, hub, GitHub), what failed or was not
verified, and the next step that needs an order. On close, list what is pending. Never run it.

## References

[audit.md](audit.md), [cleanup.md](cleanup.md), [stacked.md](stacked.md), [setup.md](setup.md), [unison.md](unison.md).
