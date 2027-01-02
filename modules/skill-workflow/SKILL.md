---
name: skill-workflow
description: Deliver a task through the hub workflow (branch, commits, pull request, audit, merge, release), with one approval.
argument-hint: <task and scope>
disable-model-invocation: true
---
<!-- fudou-ryouho-workflow:skill -->

## Activation Contract

Run only when the user invokes `/skill-workflow`. The task and its scope are `$ARGUMENTS`. With no
scope, ask for it and stop. The invocation authorizes the work up to [the stop](#the-stop), including
`flow push`. The user's yes there authorizes the whole sequence it lists, also across turns while
checks run. Nothing else is authorized.

## Hard Rules

- The user owns the criteria and every final decision. You program and plan.
- Git delivery goes through `fudou-ryouho-workflow flow`. Never compose a push, publish, pull,
  merge, tag or branch deletion command yourself. If the CLI refuses, report its message and stop; do
  not work around it.
  The only exception is the steps of a [setup.md](setup.md) plan the user approved.
- Retargeting a stacked pull request needs the user's yes ([stacked.md](stacked.md)).
- Never publish to GitHub, merge, release or delete a branch before the yes.
- Merge only the commit you audited. Delete only branches already merged.
- Never force a push or rewrite published history.
- Never probe or reuse ambient SSH agents or sockets.
- The PC has no `github` remote: the hub is the only way out.
- Never show the hub diff unless asked. When asked: `ssh {{host}} 'git -C <hub> log --oneline
  github/<default>..<branch>'` and `ssh {{host}} 'git -C <hub> diff --stat github/<default> <branch>'`,
  where `<hub>` is `~/projects/<name>/<name>.git`.

## The stop

There is one, when the branch is ready, audited ([audit.md](audit.md)) and on the hub. Show together:

- each criterion with its evidence, and what is not met or not verified;
- the title and body of the pull request;
- what the user must try, with the exact steps, or that there is nothing to try;
- what the yes runs: publish, pull request, checks, merge, update of the hub and the PC, and deletion of
  the branch. For a release also the tag and its notes, the milestone to close and the branches to delete, by name;
- if the repository runs no checks on pull requests, or on the default branch for a release: the yes
  accepts going on without them.

Then wait. After the yes, run the sequence to the end without asking again or announcing each step.

Stop and ask in the middle only when:

- a check fails, or the CLI refuses a step;
- a criterion or a rule of the project is not met;
- the scope or the audited commit changes;
- something could be lost;
- a decision that belongs to the user appears.

## Decision Gates

| Situation | Action |
|---|---|
| Before working | State the criteria and start. Ask first only if one of them depends on a decision of the user. |
| Commit split or branch name unclear from the criteria | Ask. Otherwise decide. |
| Work depends on an unmerged branch | Read [stacked.md](stacked.md). |
| Repository has no hub yet, or this PC is not connected to it | Read [setup.md](setup.md). |
| The task is only deleting branches | Read [cleanup.md](cleanup.md). |
| Ignored paths must travel | Read [unison.md](unison.md), only when Unison is ordered. |

## Execution Steps

1. Build the criteria from the conversation, the project and the goal's scope. No criteria file.
2. Branch, then work in commits until the branch goal is met. Run the project's checks.
3. `fudou-ryouho-workflow flow push` sends the branch to the hub. Audit it.
4. [The stop](#the-stop). Wait for the yes.
5. `fudou-ryouho-workflow flow publish`.
6. `gh pr create --base <base>` with the approved title and body. The body holds the accepted criteria,
   so a later session audits against them.
7. Wait for the checks (`gh pr checks <pr> --watch`), in the background if they are long.
8. `fudou-ryouho-workflow flow merge <pr> --head <audited commit>`.
9. `fudou-ryouho-workflow flow pull`.
10. For a release, wait for the checks of the merge commit, then
    `fudou-ryouho-workflow flow release <tag> --commit <merge commit> --notes-file <file>`, and close the milestone.
11. `fudou-ryouho-workflow flow clean <branch>...` with the approved branches.

`--dry-run` shows what a step would run; `--path <checkout>` selects another checkout.

## Output Contract

At the end, report once: what was delivered, the commit and where it is (PC, hub, GitHub), the links,
what was kept or not verified and why. List what is pending. Never run it.

## References

[audit.md](audit.md), [cleanup.md](cleanup.md), [stacked.md](stacked.md), [setup.md](setup.md), [unison.md](unison.md).
