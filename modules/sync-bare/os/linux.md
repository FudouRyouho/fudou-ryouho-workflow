### Linux

- The remote path is absolute, so the URL has a double slash (`ssh://<host>//home/...`): that is correct, do not "fix" it.
- Command:

```sh
unison "$PWD" \
  ssh://<host>/<hub-home>/projects/<name>/sync \
  -path .unison-paths -path <entry> \
  -ui text -batch \
  -servercmd <unison-remote> \
  -sshargs "-o BatchMode=yes" \
  -ignore 'Name *.exe' -ignore 'Name node_modules' -ignore 'Name *.sqlite*' \
  -ignore 'Name .env' -ignore 'Name .env.*' \
  -ignore 'Regex (.*/)?\.claude/settings[^/]*\.json' -ignore 'Regex (.*/)?\.claude/worktrees'
```
