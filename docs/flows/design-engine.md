# Flow: design engine

Command: `design`. Modules: `design/command.js`, `design/upstream.js`,
`design/build.js`, `design/smoke.js`. Back to the
[architecture map](../architecture.md).

The responsibility: turn a pinned release of
[gentle-shell](https://github.com/Gentleman-Programming/gentle-shell) into a
design engine that runs without Pi. Only the build exists today; no agent uses
it yet.

## Build

```mermaid
flowchart TD
  cmd(["design build"]) --> node{"Can Node strip types?<br/>22.13 or later"}
  node -- no --> stop["Error, nothing written"]
  node -- yes --> have{"Pinned commit already<br/>in design/source.git?"}
  have -- no --> clone["Clone the tag"]
  clone --> same{"Does the tag point to<br/>the pinned commit?"}
  same -- no --> refuse["Refuse"]
  same -- yes --> stage
  have -- yes --> stage["Stage a new build:<br/>follow imports, strip types,<br/>apply patches, copy the canvas"]
  stage --> smoke{"Smoke test"}
  smoke -- fails --> keep["Drop the stage<br/>the previous build stays"]
  smoke -- passes --> swap["Replace design/current"]
```

Notes:

- The pin (`PIN` in `design/upstream.js`) is a tag and a commit. The commit is
  what counts. Files are read from that commit, not from a working copy.
- The build starts at `lib/gentle-design.ts` and follows its imports. An import
  that is neither a `node:` module nor a TypeScript file of the release fails
  the build.
- A patch (`PATCHES`) is an exact text replacement in the build output. It must
  match once, or the build fails and names it. There are none yet.
- The smoke test runs both tools, loads the canvas page and its assets, and
  checks that every action meant for the agent delivers one message. It does
  not open a browser.
- Only the first build of a pin needs the network. `uninstall --purge` deletes
  the clone and the build.

## Moving the pin

Change the tag and the commit it points to (`git rev-parse <tag>^{commit}`),
then run the suite with the real release:

```sh
FRW_DESIGN_UPSTREAM=1 node --test test/design-build.test.js
```
