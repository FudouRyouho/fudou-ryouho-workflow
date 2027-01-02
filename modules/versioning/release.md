# Close a version

## 1. Where it stands

Read the rules and the current milestone. Find the last version and compare the places that hold it: manifests, local tag, changelog. If they differ, report it and ask which one is right before going on. A missing local tag proves nothing about the remote: check GitHub, or say that it was not checked.

## 2. Is it ready?

Report each exit criterion as met, not met or not verified, with its evidence. If one is not met, recommend between finishing it, moving it to a later version or not releasing yet. The user decides; never loosen a criterion to make it pass.

If the project closes versions by accumulated changes, say whether what is there is worth a release.

## 3. What changed

List the commits since the last version and compare them with the notes and the milestone, in both directions: changes without a note, and notes without a change. Describe what whoever uses the project will notice, not what the commits say. Look on purpose for what breaks the promise, even if no commit says so.

## 4. Propose

Show this and wait:

- **Number:** from X to Y, the rule that applies and the change that decides it.
- **Notes:** what is new, what was fixed, what breaks and what to do about it, and known limits.
- **Left out:** what moves to a later version.
- **What a yes prepares:** the exact files, the branch and the commit.

If only tests, documents or tooling changed, say that no version is needed, unless the rules ask for one.

## 5. Prepare

After the yes, follow the project's release steps. If its rules name a tool that generates numbers or notes, use it and never edit those by hand. Without steps of its own:

1. Create the branch `release/vX.Y.Z` from the default branch.
2. Change the number in every place that holds it, lockfiles included, and add the notes.
3. Run the project's checks.
4. Commit as `chore(release): vX.Y.Z`.

## 6. Hand over

Stop there. List what is pending, in order: push, pull request, merge, tag and release. The tag goes on the commit that reached the default branch, never on the release branch. Suggest `/skill-workflow` for the delivery when the project uses it, and say that the tag needs its own order.
