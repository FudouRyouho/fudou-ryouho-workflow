# Migration: from `repo.git` to `<name>.git`

## Why

When every bare repository is called `repo.git`, tools that derive the project name from the `origin` basename (Engram does) resolve every project as `repo`, and their memories mix. See [naming.md](naming.md).

## Steps

1. **Hub**: rename the bare repository to `<name>.git` inside `~/projects/<name>/`. The `github` remote inside it and the `sync/` replica are not affected.
2. **PC**: repoint `origin` to the new path and fetch.
3. **Engram**: when `.engram/config.json` is absent, write `{"project_name": "<name>"}` in it and add `/.engram/config.json` to `.git/info/exclude`.
4. **Verify** with `mem_current_project` that the project resolves to `<name>`.

## Notes

- A project whose `.engram/config.json` already has the right name skips step 3. See [edge-cases.md](edge-cases.md).
- Memories saved under the wrong name (`repo`) are not renamed automatically. Re-save them under the right project, then remove the stray project with Engram's hard delete.
- Moving the project folder at the same time adds a Unison rescan and, on Windows, may be blocked by processes holding the cwd. See [edge-cases.md](edge-cases.md).
