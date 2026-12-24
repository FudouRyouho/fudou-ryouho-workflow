### Windows

- Run Unison from Git Bash.
- Set `MSYS_NO_PATHCONV=1` only on the Unison command. It breaks `git clone` into local paths.
- Pass the local root as `$(cygpath -m "$PWD")`.
- Keep `core.autocrlf=false`.
- Command:

```sh
MSYS_NO_PATHCONV=1 unison "$(cygpath -m "$PWD")" \
  ssh://<host>/<hub-home>/projects/<name>/sync \
  -path .unison-paths -path <entry> \
  -ui text -batch \
  -servercmd <unison-remote> \
  -sshargs "-o BatchMode=yes" \
  -ignore 'Name *.exe' -ignore 'Name node_modules' -ignore 'Name *.sqlite*' \
  -ignore 'Name .env' -ignore 'Name .env.*' \
  -ignore 'Regex (.*/)?\.claude/settings[^/]*\.json' -ignore 'Regex (.*/)?\.claude/worktrees'
```
