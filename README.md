# BorgDock

[Website](https://borgdock.dev/) · [Download](https://borgdock.dev/download/) · [Features](https://borgdock.dev/features/) · [Changelog](CHANGELOG.md)

BorgDock is a free desktop app for developers who live in pull requests. It shows which pull requests need you and why, lets you review and merge them without opening a browser, and hands a failing build to Claude Code or Codex with one click. If your team plans its work in Azure DevOps, BorgDock puts those work items next to the pull requests and agent threads that belong to them.

![The main window: the rail on the left, the pull request list on the right](site/public/screens/workbench-list-dark@2x.png)

## What it does

**Focus.** One ranked list of what needs you right now, each with the reason ("asked for your review 2 d ago") and the one action it needs: Review, Fix, Rerun or Merge. Above it, your work items' states as tiles, and one pill each for a full disk, a shared CI failure on your pull requests or today's tasks.

![Focus: the pills, the Dispatch tiles and the ranked list](site/public/screens/focus-agents-dark@2x.png)

**Pull requests.** Every open pull request across your repositories, with checks, reviews and merge state. Tabs for Your turn, Mine, Failing, Ready to merge and Stale; filter by typing (`author:`, `repo:`, `label:`), or, when nothing matches, search the repositories you track on GitHub or open a pull request from another repository by its link; group, sort and save views; show them as a table, list or board. Line up the ones you want to review in a queue and review them in your order.

**Quick Review.** Walk a pull request file by file. Generated files, whitespace-only and moved code fold away. An agent can write a reading guide, with what the change could break, before you start, and the card lists what to look at before you approve. Reviewers' comments show under the lines they are about. Markdown, HTML and SVG files show rendered. Draft comments inline and send one GitHub review; Approve waits a few seconds so you can undo it.

![Quick Review](site/public/screens/quick-review-walk-dark@2x.png)

**CI that explains itself.** When a check fails, BorgDock reads the end of the log, says why, and groups the same failure across pull requests and the default branch so you investigate it once. Rerun failed jobs from the row.

**Coding agents.** Fix a failing build, resolve a merge conflict or watch a pull request with Claude Code or Codex in a worktree of its branch, or start a thread in [T3 Code](https://github.com/pingdotgg/t3code). The rail shows how much is left of each Claude and Codex account on the machine.

**Azure DevOps (optional).** Work items and queries, an editable work item view laid out like ADO's own form, `AB#123` hover cards, and Dispatch: your items joined with the agent threads and pull requests working on them.

**Notes.** A Markdown vault (Obsidian-style links, backlinks, tasks, canvas) that links to pull requests, work items and agent threads, with a quick-note window on `Ctrl+F8`.

**Tool windows.** Worktrees of every repository by machine (`Ctrl+F7`), a work item palette (`Ctrl+F9`), a SQL Server query window (`Ctrl+F10`) and a tray flyout (`Ctrl+Win+Shift+F`).

The full catalog is in [FEATURES.md](FEATURES.md).

## Install

Download the Windows installer from [borgdock.dev/download](https://borgdock.dev/download/) or the [latest release](https://github.com/borght-dev/BorgDock/releases/latest). BorgDock updates itself after that.

The installer is not code-signed yet, so Windows SmartScreen shows "Windows protected your PC" the first time. Choose **More info → Run anyway**. Updates are signed and verified by the app.

macOS and Linux have no packaged build yet; they run from source (see below).

On Windows, BorgDock defers background PR downloads on metered networks. If Windows treats your phone hotspot as ordinary Wi-Fi, turn on **Metered connection** in that network's settings.

### What you need

- A GitHub account. BorgDock uses the [GitHub CLI](https://cli.github.com/) (`gh auth login`) when it's installed, or a personal access token. Several accounts work: pick one per repository.
- Optional: Azure DevOps (through the `az` CLI or a personal access token), [Claude Code](https://claude.com/claude-code) or [Codex](https://github.com/openai/codex) for agents, T3 Code for agent threads, SQL Server for the SQL window.

The setup wizard finds your `gh` login and the GitHub repositories on disk on first launch.

### Privacy

BorgDock talks to GitHub, Azure DevOps and the services you configure, directly from your machine. It has no telemetry and no BorgDock server. Tokens stay in the operating system's credential store. The [privacy policy](https://borgdock.dev/privacy/) lists every connection.

### Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org) (applied for; until it is in place the installer is unsigned). Releases are built by GitHub Actions from this repository. Committers, reviewers and approvers: [Koen van der Borght](https://github.com/borght-dev). The full policy is at [borgdock.dev/code-signing](https://borgdock.dev/code-signing/).

## BorgDock for iPhone

Two iPhone apps live in this repository: **BorgDock Review**, which reviews pull requests straight from GitHub, and a companion app for agents that talks to your own BorgDock server (`src/BorgDock.Server`). Neither is in the App Store yet; [src/BorgDock.iOS/README.md](src/BorgDock.iOS/README.md) explains how to build them.

## Build from source

You need [Bun](https://bun.sh/) 1.3+, [Rust](https://www.rust-lang.org/tools/install) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform.

```bash
git clone https://github.com/borght-dev/BorgDock.git
cd BorgDock
bun install          # one install for the whole workspace
bun run tauri dev    # the desktop app with hot reload
bun run test         # vitest
bun run lint         # biome
```

### GNOME Wayland desktop integration

On GNOME Shell 46 or 50, install the launcher, dock icon and GNOME extension from a source build:

```bash
cd src/BorgDock.Tauri
bun run build
cargo build --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol
sh linux/install-gnome-integration.sh src-tauri/target/release/borgdock
gnome-extensions enable borgdock-placement@borgdock.dev
```

The extension positions the tray flyout, keeps notifications from taking keyboard focus and registers BorgDock's global shortcuts. When upgrading, run the installer again and sign out and back in so GNOME loads the updated extension. If GNOME cannot find a newly installed extension, sign out and back in, then enable it.

On systems where WebKitGTK crashes in the graphics driver, re-run the installer with `--software-compositing` before the executable path to use software compositing for BorgDock under Wayland.

## Repository layout

```
src/BorgDock.Tauri/   Desktop app: Tauri 2, React 19, TypeScript, Rust
src/BorgDock.iOS/     iPhone apps (SwiftUI, XcodeGen)
src/BorgDock.Server/  Server for the iPhone companion app (Node 24, its own npm workspace)
site/                 borgdock.dev (Astro) and the launch video (Remotion)
design/               Mockups that screens are built from
docs/                 Specs, plans, release screenshots and design system
```

## Contributing and security

Issues and pull requests are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md) first. Report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
