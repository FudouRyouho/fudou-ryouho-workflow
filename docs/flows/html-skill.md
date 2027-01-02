# Flow: html-skill

Command: `html`. Modules: `html/command.js`, `html/build.js`, `html/patches.js`,
`html/install.js`, `html/folders.js`, and the shared `pinned/` modules. Back to the
[architecture map](../architecture.md).

The responsibility: keep one copy of a pinned release of
[html-skill](https://github.com/FudouRyouho/html-skill), the generator of offline
HTML pages, and install the skill that tells an agent how to use it.

## Build

```mermaid
flowchart TD
  cmd(["html build"]) --> have{"Pinned commit already<br/>in html-skill/source.git?"}
  have -- no --> clone["Clone the tag"]
  clone --> same{"Does the tag point to<br/>the pinned commit?"}
  same -- no --> refuse["Refuse"]
  same -- yes --> right
  have -- yes --> right{"Is html-skill/current<br/>already that copy?"}
  right -- yes --> alone["Leave it alone"]
  right -- no --> stage["Stage a new copy:<br/>packages, skill, example,<br/>theme sheet, apply patches"]
  stage --> smoke{"Does it generate<br/>a page?"}
  smoke -- no --> keep["Drop the stage<br/>the previous copy stays"]
  smoke -- yes --> swap["Replace html-skill/current"]
```

Notes:

- The pin (`PIN` in `html/build.js`) is a tag and a commit. The commit is what
  counts. A new release is used only when the pin moves.
- The patches (`html/patches.js`) make the skill name the copy by its full path,
  so it works from any folder. Each must match once, or the build fails.
- Only the first build of a pin needs the network.
- `uninstall --purge` deletes the copy.

## Dependencies

There is nothing to install. The engines for highlighted code and diagrams are
part of the release, in `packages/generator/vendor/`, and the copy takes about
11 MB. Diagrams also need an installed Chrome, Edge or Chromium.

html-skill asks for Node 24 or later, while this CLI runs on Node 22.

The page that checks a new copy has highlighted code but no diagram, so the
build needs no browser and does not check the diagram engine.

Moving the pin, or repairing a changed copy, replaces the folder. A
`node_modules` left from html-skill v0.1.1 goes with it and is not needed.

## Install

`html install` writes the skill `html-skill` to Claude Code, in the home folder
or in `CLAUDE_CONFIG_DIR`. Only its Markdown is installed, because every
installed file carries a mark and neither JSON nor an image can hold one. The
example page and the theme sheet stay in the copy, and the skill points there.

A skill of the same name without the mark is reported as `skipped` and left
alone. Files that change are saved first, so `restore --latest` undoes the run.
`html uninstall` removes the marked files and leaves the copy.

The menu runs the same commands under **HTML pages**, and asks before each one
that writes.

Claude Code is the only agent supported. The copy does not depend on it.
