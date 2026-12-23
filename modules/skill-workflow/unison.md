# Unison sync

Runs only when the user orders it, with one `-path` per line of `.unison-paths`. It applies only
when `.unison-paths` exists in the project root and `/.unison-paths` is in `.gitignore`.

### Fixed variables

- `<host>`: `{{host}}`
- `<gh-user>`: `{{ghUser}}`
- `<unison-remote>`: `{{unisonRemote}}`
- `<hub-home>`: `{{hubHome}}` (absolute home directory on the hub)
- `<hub>`: `~/projects/<name>/<name>.git` (bare repo on the hub)
- `<branch>`: the current branch. `<default>`: read from git.

### Unison manifest

- `.unison-paths` lists literal paths, one per line. A glob such as `design/*` matches nothing and fails silently.
- Always pass `-path .unison-paths` so the manifest travels too.
- Always ignore `-ignore 'Name *.exe' -ignore 'Name node_modules' -ignore 'Name *.sqlite*'`. Add project-specific patterns.
- Never use `-prefer`. In `-batch` mode a conflict is skipped: report it, resolve by hand.
- Never list a path if `git ls-files <path>` prints anything. A tracked path belongs to Git: `git rm --cached` first, then `.gitignore`.
- Never use `<hub>` or a deploy clone as the Unison replica. The replica is `~/projects/<name>/sync`.
- Deletions propagate. Keep `confirmbigdel` on.
- Unison state is tied to the local path: moving the folder triggers a full rescan on the next sync. Expect it.
- On Windows, a folder cannot be moved while any process (shell, orphaned server) has its cwd inside it.

{{os}}
