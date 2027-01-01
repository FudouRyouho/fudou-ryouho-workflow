# Define the rules

Agree with the person on how this project versions itself. This is a short close, not an exam: they decide what the project promises, you bring the versioning knowledge.

## Before asking

- Look up the facts: every place that holds a version number, local tags, changelog, release notes, automatic checks, milestones named in the documents, and who uses the project. Ask before querying GitHub or any other remote.
- Report what you found in two or three lines, contradictions included.
- Skip what is already settled. Name real parts and real changes of this project in every question.
- Give a recommended answer to each question, worded so that "yes" accepts it.
- At most two rounds. Invoking this skill accepts its rounds over a standing rule to ask one question at a time.
- "I don't know" is a real answer. Explain the difference with one case of this project and recommend. If it is still open, write your recommendation in the rules marked as provisional, with what would settle it.

## Round 1: the purpose

1. **What is versioning for here?** Who looks at the number, and what do they decide with it? Examples: whether to update, which copy is installed, what was finished and when.
2. **What does the number promise?** Name the one thing that must keep working between versions, such as a file format, a command or saved data. If nobody depends on anything yet, say so: then the number marks progress.
3. **One version or several?** Recommend one when the parts are used and released together. Several only when someone can use one part without the others.

## Round 2: evolution and criteria

Show the draft rules, already filled in from round 1, and ask about what is open:

4. **How does it evolve?** What raises each number, what needs no release, where it starts, and what has to be true to reach `1.0.0`. Say explicitly where a compatible addition goes while on `0.x`: projects differ, and it is the case that gets forgotten.
5. **When does a version close?** By goal, when its criteria are met, or by accumulated changes. Recommend by goal for new capabilities, and let fixes go out when they are ready.
6. **Which tools count from the start?** Propose only the ones that earn their place:

| Tool | Answers | Recommend when |
|---|---|---|
| Milestone | What are we trying to achieve now? | Work tends to scatter or grow |
| Issue | What is pending, and does it serve the goal? | There is more work than fits in one session |
| Changelog | What changed for whoever uses it? | Always, even if short |
| Version check | Do all the numbers match? | The number lives in more than one place |
| Automatic checks (CI) | Does it still work? | There are tests that finish in a reasonable time |

When milestones are used, recommend these limits: one sentence as the goal, exit criteria that can be checked, only one in progress, and an issue enters only if it serves the sentence. Work discovered on the way enters only if it does too.

## Prove it before writing

Run three real or likely changes of this project through the draft: a fix, a compatible addition and a change that breaks the promise. For each one show the resulting number and who notices. If two readings of a rule give different numbers, fix the rule.

## Write it

After the yes, write `docs/versioning.md`, or the place the project already uses, in the language of its documents:

1. What the number is for and what it promises.
2. What is versioned, and which place is the source of the number.
3. What raises each number, in a table with the examples just proved.
4. When a version closes, and the current milestone with its exit criteria.
5. Which tools are used, and for what.
6. How a version is released, step by step, with the steps that need the owner's order marked.

Keep it to what was agreed. Do not raise a number, create a changelog or add a check unless the yes covered it.
