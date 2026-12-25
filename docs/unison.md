# Unison

## The manifest

`.unison-paths` is a manifest, not a native Unison profile. It lists the allowed paths, one literal path per line, and the sync command turns each line into a `-path`.

## Behavior and why the rules exist

- **Literal paths only.** A glob such as `design/*` matches nothing and fails silently. List `design`.
- **The manifest travels too** (`-path .unison-paths`), so every machine sees the same list.
- **Binaries and generated content are ignored** (`*.exe`, `node_modules`, `*.sqlite*`), plus project-specific patterns. They are large, machine-specific or rebuildable.
- **No `-prefer`.** In `-batch` mode a conflict (both sides changed) is skipped and nothing is overwritten. The agent reports it and the owner resolves it by hand. Auto-picking a winner would destroy work silently.
- **Deletions propagate.** Unison aborts when a sync would empty a whole listed directory (`confirmbigdel`). That check stays on.
- **Same Unison version everywhere** (2.54.0 here); mixed versions are incompatible.
- **Dedicated replica** (`~/projects/<name>/sync`), never the bare repository or a deploy clone. A bare repository holds objects, not files.
- **Tracked and listed is a conflict of authority.** A file that Git tracks and the manifest lists has two sources of truth. Untrack it (`git rm --cached`), add it to `.gitignore`; history keeps it.
- **Item-by-item review** is possible by running without `-batch`. This interactive mode has not been exercised.

## State is tied to the local path

Unison associates its archive with the local root path. Moving the project folder makes the next sync rescan everything. It is slow but correct; it is not data loss.

## Platforms

- **Windows**: Git Bash rewrites the remote binary path unless `MSYS_NO_PATHCONV=1` is set, and the connection fails. The variable is set only on the Unison command because it breaks `git clone` into local paths. The local root must be a Windows path (`cygpath -m`). With `core.autocrlf=false`, files travel byte for byte.
- **Linux** (CachyOS, verified): the Unison version must match the hub's. The remote path is absolute, so the URL has a double slash (`ssh://<host>//<absolute-hub-home>/...`); it works, leave it. `-servercmd` points to the hub's binary. No problems with permissions, case-sensitive names, line endings or symlinks. Moving a project between NTFS and ext4 was not tested.

## Read-only status

`status unison` compares the manifest bytes over SSH before checking selected
paths. Blank lines and lines beginning with `#` are not paths. Use ignored,
untracked relative paths with forward slashes, not patterns or parent traversal.
`status unison` names a path only when it is tracked or not ignored by Git, so
it can be fixed; synchronization results never list files.
The manifest itself must also be ignored. The preview applies the workflow's
standard executable, SQLite, node_modules, `.env`, Claude settings and Claude
worktree exclusions.

The CLI uses noninteractive SSH with the same host verification as `status git`.
The hub needs a POSIX login shell, base64, mktemp and the configured Unison binary.
Use simple absolute or home-relative hub paths (letters, digits, dots, underscores,
hyphens and slashes). No changes to SSH configuration are made.

The client copies archives from `UNISON` (default: `~/.unison`). The server uses
`<hubHome>/.unison` for an explicit directory, or its own `UNISON` (default:
`~/.unison`) for `hubHome=~`. Both copies are temporary. No user profiles, preferences or locks are copied. The client uses
a private directory under the user home and the server uses a private directory
under /tmp. The diagnostic lists proposals and quits using the Unison 2.54.0
text interface. A missing baseline, unexpected prompt or unrecognized result
is not evidence of synchronization. Do not run alongside a real sync: the two
archive copies are not an atomic snapshot.
