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
- Always ignore `-ignore 'Name *.exe' -ignore 'Name node_modules' -ignore 'Name *.sqlite*'`, and the `.env` and Claude patterns of the command below. Add project-specific patterns.
- Every path must also be ignored by Git: `git check-ignore <path>` prints it. When `.gitignore` must not change, use `.git/info/exclude`.
- The command leaves out `.env` files, Claude settings and Claude worktrees, so secrets and permissions from another machine do not arrive. Say which ones exist on the other side; the user copies them.
- Never use `-prefer`. In `-batch` mode a conflict is skipped: report it, resolve by hand.
- Never list a path if `git ls-files <path>` prints anything. A tracked path belongs to Git: `git rm --cached` first, then `.gitignore`.
- Never use `<hub>` or a deploy clone as the Unison replica. The replica is `~/projects/<name>/sync`.
- Deletions propagate. Keep `confirmbigdel` on.
- Unison state is tied to the local path: moving the folder triggers a full rescan on the next sync. Expect it.
- On Windows, a folder cannot be moved while any process (shell, orphaned server) has its cwd inside it.

### First contact with a hub that already has data

Bring the manifest alone, then the data. Add to the command below, where `<root>` is the `ssh://` root exactly as written there, so nothing on the hub changes:
`-nocreation <root> -noupdate <root> -nodeletion <root>`. For the manifest, keep only `-path .unison-paths`. Exit code 1 can mean that files only on this PC were skipped: read the log.

### Verify

Files the command ignores appear on one side only; that is not a failure. The exit code is not proof: two names that differ only in case leave one out and still report 0 failed. Compare the path and size of every file of each entry:

```sh
ssh <host> 'cd ~/projects/<name>/sync && find <entry> -type f -printf "%p %s\n" | LC_ALL=C sort'
find <entry> -type f -printf "%p %s\n" | LC_ALL=C sort
```

{{os}}
