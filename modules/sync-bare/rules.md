## Sync Workflow (sync-bare)

Applies only when `.unison-paths` exists in the project root AND `/.unison-paths` is in `.gitignore`.
Otherwise stay inactive. The only way to start it is the trigger "inicia el workflow de sync-bare".

### Fixed variables

- `<host>`: `{{host}}`
- `<gh-user>`: `{{ghUser}}`
- `<unison-remote>`: `{{unisonRemote}}`
- `<hub-home>`: `{{hubHome}}` (absolute home directory on the hub)
- `<hub>`: `~/projects/<name>/<name>.git` (bare repo on the hub)
- `<branch>`: the current branch. `<default>`: read from git.

### Triggers

- Each operation runs only on its exact trigger phrase. Never infer a trigger from context.
- The trigger phrase IS the explicit authorization, scoped to `<host>` and that operation. It does not carry over to the next turn.
- "push local": `git push origin <branch>`. Never `--all` or `--mirror`.
- "pull local": `git pull`.
- "push remoto": `ssh <host> 'git -C <hub> push github <branch>'`.
- "pull remoto": `ssh <host> 'git -C <hub> fetch github && git -C <hub> fetch github <default>:<default>'`. STOP there.
- "realiza el unison sync": run the Unison command of the current OS section, one `-path` per line of `.unison-paths`.
- "inicia el workflow de sync-bare": run the single read-only hub probe (see Setup plan), then present the full setup plan, mark the external-effect steps, STOP and wait for approval.

### Rules

- Never publish to GitHub without "push remoto" in the same turn.
- The PC has no `github` remote. Debian is the only exit door.
- Never show or run the hub diff unless asked. When asked: `ssh <host> 'git -C <hub> log --oneline github/<default>..<branch>'` and `ssh <host> 'git -C <hub> diff --stat github/<default> <branch>'`.
- After "pull remoto": check whether the local branch fast-forwards. Recommend "pull local" only with no divergence and no probable conflict. Otherwise report the problem and recommend nothing.
- On session close: list what is pending (uncommitted changes, "push local", Unison sync). Ask. Never run it.
- Name the bare repo `<name>.git`. Never `repo.git`: tools derive the project name from the `origin` basename.
- Never probe or reuse ambient SSH agents or sockets.

### Name resolution

Local folder name is not the project name. Resolve `<name>` in order, stop at first match:

1. `origin` is `.../projects/<name>/<name>.git`: use `<name>`.
2. `origin` is GitHub: use the repository name from the URL.
3. No remote: ask whether to use the current folder slug. STOP and wait.

### Setup plan

Present the whole plan before running any write. Mark external-effect steps (every SSH step to the hub, `gh repo create`). One approval covers the plan, including the initial manifest sync.

Detect state first, in this order, and never assume a case without the evidence:

1. GitHub: does the repository exist? (`gh repo view <gh-user>/<name>`).
2. Hub: the trigger authorizes ONE read-only SSH probe to `<host>`, nothing else: `ssh <host> 'ls -d ~/projects/<name>/<name>.git ~/projects/<name>/sync 2>&1; git -C <hub> remote -v 2>&1; git -C <hub> branch -a 2>&1'`. Resolve `<name>` first. If SSH fails, report it and stop; never retry with other channels.

Build the plan from both results. If the hub bare repository or `sync` directory already exists, mark those steps "already present, skipped", never propose `mkdir`, `git init` or `remote add` over existing state, and report any mismatch (missing `github` remote, missing `<default>` branch, unexpected remote URL) as a decision for the owner. Present the evidence (probe output) inside the plan.

Propose the `.unison-paths` entries inside the plan: directories listed in `.gitignore` that `git ls-files` does not list. Never ask for them as a separate question. Ask only for approval, then STOP.

Editing `.gitignore` leaves a tracked change. State it in the plan. Never commit it without being asked.

Both cases, on the hub: `mkdir -p ~/projects/<name>/sync`

Case A (no GitHub repository):

1. `git init --bare --initial-branch=<default> <hub>` on the hub.
2. `gh repo create <gh-user>/<name> --private`. External effect.
3. `git -C <hub> remote add github https://github.com/<gh-user>/<name>.git` on the hub.
4. On the PC: `git remote add origin <host>:projects/<name>/<name>.git`, then `git push origin <default>`.
5. First publication to GitHub is a "push remoto". Never run it in the setup.

Case B (GitHub repository exists):

- Never use `git clone --bare`: it does not set the fetch refspec.
- On the hub: `git init --bare --initial-branch=<default> <hub>`, then in `<hub>`: `git remote add github https://github.com/<gh-user>/<name>.git`, `git fetch github`, `git branch <default> github/<default>`.
- On the PC: `git remote set-url origin <host>:projects/<name>/<name>.git`, `git fetch origin`, `git branch -vv`.
- Engram identity: when `.engram/config.json` is absent, write `{"project_name": "<name>"}` in it and add `/.engram/config.json` to `.git/info/exclude`. Verify with `fudou-ryouho-workflow doctor engram --project <path>`.
- Check `.gitignore` before the first `git add`: private files stay private only because they are never committed.

Then, both cases:

1. Add `/.unison-paths` to `.gitignore`.
2. Write `.unison-paths`.
3. Sync only the manifest first, show its list, then sync the data.

### Unison manifest

- `.unison-paths` lists literal paths, one per line. A glob such as `design/*` matches nothing and fails silently.
- Always pass `-path .unison-paths` so the manifest travels too.
- Always ignore `-ignore 'Name *.exe' -ignore 'Name node_modules' -ignore 'Name *.sqlite*'`, and the `.env` and Claude patterns of the command below. Add project-specific patterns.
- Never use `-prefer`. In `-batch` mode a conflict is skipped: report it, resolve by hand.
- Never list a path if `git ls-files <path>` prints anything. A tracked path belongs to Git: `git rm --cached` first, then `.gitignore`.
- Never use `<hub>` or a deploy clone as the Unison replica. The replica is `~/projects/<name>/sync`.
- Deletions propagate. Keep `confirmbigdel` on.
- Unison state is tied to the local path: moving the folder triggers a full rescan on the next sync. Expect it.
- On Windows, a folder cannot be moved while any process (shell, orphaned server) has its cwd inside it.

### SO

{{os}}
