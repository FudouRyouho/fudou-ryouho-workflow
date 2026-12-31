---
name: grill-mvp
description: A relentless interview to cut an idea down to its MVP.
argument-hint: <idea>
disable-model-invocation: true
---

Read [grilling](../grilling/SKILL.md) and run that interview on the user's idea. Everything it says holds here. This skill only adds what the interview is _for_: agreeing on the **MVP**, the smallest version that shows whether the idea is worth continuing.

By invoking this skill the user asks for its rounds and its sub-agents, over any standing rule to ask one question at a time or to look facts up inline. Dispatch the sub-agents; don't do their searching yourself.

Start from what is already decided. If the project has an `odd/` or `ODD/` folder, have its status, decisions, specs and tasks read before the first round, along with any saved prompts from the user. A decision is settled when the user's own words back it: build on it, don't ask it again. Without a quote, don't guess whose it was: show it and ask whether it stands. If the user once accepted something that contradicts their own words, quote both and ask.

Every decision the user settles lands in one of three places:

- **AHORA**: the MVP fails to prove the idea without it.
- **DEJAR PUERTA**: not built now, but it constrains something built now. Name that constraint. If you can't, it is DESPUÉS.
- **DESPUÉS**: not built now, and nothing built now has to care.

What the user settles holds for every round after it. If a later decision strains it, say so once, in passing, and recommend what follows from their answer. Don't argue it again.

Say in your recommended answer where the decision lands and why, so "yes" settles both. Lean towards cutting: AHORA has to earn its place.

"I don't know" is a real answer. Record the decision as **PENDIENTE**, with what would settle it and which branches wait behind it, then keep going on the branches that don't. Never turn it into DESPUÉS or into your own recommendation. A fact you could look up is never PENDIENTE.

An unanswered question is still open: ask it again, never take silence as a yes.

Here the frontier is empty when every branch is settled or waits behind a PENDIENTE. Then close with the goal of the MVP, how the user will know it worked, and the four lists: AHORA, DEJAR PUERTA with its constraints, DESPUÉS, and PENDIENTE with what would settle each. If nothing was cut, say so and challenge AHORA once more before closing.

List any document that still contradicts what was agreed. Then ask the user to confirm the understanding is shared. Only after that, as a separate question, offer to save it to `odd/decisions/mvp-<name>.md`, with the user's own words next to each decision they back. Confirming the MVP is not an order to build it.
