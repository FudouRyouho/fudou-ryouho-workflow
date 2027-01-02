# Define the rules

Talk with the person until you both understand **why this project would be versioned**, and then how. The why comes first and is theirs: they may want to mark a stable version, know which copy is running, or nothing at all. Invoking this skill does not prove that the project needs versions. Ending with "not now" is a good result.

## See where it stands

Before speaking, form a picture of the project as it is **today**: what it does, whether it is still moving or already covers what it set out to do, and who depends on it. Compare the sources: commits, branches and tags, the code, issues and milestones, and the documents.

A document tells what someone believed the day it was written. Check its date against the commits that came after it, and its claims against the code or GitHub, before you build on it. When two sources disagree, one of them may just be old: say what each one shows and ask, don't call it an error.

## Open with the why

Start with what you saw, what supports it, and one question about their intention. Something like:

> The project has no versions, and it looks finished for what it set out to do: no commits since March and no open issues. Why do you want to version it now? To mark this as a stable first version, or do you plan to keep adding to it?

If it looks alive, half done or abandoned, say that instead. Word it as a reading they can correct. Don't recommend rules yet, and don't list every problem you found: mention one only if it changes this decision.

## Follow the answer

Let the answer decide what comes next. Ask only what is open and would change the rules, in short rounds, with your recommendation and **the reason for it in this project**. If the only reason is that this guide mentions it, leave it out. "I don't know" is a real answer: show the difference with a real case, recommend, and mark it provisional.

By the end these should be clear, whether asked, answered along the way or not needed here:

- **The purpose.** Who looks at the number and what it promises them.
- **How it evolves.** What raises each number, what needs no version, where it starts, and whether the parts go together or apart. On `0.x`, say where a compatible addition goes. Say also where the number lives and what ties it to an exact commit, usually a tag: without that, a version is only a name. A finished project may need just a name for what exists and one line about fixes.
- **What is accepted from the start.** When a version closes, and which tools help with that: milestones, issues, a changelog, a check that the numbers match, CI. Each one solves a problem; recommend it when this project has that problem. If they use milestones, one sentence as the goal, exit criteria that can be checked, and one in progress at a time keep the work focused.

## Show it before writing

Show the rules as they would be written, as short as the project allows, tried on real changes from its history. If a change fits two reasonable readings, show both with that change and the number each one gives, and let them choose. Don't settle it for them. Say what you could not verify and what you assumed.

After the yes, write them to `docs/versioning.md`, or where the project already keeps them, in the language of its documents. Raising a number, creating a changelog or adding a check needs its own yes.
