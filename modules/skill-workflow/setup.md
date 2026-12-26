# Set up the hub for a repository

Needs the user's approval of the whole plan before any write.

### Fixed variables

- `<host>`: `{{host}}`
- `<gh-user>`: `{{ghUser}}`
- `<unison-remote>`: `{{unisonRemote}}`
- `<hub-home>`: `{{hubHome}}` (absolute home directory on the hub)
- `<hub>`: `~/projects/<name>/<name>.git` (bare repo on the hub)
- `<branch>`: the current branch. `<default>`: read from git.

Name the bare repository `<name>.git`, never `repo.git`: tools derive the project name from the
`origin` basename.

### Name resolution

Local folder name is not the project name. Resolve `<name>` in order, stop at first match:

1. `origin` is `.../projects/<name>/<name>.git`: use `<name>`.
2. `origin` is GitHub: use the repository name from the URL.
3. No remote: ask whether to use the current folder slug. STOP and wait.

### Setup plan

Present the whole plan before running any write. Mark external-effect steps (every SSH step to the hub, `gh repo create`). One approval covers the plan, including the initial manifest sync.

Detect state first, in this order, and never assume a case without the evidence:

1. GitHub: does the repository exist? (`gh repo view <gh-user>/<name>`).
2. Hub: the invocation authorizes ONE read-only SSH probe to `<host>`, nothing else: `ssh <host> 'ls -d ~/projects/<name>/<name>.git ~/projects/<name>/sync 2>&1; git -C <hub> remote -v 2>&1; git -C <hub> branch -a -v 2>&1; find ~/projects/<name>/sync -name node_modules -prune -o -print 2>&1; cat ~/projects/<name>/sync/.unison-paths 2>&1; find ~/projects/<name>/sync 2>&1 | LC_ALL=C sort -f | uniq -Di'`. The last part lists names that differ only in case, which a Windows PC cannot keep both of. Resolve `<name>` first. If SSH fails, report it and stop; never retry with other channels.

Build the plan from both results. When the hub already has the bare repository and `sync` and this PC is not connected to them, that is Case C. If the hub bare repository or `sync` directory already exists, mark those steps "already present, skipped", never propose `mkdir`, `git init` or `remote add` over existing state, and report any mismatch (missing `github` remote, missing `<default>` branch, unexpected remote URL) as a decision for the owner. Present the evidence (probe output) inside the plan.

Propose the `.unison-paths` entries inside the plan: directories listed in `.gitignore` that `git ls-files` does not list. Never ask for them as a separate question. Ask only for approval, then STOP.

Editing `.gitignore` leaves a tracked change. State it in the plan. Never commit it without being asked.

Cases A and B, on the hub: `mkdir -p ~/projects/<name>/sync`

Case A (no GitHub repository):

1. `git init --bare --initial-branch=<default> <hub>` on the hub.
2. `gh repo create <gh-user>/<name> --private`. External effect.
3. `git -C <hub> remote add github https://github.com/<gh-user>/<name>.git` on the hub.
4. On the PC: `git remote add origin <host>:projects/<name>/<name>.git`, then `git push origin <default>`.
5. First publication to GitHub is `flow publish`. Never run it in the setup.

Case B (GitHub repository exists):

- Never use `git clone --bare`: it does not set the fetch refspec.
- On the hub: `git init --bare --initial-branch=<default> <hub>`, then in `<hub>`: `git remote add github https://github.com/<gh-user>/<name>.git`, `git fetch github`, `git branch <default> github/<default>`.
- On the PC: `git remote set-url origin <host>:projects/<name>/<name>.git`, `git fetch origin`, `git branch -vv`.
- Check `.gitignore` before the first `git add`: private files stay private only because they are never committed.

Then, cases A and B:

1. Add `/.unison-paths` to `.gitignore`.
2. Write `.unison-paths`.
3. Sync only the manifest first, show its list, then sync the data.

Case C (the hub exists, this PC is not connected). Offer the user `fudou-ryouho-workflow project setup <path>`, which does these steps and asks them to confirm in a terminal; do not run it yourself. Otherwise follow them. Nothing here writes the hub repository:

1. On the PC: `git remote set-url origin <host>:projects/<name>/<name>.git` (`git remote add` when there is none), `git fetch origin`, `git branch -vv`, then `git rev-list --left-right --count <default>...origin/<default>`. Report a divergence and stop.
2. Take `.unison-paths` from the hub: never propose a new one over it. Pull only the manifest first ([unison.md](unison.md)).
3. Check every entry: `git ls-files <entry>` prints nothing and `git check-ignore <entry>` prints it. Ignore a missing one in `.git/info/exclude`. A tracked one is a decision for the owner.
4. Show the hub listing and what the pull will bring. Pull the data after the approval, then verify it.

Every case, Engram identity: when `.engram/config.json` is absent, write `{"project_name": "<name>"}` in it and add `/.engram/config.json` to `.git/info/exclude`. Then run `fudou-ryouho-workflow doctor engram --project <path>`: it must answer `<name>`; report any other answer.
