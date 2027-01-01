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
- Write for someone who does not version software for a living. Explain each term the first time, with a real case from this project.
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

Rules may live in `docs/versioning.md`, `docs/release.md`, the README or a contributing guide. Look before concluding that there are none.

## Output Contract

Return: what was agreed or proposed with its reason, files changed, what was not verified, what you assumed, and the next steps that need an order.

## References

[define.md](define.md), [release.md](release.md).
