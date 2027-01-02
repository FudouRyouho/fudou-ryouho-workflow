# Flow: design engine

Command: `design`. Modules: `design/command.js`, `design/upstream.js`,
`design/patches.js`, `design/build.js`, `design/smoke.js`, `design/folders.js`,
`design/check.js`, `design/install.js`, `design/mcp.js`, `design/inbox.js`, and the shared `pinned/` modules. Back to the
[architecture map](../architecture.md).

The responsibility: turn a pinned release of
[gentle-shell](https://github.com/Gentleman-Programming/gentle-shell) into a
design engine that runs without Pi, serve it to an agent over MCP, and install
the skills that tell the agent how to use it.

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
  have -- yes --> stage["Stage a new build:<br/>follow imports, strip types,<br/>apply patches, copy the canvas<br/>and the skills"]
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
- A patch (`design/patches.js`) is an exact text replacement in the build
  output. It must match once, or the build fails and names it. Today they only
  change texts: Pi commands, and promises of immediate work.
- The smoke test runs both tools, loads the canvas page and its assets, and
  checks that every action meant for the agent delivers one message. It does
  not open a browser.
- Only the first build of a pin needs the network. Unfinished work stays
  inside `design/work/`, so everything in that folder belongs to this CLI.
- `uninstall --purge` deletes `source.git`, `current`, `current.previous` and
  `work` from the `design` folder, by name. Anything else there stays.

## Install

`design install` writes to Claude Code, in the home folder or in
`CLAUDE_CONFIG_DIR`:

- The skills `gentle-design` and `gentle-ui-design`, from the current build. The
  first one makes the agent use the canvas when a design is asked for in plain
  words, and also works as `/gentle-design`.
- The `design` server in `.claude.json`, for every project. One registered by
  hand for this CLI is taken over and keeps its variables.

Every installed file carries a mark. A skill without it, or a `design` server of
something else, is reported as `skipped` and left alone. Files that change are
backed up first, and if one changed after it was read nothing is written. To undo, prefer `design uninstall` over `restore`: Claude Code
keeps other data in `.claude.json`, and a backup would bring back the old one.

After a new `design build`, run `design install` again to update the skills.

The menu runs the same commands under **Design**, and asks before each one that writes.

## Serve

```mermaid
sequenceDiagram
  participant U as User
  participant B as Canvas (browser)
  participant S as design mcp
  participant A as Agent
  A->>S: gentle_design open
  S->>B: opens the canvas
  U->>B: comments, Implement this
  B->>S: message
  S-->>B: queued
  Note over S: waits in the inbox
  U->>A: "apply what I sent"
  A->>S: gentle_design_inbox
  S-->>A: oldest message and its id
  A->>S: gentle_design_inbox, confirm id
  S-->>A: next message, or empty
```

- The agent starts `design mcp` in its working directory, and that directory's
  `design/` is the one served. Claude Code uses the directory it was opened in.
- `gentle_design` and `gentle_design_comments` keep the names and parameters of
  gentle-shell. `gentle_design_inbox` is ours: Claude Code cannot be woken by a
  message, so it reads the inbox when the user asks.
- A message stays until its id is confirmed; read again, it says it was already
  given. The inbox lives in memory: when the server ends, unread messages are
  lost, while comments, handoffs and parts stay in their files under `design/<slug>/`.
- The server starts without a build and says how to make one. The canvas closes
  with the server. `GENTLE_DESIGN_OPEN_BROWSER=0` keeps the browser closed.

## Moving the pin

`design check` asks GitHub for the latest release (`--json` gives the same facts, see [JSON output](../json.md)). When there is a newer one, it
reads it from a temporary clone and lists the design files that changed (engine,
canvas, the two skills and the Pi adapter whose parameters the MCP tools
restate), whether it would still build, and the patches that no longer match.
Changes anywhere else in gentle-shell are not reported. It never moves the
pin or changes what is installed, but it downloads the pinned release when
`design/source.git` does not have it.

To move it, change the tag and the commit it points to (`git rev-parse <tag>^{commit}`),
then run the suite with the real release, as CI does on Ubuntu with Node 24. It also checks that the tool
parameters still match and that no text for Pi is left:

```sh
FRW_DESIGN_UPSTREAM=1 node --test test/design-build.test.js
```
