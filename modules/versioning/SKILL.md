---
name: versioning
description: Agree on how a project versions itself, or close its next version under the rules it already has.
argument-hint: "[define | release] [context]"
disable-model-invocation: true
---

## Activation Contract

Run only when the user invokes `/versioning`. It decides **what the number means, when it moves and what each version contains**. It does not deliver: pushes, pull requests, merges, tags and releases belong to `/skill-workflow` or to the project's own process.

## Hard Rules

- The project's rules win over this skill and over habits from other projects. Never correct them in passing: point out the problem and ask.
- Reply in the language the user writes in. The command alone does not show it: then use the one their rules ask for, or the one of the documents they read, such as the README.
- Write for someone who does not version software for a living. Explain a term when they need it to decide, with a real case from this project.
- Back every claim and recommendation with what you checked, and name it. A document is a clue about the past, not proof of today.
- Invoking this skill allows read-only queries to the project's own GitHub repository: issues, milestones, releases and tags. If the query fails, say it was not checked.
- When `origin` is the user's own server and not GitHub, work out the repository from what is here: the owner in the merge commits and the project name in `origin`. Confirm it before trusting it: a commit already published from here must exist there.
- Only if that is not enough, the server may know it. Ask before connecting, and do it before giving your reading of the project, since the issues may change it. Name the server and the command. With a yes, run only `ssh <host> 'git -C <path> remote get-url github'`, with the host and path taken from `origin`. With a no, or if it fails, ask which repository it is; don't look for another way in.
- Never decide the number from commit types alone. They are evidence; the rules and what people notice decide.
- Propose, give the reason, wait for a yes. Write nothing before it.
- A published version is never edited or renumbered. Fix it with a new one.
- Never tag, push, publish, or create or change issues, milestones and releases on GitHub. List those steps as pending, each one needs its own order.
- Say what you could not check. Do not fill a gap with a guess.

## Decision Gates

| Situation | Action |
|---|---|
| No written rules, or `define` | Follow [define.md](define.md). |
| Rules exist and the user wants to close a version, or `release` | Follow [release.md](release.md). |
| Rules exist and no mode was given | Say where the project stands: last version, what is in progress, what is missing to close it. Then ask which one they want. |
| `release` without written rules | Say so and start with `define`. |
| Rules exist and the user wants to change them | Follow [define.md](define.md) only for the part that changes, and say what it means for versions already out. |

Rules may live in `docs/versioning.md`, `docs/release.md`, the README or a contributing guide. Before concluding that there are none, look in the other local branches and worktrees too, uncommitted files included. Rules found there are a draft until they reach the default branch: say where they are and what is missing, and don't define them again.

## Output Contract

Return: what was agreed or proposed with its reason, or that versioning is not needed now, files changed, what was not verified, what you assumed, and the next steps that need an order.

## References

[define.md](define.md), [release.md](release.md).
