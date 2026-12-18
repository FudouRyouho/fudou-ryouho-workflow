### Linux

- Not verified on a real machine. Say so when using it.
- Command:

```sh
unison "$PWD" \
  ssh://<host>/<hub-home>/projects/<name>/sync \
  -path .unison-paths -path <entry> \
  -ui text -batch \
  -servercmd <unison-remote> \
  -sshargs "-o BatchMode=yes" \
  -ignore 'Name *.exe' -ignore 'Name node_modules' -ignore 'Name *.sqlite*'
```
