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
2. Hub: the invocation authorizes ONE read-only SSH probe to `<host>`, nothing else: `ssh <host> 'ls -d ~/projects/<name>/<name>.git ~/projects/<name>/sync 2>&1; git -C <hub> remote -v 2>&1; git -C <hub> branch -a 2>&1'`. Resolve `<name>` first. If SSH fails, report it and stop; never retry with other channels.

Build the plan from both results. If the hub bare repository or `sync` directory already exists, mark those steps "already present, skipped", never propose `mkdir`, `git init` or `remote add` over existing state, and report any mismatch (missing `github` remote, missing `<default>` branch, unexpected remote URL) as a decision for the owner. Present the evidence (probe output) inside the plan.

Propose the `.unison-paths` entries inside the plan: directories listed in `.gitignore` that `git ls-files` does not list. Never ask for them as a separate question. Ask only for approval, then STOP.

Editing `.gitignore` leaves a tracked change. State it in the plan. Never commit it without being asked.

Both cases, on the hub: `mkdir -p ~/projects/<name>/sync`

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
- If the repository already used Engram, delete `.git/engram-project-identity.json` after repointing `origin`. A project with `.engram/config.json` is not affected.
- Check `.gitignore` before the first `git add`: private files stay private only because they are never committed.

Then, both cases:

1. Add `/.unison-paths` to `.gitignore`.
2. Write `.unison-paths`.
3. Sync only the manifest first, show its list, then sync the data.
