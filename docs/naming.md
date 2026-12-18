# Naming

## Variables

Fixed per owner (written once in the global rules):

| Placeholder | Meaning |
|---|---|
| `<host>` | SSH target of the hub |
| `<gh-user>` | GitHub account |
| `<unison-remote>` | Unison binary on the hub |

Derived per project:

| Placeholder | How it is derived |
|---|---|
| `<name>` | Compound rule (see `modules/sync-bare/rules.md`, Name resolution) |
| `<branch>` | The current branch |
| `<default>` | Read from git (default branch of the bare repository or of `origin`) |

## The folder name is not the project name

The local folder is chosen for the machine's convenience. Example: the project `study` lives in `F:\projects\study`; before a migration it lived in a folder with an unrelated name. The hub directory and the GitHub repository carry the project name, so the name must come from `origin`, not from the path.

The resolution order exists because each source is more authoritative than the next: a hub-style `origin` already encodes the name, a GitHub `origin` encodes it in the repository name, and only with no remote is the folder slug a (confirmed) guess.

## The bare repository is `<name>.git`, never `repo.git`

Tools that derive the project name from the basename of `origin` (Engram does) resolved every project as `repo` when every bare repository had that name, and their memories collided. Naming the bare `<name>.git` makes the basename unique per project.

Related pitfalls: [edge-cases.md](edge-cases.md) (Engram identity file) and [migration.md](migration.md).

## Before the first `origin`

Until a repository has an `origin`, tools detect the project by folder name. If the folder name equals the future `<name>`, nothing changes after setup. If it differs, treat it as a rename and read [edge-cases.md](edge-cases.md).
