# BorgDock — Developer Guide for Claude

## What is this?

A desktop app that monitors GitHub PRs as a docked sidebar. Built with Tauri + React + TypeScript in `src/BorgDock.Tauri/`.

## Quick Commands

```bash
# From the repo root — single bun workspace install for both
# src/BorgDock.Tauri (the desktop app) and site/ (the marketing site)
bun install

# From the repo root: root scripts cd into the workspace member.
# Or run from src/BorgDock.Tauri directly — same result.
bun run dev                     # Dev mode with hot reload
bun run build                   # Production build (tsc -b && vite build)
bun run tauri dev               # Launch Tauri dev window
bun run lint                    # biome lint
bun run test                    # vitest
bun run site:build              # Astro marketing site build
```

**Package manager:** Bun 1.3+. The repo is a bun workspace (`/package.json` + `/bun.lock` + `/bunfig.toml` pinning the hoisted linker). The Tauri app workspace member is named `borgdock-app`; the marketing site is `borgdock-site`. `bun --filter` has been observed to misbehave in 1.3.10 with these names — root scripts use `cd <member> && bun run <script>` instead, which works through bun's bundled cross-platform shell on macOS, Linux, and Windows.

**npm CLI is also required** (alongside bun) for one specific case: `scripts/build-grammars.sh` and `scripts/build-sql-grammar.sh` use `npm pack` to fetch grammar tarballs from the npm registry. Bun has no equivalent registry-fetch command yet (`bun pm pack` only packs the local package).

## Fresh worktrees: CRLF checkout vs biome's LF requirement

The repo has `core.autocrlf=true` set locally, so a **fresh `git worktree add` checks every file out with CRLF line endings** — while biome (which the lefthook pre-commit runs on staged files) requires LF. The main checkout's files are LF on disk only because they predate the autocrlf setting; a new worktree is CRLF everywhere, so the very first commit touching any file fails the format check with whole-file `␍`-removal diffs. Fix: after editing in a fresh worktree, run `bunx biome check --write <files you touched>` before committing (committed blobs are LF either way — only the working-tree bytes are wrong). Don't mass-format untouched files: that surfaces unrelated pre-existing lint fixes as spurious diffs, and some files on main are not biome-clean, so restoring them afterwards fails the hook. Pass `biome check --write` the files you changed, never a directory. Scripted edits hit the same wall: Python's text mode on Windows writes CRLF, so open files with `newline=''` (biome won't fix CSS, and a CRLF CSS file diffs as a whole-file rewrite). Pass `encoding='utf-8'` too: the default there is cp1252, which reads every em dash and arrow in a comment as mojibake, so a replacement that quotes one never matches.

**Duplicate React:** if a root-hoisted dep (e.g. `lucide-react`) crashes with `Cannot read properties of null (reading 'useContext')`, check `src/BorgDock.Tauri/node_modules/react` — stale pre-workspace copies there make the app and the dep load two Reacts. `bun.lock` has only the root copy; delete the member's `react`, `react-dom`, `scheduler`. Don't paper over it with Vite `dedupe` (vitest externalizes deps, so it doesn't help).

**Two copies in `bun.lock` break CodeMirror silently.** Adding `@codemirror/language ^6.13.1` for Notes left `lang-sql`, `autocomplete`, `commands` and `codemirror` on a nested 6.12.3. The SQL editor's highlighter then never saw lang-sql's syntax tree, and the SQL window lost all colouring with no error (4.9.x). Bun doesn't re-resolve existing entries when a direct dependency raises the floor. `build-integrity.test.ts` fails on a nested `@codemirror/*`, `@lezer/*` or React entry; fix it by deleting the nested `"<parent>/<pkg>"` lines from `bun.lock` and running `bun install`. The installed tree keeps the stale nested folder until you delete it under `node_modules/<parent>/node_modules/`.

Two other fresh-worktree facts: run `bun install` at the worktree root before anything else (node_modules is per-worktree), and Playwright e2e (`bun run test:e2e`) reuses any server already listening on :1420 (`reuseExistingServer`) — if the main checkout's dev server is running, e2e silently tests the *main checkout's* code, not the worktree's. Stop it first or the results are meaningless. A new Tauri command needs a default in `tests/e2e/helpers/mock-tauri.ts` when anything calls it at boot: an unhandled command logs an error and the boot smoke check fails every e2e test.

Cargo in a fresh worktree builds every C dependency (`ring`, `libsqlite3-sys`) again, and outside a VS developer prompt `cl.exe` fails them with exit code 2. Point `CARGO_TARGET_DIR` at the main checkout's `src/BorgDock.Tauri/src-tauri/target` (Windows path, from PowerShell) to reuse what is built there; `bun run bindings` then works too. `Blocking waiting for file lock on artifact directory` is another session's cargo on the same target; it ends when theirs does.

When several sessions build at once, that exit code 2 is `fatal error C1056: cannot update the time date stamp field`, inside a VS prompt too: cc-rs always passes `-Brepro`, `cl.exe` reopens each object to patch its timestamp, and on a loaded machine one file of a large C crate loses that race (`libgit2-sys` with its ~400 files, a dependency until 4.17.0). A failed run leaves the shared target's copy stale, so every session recompiles it and fails again (2026-11-24, four agents). `/Brepro-` is not an option `cl.exe` knows. What works: a private target dir (no `CARGO_TARGET_DIR`), and `CC` set to a wrapper named `cl.exe` (the name makes cc-rs treat it as MSVC) in a path without spaces, built with `rustc -O` from `fn main(){ let real=std::env::var_os("BD_REAL_CL").unwrap(); let args:Vec<_>=std::env::args_os().skip(1).filter(|a| a!="-Brepro" && a!="/Brepro").collect(); std::process::exit(std::process::Command::new(real).args(args).status().unwrap().code().unwrap_or(1)); }`, with `BD_REAL_CL` set to the real `cl.exe` and cargo run through `vcvars64.bat`. The first build takes about 25 minutes. On the same loaded machine vitest's fork workers time out starting ("Timeout waiting for worker to respond"); `vitest run --pool=threads --maxWorkers=4` starts; run the files that still time out again with `--maxWorkers=2`.

If every e2e test hangs on the splash screen (`waitForSelector('[data-app-ready="true"]')` timeout) and the WebServer log shows `ENOENT ... src/BorgDock.Tauri/node_modules/react-dom/index.js`, Vite's pre-bundle cache is stale: `rm -rf src/BorgDock.Tauri/node_modules/.vite/deps`.

## React Compiler escape hatch

The React Compiler runs on application components and hooks through `reactCompilerPreset` and `@rolldown/plugin-babel` in `vite.config.ts`. Tests and stories are excluded. Select derived Zustand values inside the selector, such as `usePrStore(s => s.filteredPrs())`; selecting a stable getter and calling it afterward can leave compiler-memoized results stale. If a specific component breaks under compilation — usually because it relied on referential identity for a side effect — opt it out file-locally with the `"use no memo"` directive at the very top of the file:

```ts
"use no memo";

import { useState } from 'react';

export function MyComponent() { /* ... */ }
```

This is a per-file escape hatch. The compiler skips that file; everything else still gets memoized. If you have to use this directive, leave a one-line comment explaining why.

## Runtime, bindings and performance

GitHub, ADO and T3 synchronization starts from `src/runtime/application-runtime.ts` in `main.tsx`, independently of React mounts. Reuse that ownership when adding a refresh path. PR detail windows subscribe to the native T3 session cache.

After changing Rust command arguments, results or events, run `bun run bindings`. `cargo test --lib` checks that `src/generated/commands.ts` matches the shared command registry. Type reflection is test-only. Keep the existing numeric wire representation unless every caller migrates with it.

When changing polling, syntax workers, SQL limits, virtualization or native profiling, read `docs/performance/runtime.md` at the repository root for the invariants and proof commands.

## Project Layout

```
src/BorgDock.Tauri/         # Tauri + React application
src/BorgDock.iOS/           # BorgDock for iPhone (SwiftUI, XcodeGen)
src/BorgDock.Server/        # Its server and Dispatch's web app (Node 24, own npm workspace)
```

## iPhone app and server

`src/BorgDock.Server` and `src/BorgDock.iOS` came from the private `borght-dev/dispatch` repo (archived; its history stays there). Each folder's README has the commands. The server is an npm workspace on Node 24: run `npm ci`, `npm test` and `npm run typecheck` inside it, never `bun` at the root. The root's biome and lefthook cover only `src/BorgDock.Tauri`; CI's `server (node)` job covers the server. CI has no iOS job: run `xcodebuild … test` in `src/BorgDock.iOS` yourself.

- **This repository is public.** Fixtures, tests, screenshots and docs use made-up data (the `acme` shop, `example.com`, `your-mac.your-tailnet.ts.net`). Real work items, customer names, ADO organisations, host names and IP addresses stay in local config. The move into this repo needed a scrub because Dispatch's fixtures were captured from real work.
- **Production runs from `~/projects/borgdock-services`**, a detached worktree of `origin/main` (the default branch, renamed from `master`). Two launchd jobs run there: Dispatch (`dev.borght.dispatch`, `~/.dispatch`, :8795) and the BorgDock server (`dev.borght.borgdock-server`, `~/.borgdock-server`, :8797). To update: `git -C ~/projects/borgdock-services fetch && git -C ~/projects/borgdock-services checkout --detach origin/main`, then run `deploy/install.sh` and `deploy/borgdock-install.sh` from its `src/BorgDock.Server`. The install scripts render the plists from this machine (node path, checkout, tailnet host).
- **Machine-specific values live in the data folders' `config.json`**: `ado`, `publicOrigin`, `t3.webBase`, `t3Environments`, `owners`. The code's defaults are placeholders.
- **The iPhone app's server address is a build setting.** `testflight.sh` sets `BORGDOCK_SERVER_URL` from `~/.borgdock-server/config.json`. A build without it starts on `http://127.0.0.1:8797`.
- **The iPhone's screens follow `design/ios-flow/mockups.html`** (Focus, Pull requests, the PR page, Quick Review, Work, the work item); `docs/superpowers/specs/2026-11-12-ios-flow.md` has the contract. BorgDock has no thread screen: an agent row opens its PR, else its item, and its T3 pill opens T3 Code (`AppModel.openThread`, `T3Link`). Every markdown body (PR, comment, ADO rich text, which the server sends as markdown) goes through `GitHubMarkdown`.
- **Which files Quick Review reads one by one is the server's call**: `/files` sends `category` from `server/src/github/file-category.ts`. The desktop's `reviewFileCategory` / `isGeneratedPath` follow the same patterns; change both together.
- **BorgDock Review's screens follow `design/review-app/mockups.html`** (the Ledger overview, the pull request page, Quick Review, the work item as a sheet, the first run and Settings); its "Decided" and "Built" boxes say what was chosen and where the app differs. They are BorgDock's screens with `app.isReview` deciding what differs: a change behind that flag never changes BorgDock, and a change outside it changes both apps. The README's "BorgDock Review" section has the parts (`LinkNavigator`, `WorkItemSheet`, `ReviewSession.scope`, `GitHubTokenCheck`), the fixture's modes and its debug routes.
- **An accessibility identifier on a container replaces the identifiers inside it.** `.accessibilityIdentifier("welcome")` on a screen's root gave its Connect button the identifier `welcome`, and a row's identifier made two buttons match one query. Put the identifier on the element itself; a container that needs one gets `.accessibilityElement(children: .contain)` first. A scroll view's or list's content is not reached this way, which is why it only bites some screens.
- **Run the iPhone UI tests outside a command sandbox.** Inside one, `xcodebuild … test` starts the test runner suspended and never resumes it (the host's `dtarbiter` dies with `EXC_GUARD` each time): the run hangs without a word, on any simulator. Builds, `swift test` and `simctl` work inside it. A new simulator's first boot also loads the machine for minutes (load in the hundreds); let it settle before a run.
- **The iPhone's Pull requests list is the desktop's `services/pr-list/` in Swift** (`Features/PullRequests/PrFacts`, `PrQuery`, `PrDisplay`, `PrGroups`, `PrListModel`): same query strings, tabs, groupings and orders, with `PrQueryTests` reusing `query.test.ts`'s cases. Change a rule on both sides together. The server sends GitHub's facts (`requestedReviewerLogins`, `latestReviews`, `teams`), never the desktop's buckets. Saved views sync through `GET`/`PUT /api/pr-views` (compare and set; both clients run the same three-way merge, spec `docs/superpowers/specs/2026-11-22-ios-pr-list.md`). The list's state is in `UserDefaults` (`PrListStore.Keys`) and survives launches: UI tests pass `XCUIApplication.freshPullRequestList`.
- **Quick Review's author run, E2E reports and shared CI failures are the desktop's in Swift** (`Features/Review/AuthorRun`, `E2eReport`, `E2eReports`, `ReviewRun`; `Features/PullRequests/CiLens` feeds `PrFactsContext.ciOf`), with `AuthorRunTests`, `E2eReportTests` and `CiLensTests` reusing the desktop tests' cases. Change a rule on both sides together. The server only sends GitHub's facts: `PrSummary.failedChecks` and `CiFailureGroup.facts` (over every kept failure, not only the live `branches`); the report and changed files come from `/comments` and `/files`. Spec: `2026-11-22-ios-pr-list.md`, "Quick Review next". In the fixture only `ci-storefront-build` has `facts`; the other groups clear nothing, and a sample without `failedChecks` gets `failedChecksOf`'s names.
- **Swift 6 and `@MainActor` stores**: a pure helper on a `@MainActor` class (`E2eReports.lookup`) must be `nonisolated` or pure code can't call it, and task group children that share a mutable queue on the main actor fail with "pattern that the region-based isolation checker does not understand". Let the children read and return; the parent applies the results.
- **iOS UI tests run only under the `BorgDockVisual` scheme**, against the fixture server (`e2e/ui-fixture.mjs`). Fixture modules in `e2e/fixtures/` answer in file-name order, first match wins: `05-…` runs before `10-github.mjs`, and `20-platform.mjs` serves `/api/overview` (the overview in `ui-fixture.mjs` itself is never reached). Give each simulator run its own port; `pkill -f ui-fixture.mjs` stops other sessions' servers too.
- **Azure DevOps read straight from the phone is `src/BorgDock.iOS/Direct/Ado/`** (`AdoWorkItems` is the `WorkItemBackend`): the Swift port of the server's `ado/client.ts`, `markdown.ts`, `history.ts` and `borgdock/item-detail.ts`, `item-pull-requests.ts`. `DirectTests/Ado*Tests` reuse the cases of `ado-markdown.test.ts` and `item-detail.test.ts`; change a rule on both sides together. Verify with `swift test` in `src/BorgDock.iOS` (no simulator). The ports keep the server's regular expressions through `AdoPattern` (`NSRegularExpression`: `\z` where JavaScript's `$` means the very end, ASCII classes written out for its `\w` and `\d`) and cut strings by Unicode scalar (`AdoText`): Swift reads `\r\n` as one character, so a `Character` split on `\n` misses it. Nothing is signed without a server: an attachment keeps its ADO address and loads with the header from `AdoWorkItems.authorization(for:)`, which answers only for `<organization>[/<project>]/_apis/wit/attachments/<guid>`. The phone has no T3 threads and no list of my items, so a merged pull request shows only once its ADO repository id was learned from an open one (kept in `UserDefaults` as `ado.githubRepositories`), and none is marked shared.
- **Swift 6 in the core package**: `UserDefaults` is not `Sendable` (keep the suite name, not the instance). A `URLProtocol` stub must send the redirect response and finish after `wasRedirectedTo`, or a session that refuses redirects (`AdoClient` never follows one) waits for its timeout.

## BorgDock Review: the iPhone app without a server

A second iPhone app (target `BorgDockReview`) that reads GitHub and Azure DevOps straight from the phone. How it is built, its accounts and its debug launch arguments: `src/BorgDock.iOS/README.md`, "BorgDock Review".

- **`Direct/` ports the server.** `Direct/GitHub` follows `server/src/github/` (its `Ci/` the `ci/` folder: why a check is red, related CI failures), `Direct/Ado` follows `server/src/ado/` and `borgdock/item-detail.ts`, and `DirectTests/` reuses the server tests' cases. Change a rule on both sides together.
- **Verify `Direct/` with `swift test` in `src/BorgDock.iOS`**: seconds on the Mac, no simulator. The package compiles it because it is Foundation only; UIKit and SwiftUI belong in `BorgDock/DirectMode/`.
- **Both apps compile `BorgDock/` and `Direct/` as one module**, so a type name declared in both collides (`OverallStatus` sat in `PrFacts.swift` and `FocusRules.swift`). Keep the one definition in `Direct/`.
- **Shared screens ask `app.pullRequests` and `app.workItems`** for pull requests and work items (`app.api` is the server only), and show what needs T3 only when `app.canStartAgents`.
- **Images load through `LoadedImage` / `ImageLoader`.** `AsyncImage` sends no token and ignores `URLProtocol.registerClass`, so Azure DevOps attachments and uploads in private repositories stay grey with it.
- **A simulator run with real accounts needs a signed build.** With `CODE_SIGNING_ALLOWED=NO` the Keychain refuses the tokens and the app stays on its connect screen. `-BorgDockFixture` (made-up data) needs no Keychain.
- **A new Swift file needs `xcodegen generate`** before `xcodebuild` sees it ("cannot find … in scope"); `swift build` finds it by itself.
- **Ported regular expressions keep JavaScript's meaning on purpose.** With `.matchingSemantics(.unicodeScalar)` Swift 6.4's `\w` and `\b` stop counting digits, so `Direct/GitHub/Ci` spells ASCII classes out (`CiText.swift`), and `Direct/Ado` goes through `NSRegularExpression` (`AdoPattern`: `\z` where JavaScript's `$` means the very end).

## Implementation Status (Legacy WPF — completed before Tauri rewrite)

- **Phase 1 COMPLETE**: Core skeleton (sidebar, DI, settings, tray, hotkey, themes, work area)
- **Phase 2 COMPLETE**: GitHub integration (auth, HTTP client, PR fetching, check suites/runs, PR card UI, polling loop, grouping/sorting/filtering)
- **Phase 3 COMPLETE**: Failure details (log parsing, GitHub Actions extensions, check detail panel)
- **Phase 4 COMPLETE**: Claude Code integration (worktrees, launcher, process tracking, prompt generation)
- **Phase 5 COMPLETE**: Claude review panel (review comments, Markdown rendering, severity grouping)
- **Phase 6 COMPLETE**: Polish (notifications, floating badge, auto-hide, settings flyout, setup wizard, keyboard nav, worktree pruning, recently closed PRs, merge conflict indicators)
- **Phase 7 COMPLETE**: Hardening (retry handling, rate limit display, adaptive polling, graceful degradation)
- **Phase 8 COMPLETE**: Azure DevOps (work items, CRUD, query browser, filtering, attachments, section switcher)

Full spec: `docs/history/BorgDock-Implementation-Plan.md`

## Syntax highlighting (diff view)

Tree-sitter based. Two moving parts that must stay in sync:

1. **Runtime**: `web-tree-sitter` (dynamic import in `src/services/syntax-highlighter.ts`). Its wasm is served at `/web-tree-sitter.wasm` — do NOT change the `locateFile` callback without also updating `vite.config.ts`. The module exports `Parser` and `Language` as **separate named classes** (no default export, and `Language` is NOT a static member of `Parser` like it was in ≤0.20). `syntax-highlighter.ts` imports both via `const { Parser, Language } = mod`.
2. **Grammars built from source**: every grammar (tsx, ts, js, rust, c_sharp, css, html, json, yaml, toml, sql) is built from its npm source package with the bundled `tree-sitter-cli` and committed to `public/grammars/tree-sitter-<name>.wasm`. Vite serves `public/` at root automatically, so they end up at `/grammars/tree-sitter-<name>.wasm` with no copy plugin. Rebuild everything with `bash scripts/build-grammars.sh`, or a single grammar with `bash scripts/build-grammars.sh tsx`.

**Why build from source instead of the prebuilt `tree-sitter-wasms` package:** its latest release (0.1.13) ships wasms with the *old* `dylink` custom section. `web-tree-sitter` ≥0.24 requires the new `dylink.0` section — otherwise `Language.load()` rejects with `Error: need dylink section` and every language silently becomes plain text. The CLI at the same major version as `web-tree-sitter` emits the new format.

**On Windows**, the tree-sitter CLI downloads wasi-sdk into `%LOCALAPPDATA%/tree-sitter` on first build. The downloaded `.exe` binaries may be marked as "from the internet" — if you see `wasm-ld.exe: Access is denied`, run `Get-ChildItem $env:LOCALAPPDATA\tree-sitter\wasi-sdk\bin\*.exe | Unblock-File`.

The `EXT_TO_GRAMMAR` map in `syntax-highlighter.ts` must only reference grammars that actually exist in `public/grammars/`. Markdown is intentionally absent — the upstream grammar is messy to pin and comes and goes.

If diffs / files show up as plain text with no coloring, check the browser devtools console for `[syntax-highlighter]` warnings — they name the exact grammar and failure. A 404 on `/grammars/tree-sitter-*.wasm` in the network tab usually means someone added a new extension to `EXT_TO_GRAMMAR` without extending `scripts/build-grammars.sh`.

**CSP must include `'wasm-unsafe-eval'` in `script-src`.** The CSP in `src-tauri/tauri.conf.json` (`app.security.csp`) is enforced by WebView2 in packaged builds. `web-tree-sitter` ≥0.24 instantiates grammars via `WebAssembly.compile()` — without `'wasm-unsafe-eval'`, this throws and every `Language.load()` call rejects silently (the highlighter's try/catch swallows it and returns `null`, so the app looks fine but every file renders as plain text). Dev mode doesn't surface this because Vite's dev server doesn't inject the production CSP. If you ever strip the CSP down, keep `'wasm-unsafe-eval'` in `script-src`.

## Tauri sync commands and main-thread operations

Tauri 2 invokes synchronous `#[tauri::command]` functions inline on the **main GUI thread**. Async commands run as tasks. A sync command must never perform file, database, credential-manager, process, or network I/O. Make it `async` and move blocking work into `tokio::task::spawn_blocking`.

Operations that touch a `WebviewWindow`, especially `WebviewWindowBuilder::build()`, `show()`, `hide()`, and `set_position()`, still belong on the main thread. Dispatch them with `run_on_main_thread`, return through a oneshot, and always apply the shared timeout so a stalled GUI thread becomes an error instead of freezing IPC forever.

Symptoms of the deadlock: the command logs its entry but never returns, and subsequent IPC calls from the frontend hang (e.g. `loadSettings` gets stuck on one of its `invoke()` calls, the splash screen never progresses). You'll see a log like `set_badge_visible: show=true` followed by silence.

**Pattern used by every window-creating command** (`open_pr_detail_window`, `open_whats_new_window`, `set_badge_visible`, `resize_badge`, etc.):

```rust
#[tauri::command]
pub async fn my_window_command(app: tauri::AppHandle, /* args */) -> Result<T, String> {
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<T, String>>();
    let app_for_run = app.clone();
    app.run_on_main_thread(move || {
        let result = (|| -> Result<T, String> {
            // ...window ops happen here, on the main thread...
            Ok(value)
        })();
        let _ = tx.send(result);
    })
    .map_err(|e| e.to_string())?;
    crate::platform::window::main_thread_result(rx).await
}
```

The command has to be `async` so it can await the bounded oneshot.

**Global shortcut callbacks must queue window actions with `platform::queue_window_action`.** The shortcut plugin holds its map mutex across the callback, and `run_on_main_thread` executes inline when already on the GUI thread. Creating a WebView pumps Windows messages; another shortcut then reenters the same mutex and deadlocks. `DeferredActions` posts from a worker, waits for each GUI action to finish, and coalesces repeated pending actions by window label. The tray's flyout action shares that queue. Keep native window operations on the GUI thread.

## Kept windows: build once, hide on close

`WebviewWindowBuilder::build()` blocks the GUI thread until WebView2 has a renderer for the window: 0.4–3 s as a rule, 6–14 s measured while the disk was busy. On 2026-11-24 a click on Settings froze every window's IPC for 14.3 s, the invoke timed out after 8 s (`MAIN_THREAD_TIMEOUT`) and the click looked ignored. The log has each build's time (`palette[…]: build succeeded in`, `settings: window built in`); `worktree cache refreshed … in Ns` far above its usual ~2 s says the machine was loaded then.

- **Settings, the palettes, SQL and the main window are kept** (`platform::window::hides_when_closed`): closing hides them, the next open is `show()`. Settings is also built hidden 20 s after launch (`settings::window::prewarm`), so its first click is a `show()` too.
- **A window built ahead of its first use calls `keep_hidden_when_ready`**, or its own `window_ready` reveals it the moment its app has painted.
- **A kept window gets no unload and keeps its React state.** Settings saves pending edits on blur and when hidden (its save is debounced), and on `settings:shown` clears its search and mounts the section again so it reads credentials and cache sizes again. Give any window you move to this list the same two things.
- PR and work item detail windows are still built per click (their labels carry the item); they pay the build each time.

## Tauri capabilities are per-window — plugin permissions don't auto-propagate

Each pop-out window (`work-item-palette`, `workitem-detail`, `pr-detail`, `sql`, etc.) has its own JSON file in `src-tauri/capabilities/`, and Tauri only honors plugin invocations that the **specific window's** capabilities file allows. Registering a plugin globally in `lib.rs::run` and adding it to `Cargo.toml` is necessary but NOT sufficient — the per-window capabilities file must also list `<plugin>:default` (or a tighter allowlist) for that window to call it.

Symptom of the missing grant: `await import('@tauri-apps/plugin-<x>')` resolves fine, but the actual call (e.g. `open(...)`, `save(...)`) rejects with a permission error. If the call site has a `try/catch` that swallows errors with just a `console.error`, the user-facing failure is "button does nothing." Check the devtools console first — the error message names the window and the missing permission.

Existing precedent: when adding a feature that uses `@tauri-apps/plugin-dialog` (or any other plugin), search `src-tauri/capabilities/*.json` for which windows currently have `dialog:default`. If your target window isn't in that list, add it before testing — the dev server has to rebuild Rust after a capabilities edit, so a missed grant burns a full rebuild cycle.

## Spawning Windows CLI wrappers (`az.cmd`, etc.) from Rust

Rust's `std::process::Command::new("az")` on Windows uses `CreateProcessW`, which only auto-appends `.exe` — not `.cmd`, `.bat`, or the rest of `PATHEXT`. Azure CLI ships as `az.cmd` (a batch wrapper around the Python entry point), so bare `"az"` fails with `NotFound` even when `az` works in Windows Terminal, cmd.exe, or PowerShell (those honor `PATHEXT`).

**Rule:** when spawning a CLI tool from Rust on Windows via `hidden_command`/`Command::new`, check whether the tool ships as `.exe` (like `gh.exe`, `git.exe`, `bun.exe`) or as a batch wrapper (`az.cmd`, `npm.cmd`, `yarn.cmd`, most Python-wrapped CLIs). Batch wrappers need the extension spelled out, ideally behind a `cfg!(windows)` guard. See `src-tauri/src/auth/ado.rs::az_program()` for the canonical pattern.

(Bun itself ships as `bun.exe` on Windows, not as a batch wrapper, so spawning bun from Rust uses the bare name without this concern. The rule still applies to npm CLI invocations and any Python-wrapped CLI we spawn.)

## SQL query execution: tiberius panics on unsupported column types

Tiberius (`tiberius = "0.12"`) is not defensive about column types it doesn't know how to decode. When a result row contains a SQL Server **UDT** (`geography`, `geometry`, `hierarchyid`, a CLR type, sometimes `xml` / `sql_variant`), the decoder hits a `todo!()` / `unimplemented!()` inside `tds::codec::type_info` and **panics** rather than returning an error. A wide `SELECT *` against a certain view is the usual way to hit this.

Because this is a panic (not a `Result`), `try_get`-level handling in `row_to_strings` can never catch it — the panic originates deeper, inside stream decoding.

**Two pieces keep this from killing the app:**

1. **Release profile uses `panic = "unwind"`** (not `abort`) in `src-tauri/Cargo.toml`. With `abort`, neither `catch_unwind` nor `tokio::spawn` can intercept the panic — the process dies before any handler runs. Don't revert this without a replacement strategy.
2. **The query body in `sql::execute_sql_query` runs inside `tokio::spawn`**, and `JoinError::is_panic()` is checked on the handle. The panic payload is downcast to a string and returned as a friendly `Err(String)` suggesting the user avoid `SELECT *`.

If a user reports the SQL window still crashing, check `%APPDATA%\BorgDock\logs\borgdock-panic.log` — the panic hook in `lib.rs::install_panic_hook` does a synchronous, flushed write there (survives even `panic = "abort"`, for diagnosing future crashes that predate the catch).

## `cargo check` / `cargo build` hangs in Git Bash on Windows

Git Bash's MSYS path conversion mangles flags like `-Brepro` (MSVC's deterministic-build flag), parsing them as `-B` followed by a path argument. Symptom: `cc-rs` errors like `"C:/Program" "Files/Git/Brepro-"` during `libsqlite3-sys` build.

Workaround: prefix cargo commands with `MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'`:

```bash
cd src/BorgDock.Tauri/src-tauri && MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' cargo check
```

Or run cargo from cmd.exe / PowerShell where MSYS isn't involved.

Don't combine `MSYS_NO_PATHCONV=1` with a Git Bash path in `CARGO_TARGET_DIR` (`/e/BorgDock/...`): cargo gets it literally and builds into `E:\e\BorgDock\...`, and the build scripts record that path. Give a Windows path (`E:/BorgDock/...`) or run cargo from PowerShell.

When a C dependency (`libgit2-sys`, `ring`) has to rebuild, plain PowerShell fails too: `cl.exe` exits 2 without the VS environment. Load it in the same `cmd` call, with `vswhere` on PATH, or `vcvars64.bat` half-initializes: `cmd /c 'set "PATH=C:\Program Files (x86)\Microsoft Visual Studio\Installer;%PATH%" && call "C:\Program Files\Microsoft Visual Studio\2022\Professional\VC\Auxiliary\Build\vcvars64.bat" >nul && cargo check --lib'`. A `C1056 cannot update the time date stamp field` from `ring` is a passing file lock; run it again.

## T3 Code integration: orchestration protocol 2

Code lives in `src-tauri/src/t3/`: `hosts` (which server, which token), `client` (transport), `shell` (what a host reports, reduced to DTOs), `desktop` (the app on this machine), `commands` (the Tauri commands). The frontend never talks to T3 itself.

- **Reads are HTTP.** `GET {origin}/api/orchestration/shell` and `/api/orchestration/threads/:id/bounded`, with `Authorization: Bearer <token>` and the header `x-t3-orchestration-protocol: 2`. Without the header T3 answers an empty 400. The origin comes from `~/.t3/userdata/server-runtime.json`.
- **Commands are WebSocket only.** There is no HTTP command endpoint. Get a ticket from `POST /api/auth/websocket-ticket`, connect to `/ws?orchestrationProtocol=2&wsTicket=<ticket>`, and send one Effect RPC message per frame: `{"_tag":"Request","id":"1","tag":"orchestration.dispatchCommand","payload":{…},"headers":[]}`. The answer is `{"_tag":"Exit","requestId":"1","exit":{"_tag":"Success","value":…}}`. `headers` must be present (send `[]`) and every command needs a `commandId`. Tags in use: `orchestration.launchThread`, `orchestration.dispatchCommand`, `server.getConfig`.
- **Gone since protocol 1:** `POST /api/orchestration/dispatch`, the `projection_*` tables in `state.sqlite` (T3 writes `statev2.sqlite`), `thread.meta.update` (now `thread.metadata.update`), and `project.create` as a thread command (now `POST /api/projects/mutate`).
- **Status never comes from SQLite.** The shell carries it (`shell::status_of`). The one database read left is the first user message of a thread, from `orchestration_v2_projection_messages` in `statev2.sqlite`, which is indexed by thread.
- **Pairing.** The token sits in the keychain as `borgdock:t3` (remote hosts: `borgdock:t3:<id>`). It lasts 30 days and cannot be refreshed. `t3_pair_local` issues one through T3's own CLI: `ELECTRON_RUN_AS_NODE=1 "<T3 exe>" "<resources>/server.asar/apps/server/dist/bin.mjs" auth session issue --scope orchestration:read --scope orchestration:operate --ttl 30d --json`. The exe is a GUI binary, so read its output through pipes (`Command::output`); a console shows nothing.
- **The desktop app.** The install folder holds one build whose file name carries the channel ("T3 Code (Nightly).exe"); `desktop::executable` finds it. A second launch hands its arguments to the running app, so `"<exe>" t3code://threads/<environmentId>/<threadId>` opens that thread without the `t3code:` scheme being registered. The environment id comes from `GET /.well-known/t3/environment`.
- **Checking against the real T3.** `cargo test --lib t3::commands::tests::live -- --ignored --nocapture` reads the shell, one thread and `server.getConfig`. It is read-only. Set `BORGDOCK_T3_TEST_TOKEN` to use a token other than the stored pairing. Never run launch, respond or settle against a real T3 from a test: they start agents and answer real questions.

Fix / Resolve / Monitor spawn a terminal with a prompt file, unless `agents.defaultProvider` is `t3`: then they hand their prompt to the same dialog as "Open a new thread in T3" (`requestT3Thread(pr, { prompt, intent })`), and the thread starts on it (`PrThreadRequest.prompt`, or `t3_send_message` when continuing a thread). Labels come from `services/agent-labels.ts` ("Start thread in T3"); a place that only runs terminals (Investigate's Terminal option) falls back to Claude Code (`terminalAgent`). Summaries never use T3 (`AgentProvider` vs `InteractiveProvider`). The pull request action is "Open a new thread in T3" (`src/services/t3-thread.ts`): other windows hand it to the main window (`OPEN_PR_THREAD_EVENT`, payload `{ pr, start? }`), whose `T3PrThreadDialog` picks the environment and where the thread works. Only an empty thread runs `guardT3Launch` there; Fix runs its own guard first. "Check out the branch" calls T3's `git.preparePullRequestThread` (mode `worktree`, which reuses a worktree that has the branch) and launches with `existing_worktree`; BorgDock no longer makes the checkout. A row in the PR's checkout panel opens on that exact path (`openT3Thread`).

**Where an agent starts is one control, `LaunchTarget` (`components/dispatch/LaunchTarget.tsx`, pure parts in `services/dispatch/launch-target.ts`)**, used by the launch, run and Investigate sheets, the note thread sheet and the PR dialog. Environment = a configured T3 host; project = one per repository (`repositoryProjects` keeps the shortest checkout of each `repository.key`, so a repository's main checkout wins over projects made for its worktrees); workspace = a new worktree from a branch (`vcs.listRefs`; no base → Rust resolves the default branch) or an existing thread: continue it (`t3_send_message`) or a new thread in its checkout (`existing_worktree`, or `root` when the thread ran in its project's own checkout). Every launch goes through `launchAt`. A continued thread keeps its model and its item link. T3's `worktree` strategy takes `branch` as a *new* branch name; leave it out and T3 names the branch from the first message.

## Dispatch: work items joined with T3 threads

The Dispatch section shows my Azure DevOps items with the T3 threads and pull requests that belong to them. Where things live:

- `src/services/dispatch/engine.ts`: `buildOverview` is pure. Items, threads, pull requests and the queue go in; the overview (bays, suggestions) comes out. Every T3 project's threads count: there are no slots any more. Change behaviour there and test it with `__tests__/fixtures.ts`.
- `sync.ts` polls and writes to `stores/dispatch-store.ts`; `recomputeOverview()` runs after every change to an input and leaves the store alone when nothing changed.
- `hosts.ts` names the T3 servers (`configuredHosts`). Ids from a remote host are prefixed with its id (`scopedId` / `rawId`); always pass T3 the raw id.
- `host-memory.ts` keeps each remote host's open threads and projects in `dispatch-hosts.json`, so an offline host still shows its work after a restart. Recalled entries have `available: false`.
- `actions.ts` and `launch.ts` are the only code that writes to T3 or ADO. UI lives in `components/dispatch/`.

Things that bite:

- **A thread's `place`** is what rows show for where its agent works: its branch when T3 made a worktree for it, else its project's title (`toAgentThread`). The activity journal keeps calling that field `slot` in its own observations.
- **Plan first is an instruction, not T3's plan mode.** Plan mode sticks to the thread and keeps the agent read-only after approval, so `launch.ts` starts in default mode and appends `PLAN_FIRST` to the first message. "Approve plan" sends `GO_AHEAD_MESSAGE` as a normal message, and first switches a thread that is in plan mode back to default.
- **The shell has no messages.** `latestVisibleMessage` is always null. The last agent message and the questions come from the bounded thread snapshot, read only for threads that wait on me (`readDetails`).
- **Up next is the work items track star.** There is no second queue; `dequeue` from the engine untracks an item once an agent picks it up.
- **Subagents are threads in T3's shell** (`lineage.relationshipToParent: "subagent"`, `rootThreadId`). They never settle and report the *checkout's* branch and pull requests, not their own. `toAgentThread` holds them as settled without branch/PRs; `linkThreads` gives the items their conversation names to the root thread. Without that, idle subagents show as "Your turn".
- **BorgDock never changes an ADO state on a button.** Every move (row "Move to X", the state menu, Fix out of sync, Sync) opens the run sheet and starts a T3 thread; a move needs notes and required fields only the repo's skills know. The one direct write left is `stateOnStart` when a thread launches.
- **"Plan Review" sits before "Code Review"** in the Bug, PBI and QI workflows. Never pick a target state by `/review/`; `verdict.ts` `reviewState` asks for Code Review by name.
- **ADO's PR links carry ADO's repository id**, not GitHub's: `vstfs:///GitHub/PullRequest/<id>%2f<number>` (lower-case `%2f` too), and numbers collide across repos. No ADO API maps the id (`githubconnections/{id}/repos` returns only URLs); `linked-prs.ts` learns it from which configured repo's PRs name the linking items, and keeps it in `dispatch-state.json`.
- **A PR linked on several of my items that names none of them is `shared`** (an epic's plan PR on every PBI). It never drives a drift or verdict; without that every PBI of the epic looks ready for QA.
- **Formatting CSS.** `bunx biome check --write` on `work-items-workbench.css` rewraps a rule nobody touched. The pre-commit hook does not check CSS, so revert that hunk instead of committing it.

**States view (the default layout).** One section per ADO state in the order of the morning walk (`walk.ts` `WALK_ORDER`), each row with a verdict, evidence chips and the latest message. Spec: `docs/superpowers/specs/2026-10-13-dispatch-state-walk.md`.

- `verdict.ts` is pure and holds every rule: `verdictOf` (first match wins, in spec order), `evidenceOf`, `latestMessage`. Change a rule there and in the spec table together.
- The latest message is the newest of the item's newest ADO comment, the top block of `Custom.DeveloperNotes` and the agent's last message. A comment that starts `Vera · <kind> —` counts as Vera's, whoever's account posted it. Notes carry only a date, so a comment on the same day wins.
- Comments cost one request per item; `items.ts` reads them again only when `System.ChangedDate` moved (a new comment moves it).
- One pull request can belong to two items (an ADO link, or an `AB#` in its body). The one whose title names the item is that item's own, so it ranks first in `pullRequests`.
- **Sync with agent / Fix out of sync / Sync all / Suggest my next item are runs**: one T3 thread for many items (or none), scoped by `SyncScope` (a state, the items out of sync, every item, one item). `startRun` links the thread to *no* item (`linkThread(id, null)`), or its `AB#` mentions would attach it to one; a run for one item (a move) is linked to that item. Runs persist in `dispatch-state.json`. BorgDock writes no Developer Notes itself; the sync prompt sends the agent to the repo's own skills (`ado-update-for-qa`, `ado-dev-in-progress`, `/ado-fix`).
- **The schedule** (`agents.dispatchSyncSchedule`) runs only while BorgDock is open. `runScheduleIfDue` marks the day *before* it starts, so a failure never runs twice. It starts a new worktree of the last run's repository, in its environment, with its model (`runChoice`); before a run was started by hand it skips.
- The rail's count and Focus's Dispatch band both use `needingYou` (verdict tone `bad`), not the `waiting` bay.
- The briefing at the top of States (`briefing()` in `walk.ts`) counts every item a fix would take as out of sync, even one that also needs you, so its number matches the Fix button. A sync's progress compares each item's state with `AgentRun.fromStates`, which `startRun` records; runs saved before that field show no progress rather than "0 moved".
- **`engine-golden.test.ts` pins the overview** for one fixed input (`golden-input.ts`) against `engine-golden.json`, recorded before 4.17.0 took the Workstreams context pass (`overview.context`, `combinedPullRequests`) out of the engine. When a change to what Dispatch shows is meant, record it again from `src/BorgDock.Tauri`: `bun -e "import { buildOverview } from './src/services/dispatch/engine'; import { goldenInput } from './src/services/dispatch/__tests__/golden-input'; await Bun.write('src/services/dispatch/__tests__/engine-golden.json', JSON.stringify(buildOverview(goldenInput()), null, 2) + '\n')"`, then read the diff.

## Related CI failures

Groups the same failure across PRs and the default branch so one investigation covers them. Plan: `docs/superpowers/plans/2026-10-26-related-ci-failures-plan.html`; rules: `docs/superpowers/specs/2026-10-26-related-ci-failures.md`.

- **Raw logs never enter the webview.** `ci_read_job_log` (Rust, `src-tauri/src/ci_failures/`) follows the log redirect by hand, reads only the tail (`Range: bytes=-N`, ring buffer if storage ignores it), sanitizes, extracts signals and returns those. `GitHubClient.readJobLog` holds the account's request slot for the whole read. The CSP's `connect-src` doesn't allow the storage host, so a webview `fetch` of a job log fails in packaged builds.
- **Normalizing and fingerprinting are TypeScript** (`services/ci-failures/`), over the sanitized signals the store keeps. Raise `FINGERPRINT_VERSION` (catalog version included) when a rule changes what matches.
- **One occurrence per job attempt.** GitHub gives a rerun new job ids; history is never edited. A job tests a different SHA than the PR head for `pull_request` (merge commit) and `merge_group` events.
- **Groups own fingerprints; decisions bind fingerprints, not groups**, so a merge or split survives re-clustering and retention. Medium links are candidates and never merge on their own; low-tier (generic) text never groups.
- **A group's dates are failure times, not read times.** `first_observed_at`/`last_observed_at` follow each job's `completed_at` (`FAILED_AT` in `store/queries.rs`), falling back to when BorgDock saw it. With read times, the first backfill made two-day-old failures say "first seen 24 min ago" and a failure from before a fix "seen again after the fix".
- **A rerun reuses the original commit.** A fix on the base branch never reaches a rerun; the Rerun sheet says to update the branch instead.
- **`ci-failures.db` is separate from `prcache.db`.** Clear cache leaves it alone; Maintenance has its own clear. Only the main window's runtime records observations; every window reads, and decisions/claims go through Rust compare-and-set (one live claim per group, unique partial index).
- **Launch seams:** `useClaudeActions.fixWithClaude` calls `guardLaunch`, and every Open in T3 path calls `guardT3Launch` (`services/t3-thread.ts`) first. The guard counts only failures of the PR's current head that haven't passed since. The dialog (`LaunchGuardDialog`, mounted in the main window and the PR pop-out) opens owners, messages them or opens the Investigate sheet itself and only answers proceed/cancel; in a window without it, `ask()` proceeds instead of hanging. Sheets need Dispatch's T3 data, so other windows ask the main window (`OPEN_CI_SHEET_EVENT`).

## Activity: the journal of what changed

What changed since I last checked (#88). It has no rail section since 4.17.0. The bell at the rail's foot counts what needs me now and opens the Recent card, and All history is the full list in a window of its own. Plan: `docs/superpowers/plans/2026-10-26-activity-digest-plan.md`. Design of Recent: `design/rail-five/mockups.html`, artboard C.

- **Rust owns the journal, TypeScript derives it.** `activity.db` (`src-tauri/src/activity/`) holds the entries, each source's generation, revision and baseline, the read state and the outbox. The adapters in `services/activity/adapters/` hook into reads the app already accepts (Dispatch's `pollHost` and `loadItems`, the GitHub poll's `onResult`, the CI failure store, the deployment poller) and hand an observation to `ingest()`, which runs the pure `derive/*` function and sends one `activity_commit`. Only the main window ingests; other windows read with `activity_list` / `activity_counts` and write read state with `activity_mark`.
- **Ids are the dedup.** An entry's id is `${sourceId}|${nativeKey}` (T3 run and request ids, review `databaseId`, CI event ids, deployment status ids), inserted with `INSERT OR IGNORE`. A failed commit leaves the in-memory baseline where it was, so the next observation derives the same entries again without doubling them.
- **Generations and revisions.** `activity_open_source(sourceId, configKey)` bumps the generation when the config key changes (a T3 host's `environmentId`, a repository's resolved login), and a commit from an older generation, or at or below the stored revision, writes nothing. T3 and CI revisions are their own sequences (`{ sequence }`, with sub-revisions for a detail read in the same sequence); one that goes back reseeds the source. Others use the read's start time.
- **The first commit of a generation seeds**: it writes the baseline and adds nothing. An entity seen first after the seed counts only when it was created after it. Only positive observations create completions: a PR that leaves the open list is merged only once `pr-lookup` says so, and a host that went offline creates nothing.
- **"Needs you" lasts until the fact ends.** A resolution closes an entry and reads it with the reason `resolved` (`queries.rs`, `CLOSE`), so `counts.needsYou` is the number of things that still need me. The phone link never shares a `resolved` read. Each category that can need me has its ending in its `derive/*.ts`: the pull request merged or closed (anyone's, so a review request ends too), the item left my list, the thread left the shell or runs again, a newer entry of the same kind superseded it. A derive function says an ending once, on the transition from its baseline. An entry nothing ends stays in the count for good: four weeks of 4.16 left 2,059 of them, and schema V2 cleaned those up.
- **Pull requests that left the open list are read back least recently checked first** (`dueForVerification` in `adapters/github.ts`). Taking the first ten numbers every poll starved the rest whenever those ten were still open beyond the list's page, and the review requests on the rest never ended.
- **One account reads a repository.** A `gh`, `deploy` or `ci` source id carries the account, and the active `gh` account changes under the app. `takeOver` in `ingest.ts` retires the source the repository was read under before. `retire_source` closes what that source left needing me (`source removed`), and `open_source` opens those entries again when the account comes back with the same config key.
- **What is no entry, and what is a quiet one.** A turn that just finishes creates nothing, because T3 shows it. `agent.turn` and `agent.turns-missed` rows are history, and `RETIRED_CATEGORIES` hides their switches in Settings. An ADO assignment is quiet, since Dispatch lists the item. A CI failure group that grew needs me only while one of my PRs is in it. Without one it gets no popup (`POPUP_NEEDS_YOU`) and the Recent card counts it in one line. Its native key carries the day, so a group counts once a day.
- **Recent and the history window.** `RailRecent` is the bell and `RecentCard` its card, with the pure model in `services/activity/recent.ts`. `openActivityHistory(entryId?)` is the one way to the full list. It opens the `activity-history` window, which renders `ActivitySection remote`. That window has no threads, pull requests or CI groups, so a row offers its action as the journal has it and `actInMainWindow` hands the entry to the main window, where `revalidate` runs.
- **Popups come from the outbox only** (`services/activity/policy.ts`, `drainPopups`). Live entries pop up one by one; catch-up commits, rows from before a restart and bursts of more than four become one summary. Don't add `sendOsNotification` calls for events anywhere else; add a category instead. Push rows go to `activity/push.rs`, which posts to the Home Assistant webhook once `platform/idle.rs` says I have been away, and queues a `push-clear` when a pushed entry is read or resolved.
- **A merge has two categories**: `pr.merged` (mine) and `pr.merged-other` (anyone else's, from the same verification read; their closes add nothing). Both pop up as the gold `merged` toast with the sound, and both are skipped for a PR merged from BorgDock (`wasMergedHere`), which `celebrateMerge` already announced. That toast is the only thing that plays the merge sound (`sendOsNotification` with severity `merged`).
- **Adding a category:** add it to `ACTIVITY_CATEGORIES` (`services/activity/types.ts`), `CATEGORY_GROUP` (`sources.ts`), `CATEGORY_DEFAULTS` (`policy.ts`), `CATEGORY_LABEL` (`labels.ts`), the summary nouns (`copy.ts`) and the icon map (`components/activity/icons.ts`); derive it in the source's `derive/*.ts` with a native key that is stable for the fact, and test that the same observation twice adds nothing. A category that can need me also gets the resolution that ends it, with a test.
- **The shared SQLite module** is `src-tauri/src/sqlite_store.rs`: lazy open on a blocking thread, `user_version` migrations, a newer schema opens read-only, a corrupt file is moved aside. `CiStore` and `ActivityDb` both use it; a new store should too. `reset_all_settings` deletes both files. A migration that fails counts as a corrupt file, and the journal is moved aside. One that reads JSON the webview wrote wraps every read (`CASE WHEN json_valid(x) THEN x ELSE '{}' END`, as V2 in `activity/schema.rs` does).
- **Actions are checked again right before they run** (`services/activity/actions.ts`, `revalidate`). Components pass the store state it reads as the `world` argument; with the React Compiler, a call that reads `getState()` inside render memoizes a stale answer.
- **A list with `role="listbox"` swallows every list key**: `isOverlayOpen()` treats it as an open dropdown. The Activity list is `role="list"`.

## BorgDock for iPhone: the desktop link

Settings → Notifications → "BorgDock for iPhone" links this desktop to the iPhone app's server (contract: `src/BorgDock.Server/shared/src/borgdock.ts`, "Owners, desktop link and read sync").

- **Rust does every request** (`src-tauri/src/phone_link.rs`): the CSP can't reach a server address the user types. The session sits in the keychain as `borgdock:phone-link` (server, token, server name); a pending link's poll secret never leaves Rust. A 401 forgets the session. Storing or forgetting a session emits `phone-link-changed` (`{ linked, at }`); the Settings card reloads on it, so it shows "Link" again. Cancel (or closing Settings) calls `phone_link_cancel`, and a poll stores the approved token only if it can still take its link off the pending list. Every request sends `X-Dispatch-Intent: 1`.
- **Presence** is a Rust task: every 60 s while linked and `phoneLink.shareDesk` is on, `POST /api/presence` with `platform::idle::seconds_since_input()` (Windows and macOS; other platforms send nothing).
- **Read sync** is the main window's `runtime/phone-link-sync.ts`. Out: `activity_read_since` (entries read after a `(readAt, id)` cursor, never roll-ups or `phone` reads) mapped by `services/phone-link/targets.ts`, a moment after `activity-changed`. In: every minute `GET /api/activity/reads` marks matching entries with reason `phone`, which is what keeps them from echoing back. Both cursors live in `localStorage`. A new link starts them at the `at` of its `phone-link-changed`, and any other missing cursor starts at now, so linking never uploads history; turning sharing off forgets them. Sync does nothing until settings have loaded (`hasLoaded`): before that `shareReads` is the default, not what you saved.
- PR keys go out with GitHub's spelling from the entity URL (the journal lower-cases them); threads go out as raw T3 ids and come back as one key per configured host.
- **Saved PR views sync** with the server's one list (`GET`/`PUT /api/pr-views`, spec: `docs/superpowers/specs/2026-11-22-ios-pr-list.md`, "Saved view sync"). Rust does the requests (`phone_link_pr_views_get` → `null` while unlinked, `phone_link_pr_views_put` → `saved` or `conflict` with `current`); `runtime/pr-views-sync.ts` pulls every minute and pushes a change to `prSavedViews` after 1.5 s; the pure merge and plans are `services/pr-list/view-sync.ts`. The **base** (revision + views as the server sent them) sits in `ui-state.json` as `prViewsSyncBase`, next to `prSavedViews`, so a reset loses both together: a base without the views would read as "deleted here" and wipe the phone's list. Nothing runs before settings load and `pr-view-store.restored` (an empty list before restore would do the same). A 409 merges with `current` and writes again; a new link or unlink forgets the base, so the first pull merges both lists. Views compare by their sanitized JSON (`sameView`), and `sanitizeViewDisplay` keeps display fields this version doesn't know, so a view read from the server never counts as edited here.

## Updates: Rust owns the schedule and the status

`src-tauri/src/updater/` runs every update check and keeps the one `UpdateStatus` all windows show. Each webview used to check on its own 4-hour timer, which stops while the machine sleeps, and Settings said "current" whatever the main window had found.

- **The schedule is `schedule::check_due`** (pure, tested): the first check about 10 s after launch, then an hour after a successful check and ten minutes after a failed check or download. The loop wakes every 60 s and compares wall-clock times, so a machine that slept checks within a minute of waking. It reads `updates.autoCheckEnabled` and `autoDownload` from disk on each tick. A check waits while the phase is `checking`, `downloading`, `ready` or `installing`.
- **Change the status only through `change()`** in `updater/mod.rs`. It emits `update-status-changed` (`events.updateStatusChanged`) with the whole status when something differs, which also limits download progress to one event per percent.
- **A window shows the status by calling `followUpdateStatus()`** (`runtime/update-status.ts`), which fills `stores/update-store.ts`. The main window passes `notify: true` and is the only sender of the OS notifications, once per version. The settings window calls it in `settings-main.tsx`. Buttons call `services/updates.ts`.
- **A debug build runs no automatic check.** It would download a release and install it over the installed app on exit. Check for updates in Settings still works there.
- **To see what a check found**, grep `updater:` in `%APPDATA%\BorgDock\logs\borgdock.log` (UTC): `checking (automatic|manual)`, then `up to date (current=X)`, `current=X latest=Y` or `check failed: …`, and `downloaded Y` after a download. Settings → Updates shows the same as "Last checked" and the error.
- The title bar chip is `components/layout/UpdateChip.tsx`: stories `Main Window/MainWindow` `Update…`, and `Settings/UpdateSection` for the settings card.

## Notes: an Obsidian-style vault

Markdown notes in `<sync folder>/BorgDock Notes/` (else `%APPDATA%/BorgDock/notes/`), linked to PRs, work items and T3 threads. They replaced the File Palette and File Viewer (gone, with symbol extraction and `git/diff.rs`). Rules and decisions: `docs/superpowers/specs/2026-10-28-notes.md`.

- `src-tauri/src/notes/` is the vault on disk: list, batch read, write, rename, trash. `resolve()` refuses anything outside the vault, hidden folders and non-`.md` files. Full-text search is `content_search.rs` (`search_content`) run on the vault folder.
- **The sync folder is `notesSyncFolder`** (Settings → Notes → Vault; `notesFolderSetting`). Until 4.17.0 it was Workstreams' `workstreams.folder`; `settings::migrate` (v5) moves a saved value over, and the Rust model still reads the old object (`RetiredWorkstreamSettings`) only for that. Switching folders moves no notes.
- `src/services/notes/` is pure apart from `chips.ts`, `agents.ts`, `writeback.ts`, `daily.ts`, `vault-line.ts`: `parse.ts` (`scanLine` is the one tokenizer for the index and the editor), `refs.ts` (`RefKey`, the identity a mention is indexed under: `gh:github.com/owner/repo#n`, `ado:<org>#id`, `t3:<environmentId>/<threadId>`; a thread is named by its T3 install's environment id, never by a host label or id), `vault-index.ts` (links, backlinks, mentions by `RefKey`, tags, tasks), `text-edits.ts`, `graph.ts`. `src/stores/notes-store.ts` holds the files and writes them; `src/runtime/notes-sync.ts` is the main window's poller, `hooks/useNotesVault.ts` the other windows'.
- **Never write over text you haven't read.** Every write passes `base`, the text last read; Rust compares it with the disk and answers `conflict` with what the file holds. The store keeps the unsaved edit and shows "Changed on disk". Appends (capture, digest, threads, writeback, task ticks) go through `update()`, which reads the file fresh first.
- BorgDock writes text you didn't type only between `<!-- borgdock:… -->` markers (`markerBlock`), and only appends.
- Chips read live state from the stores (`chipView(token, context, sources)`); React components pass the store slices they subscribed to (`RefChip`), the editor's DOM chips are redrawn by `refreshChips` when a store moves. Don't call `chipView` without sources inside render: the React Compiler memoizes a stale answer.
- The quick note window is `note-capture` (`Ctrl+F8`, `note-capture.html`). PR and work item detail remember what they show in `localStorage` (`rememberCaptureContext`), which is how a capture in another window links it.
- Every agent prompt BorgDock writes gets the vault line (`withVault`): Dispatch launches go through `launchInSlot`, Fix / Resolve / Monitor through `withNotesFor`.
- e2e: `tests/e2e/helpers/mock-tauri.ts` answers every `notes_*` command from `window.__notes`; seed it with `page.addInitScript` before `bootApp`.

## Workstreams are gone (4.17.0)

The section, its stores, `src-tauri/src/workstreams` and the `workstream.*` activity categories were deleted. What an install that used them still has:

- **`<id>.json` files** in `%APPDATA%/BorgDock/workstreams/` or `<sync folder>/BorgDock Workstreams/`, and `workstreams-cache.json`. The desktop never reads, writes or deletes them. The iPhone app still reads the folder (`src/BorgDock.iOS/BorgDock/Features/Workstreams`).
- **Links in notes** (`[title](borgdock://workstreams/<id>)`). `scanLine` makes no token of them and the editor shows the label as plain text (`RETIRED_ADDRESS` in `live-preview.ts`).
- **Journal rows.** `activity.db`'s second migration (`WITHOUT_WORKSTREAMS`) deletes the entries, outbox rows and source of kind `workstreams`: nothing would ever resolve them, so an open one would count as needing you for good.
- **Settings.** `settings::migrate` (v5) drops the `workstream.*` notification categories and the two workstream prompts, and keeps the sync folder for Notes.
- `components/shared/Menu` and `components/shared/Sheet` (styles in `styles/overlays.css`) came out of the Workstreams folder; Activity's row menu and the note thread sheet use them.

## Floating surfaces need an opaque token

In the light theme `--color-surface-raised` is a 3% ink tint (`rgba(23,24,28,0.03)`), not a surface; only the dark theme makes it opaque. Anything that floats over content (toasts, menus, popovers) must use `--color-modal-bg` or `--color-toast-bg`, or it renders see-through in light mode and its text lands on whatever is underneath. The Dispatch "started" toast and the state menu both had this bug. The window background (`--color-background`) is white in light mode: grey read as disabled.

The marketing site keeps a copy of the app's tokens. After adding or changing one in `src/styles/index.css`, run `bun scripts/site-tokens-check.ts --write` from the repo root, or CI's site build fails with "tokens.css has drifted".

Storybook ignores `src-tauri/**` in its watcher (`.storybook/main.ts`). Without that, a `cargo build` running at the same time crashes it with `EBUSY` on a locked file in `target/`.

## Machines: disk health in the rail, the launch sheet and Focus

Disk health has three places (design: `design/rail-five/mockups.html`, artboard B): the rail's Machines block and its card (`components/machines/RailMachines`, `MachinesCard`), the environment picker of `LaunchTarget`, and `DiskSignal`, a pill in Focus's toolbar while a disk is low. The Ctrl+F7 palette keeps its own host headers.

- **One model.** `machines-model.ts` `buildMachines` (pure) joins the disk probe with the worktree cache through `groupByHost`, so a host has the same id (`local` or the SSH target) everywhere. `useMachines` feeds it.
- **The probe runs once per window**, from `useDiskSpace` in `App`. Everything else reads `useDiskMeasurements` (the store and a staleness clock, no polling); `useHostDisks` polls as well because the palette window has no `App`. Don't call `useDiskSpace` from a component the main window mounts.
- **The worktree list outside the palette is `useWorktreeSnapshot`**: one `worktree_cache_get_all` and one `worktrees-updated` listener per window, shared by every reader. It never asks for a rescan.
- **What counts as prunable is `worktree-prune-model.ts`** (`pruneStatus`, by `owner/name#branch`), shared by the prune dialog and the "M with a merged or closed PR" counts. A remote host gets the count and no Prune: `remove_worktree` is local. Outside the list, `useWorktreePrune` portals the dialog to `document.body` with those worktrees ticked (`preselect="closed"`).
- **A T3 environment's disks are `hostOfEnvironment(hosts, environmentId)`**: `HostDisks.t3Host.id` is the environment id, `HostDisks.id` is what `clean()` takes. Where T3 puts a new worktree is T3's setting, so the launch sheet warns on the host's worst disk and promises no number.
- **A low disk notifies once**, and again when it gets worse (`DiskAlertGate`). The six-hourly reminder is gone: the Focus pill stays until the disk recovers.
- **The Worktrees section and its changes pane are gone (4.17.0).** `components/worktree/WorktreeList` has one host, the Ctrl+F7 window, which has no pull request data and so no Open in T3. `git/worktree_changes.rs`, its three commands and the `git2` crate (vendored libgit2) went with the pane: nothing in BorgDock reads a worktree's diff any more.

## The rail's foot: Limits left, Machines, Recent

The rail has five sections (Focus, Dispatch, Pull requests, Work items, Notes; keys `1` to `5`) and three status blocks at its foot. Design: `design/rail-five/mockups.html`. Each block is a `RailFlyout` (`components/layout/rail-blocks/`): one button that opens a card beside the rail. A block's trigger holds no interactive elements; the card does.

- **The foot, top to bottom:** Limits left (`components/ai-usage/RailLimits`), Machines (`components/machines/RailMachines`), the "Synced" line, then a bar of icon buttons (`.bd-rail__tools` in `Rail.tsx`): Settings in the corner, Open window, Recent (the bell, `components/activity/RailRecent`) and the fold toggle at the far end. Folded, the bar stacks with Settings still at the bottom (`column-reverse`). The title bar keeps the status dot, Refresh and the window buttons.
- **The folder is `rail-blocks`, not `rail`.** `@/components/layout/rail` resolves to `Rail.tsx` on Windows and to the folder on Linux CI.
- **`.bd-rail__bar` is the meter bar, 5 px tall.** The icon bar first reused that class and collapsed to its padding, with its buttons drawn over the block above. A new class in `rail-blocks.css` needs a grep first.
- **A card places itself again when it resizes** (`RailFlyout`'s `ResizeObserver`): a card that loads its rows after opening would otherwise run past the bottom of the window.
- **Worktrees and Activity are not sections any more.** Worktrees is the Ctrl+F7 tool window; Activity is the Recent card and the history window.
- **Open window lives in the bar** (`WindowLauncher anchor="rail"`): its menu opens beside the rail, growing upward, without a Settings item because Settings is the button next to it.
- Stories: every `Main Window/MainWindow` story seeds the foot (`seedRailFoot`), so heroes and site captures show it.

## AI account usage

What is left of each Claude and Codex account on this machine: rows in the rail's "Limits left" block, a ring per account when the rail is folded, the AI usage card, and a pill on Focus while an account has nothing left. Design: artboards E and F of `design/rail-five/mockups.html`.

- **Rust reads, the webview gets percentages** (`src-tauri/src/ai_usage/`). `ai_usage_accounts` finds accounts without the network; `ai_usage_read` reads the ones asked for. Tokens never leave Rust.
- **Claude**: every `~/.claude*` folder with a `.credentials.json` (plus `CLAUDE_CONFIG_DIR`), read at `api.anthropic.com/api/oauth/usage` with that folder's token, the `anthropic-beta: oauth-2025-04-20` header and BorgDock's own user agent. The endpoint is the one Claude Code's usage screen reads; nobody documents it. `limits[]` holds `weekly_all`, `weekly_scoped` (one model) and `session`; `five_hour` / `seven_day` are the older shape. It answers 429 when read often: the poller reads every ten minutes and the card only when the last read is a minute old.
- **BorgDock never refreshes a Claude token.** Two programs refreshing one token race each other. An expired token is a problem of kind `expired`; the store keeps the numbers read before it (`mergeReading`) and the card says "Open Claude Code with this account to refresh its sign-in."
- **Codex**: every `~/.codex*` home whose `auth.json` holds a ChatGPT sign-in (plus `CODEX_HOME`), read by starting `codex app-server --listen stdio://` in that home and sending `initialize`, `initialized`, `account/rateLimits/read`. Codex refreshes its own token. A home with only an API key has no plan limits and is not an account.
- **macOS keeps the default folder's Claude credentials in the Keychain** (`Claude Code-credentials`). The read goes through `security find-generic-password`; it was written from the documented service name and not tried on a Mac.
- **T3 Code's settings link a thread to an account.** `~/.t3/userdata/settings.json` lists `providerInstances` with a `displayName` and a `config.homePath` (empty: the provider's default folder). `AiAccount.t3Instances` holds the instances that sign in from the account's folder; a Dispatch thread's `modelInstance` is one of them (`services/ai-usage/threads.ts`). Only this machine's T3: another machine's instances sign in from its own folders.
- **Labels and colours** (`services/ai-usage/model.ts`, pure): the suggested label is the first two letters of T3's name for the account, else of its email domain; a clash within one provider takes the folder's suffix (`~/.claude-ops` is OP). One identity colour per label (`--color-identity-1` … `-5`), never red or amber: those say how much is left. Settings holds a preference only once the user changed it or answered the first-start sheet (`settings.aiUsage`).
- **Nothing is read before the first-start sheet is answered** (`AiAccountsIntro`, `aiUsage.introduced`), and never an account the rail hides. "Not now" saves every account as hidden. An account found later gets its suggested label and a toast.
- **A reading outlives its window only as "unknown".** A limit whose `resetsAt` passed since it was read is dropped (`currentLimits`): nobody knows what the new window holds until the next read.
- The hand-written types in `services/ai-usage/types.ts` are what the commands return; the store calls `invoke` with them rather than the generated bindings.
- e2e: `tests/e2e/helpers/mock-tauri.ts` answers `ai_usage_accounts` and `ai_usage_read` with no accounts, so the sheet never opens in a spec that doesn't seed one.
- Checking against the real accounts: `cargo test --lib ai_usage::tests::live -- --ignored --nocapture` (read-only).

## Diagnosing a hung / frozen BorgDock (AppHang)

Start with `grep responsiveness` in `%APPDATA%\BorgDock\logs\borgdock.log`. The watchdog (`platform/responsiveness.rs`, renderer half `src/services/responsiveness.ts`) writes:

| Line | Meaning |
|---|---|
| `GUI thread blocked for Ns` / `responsive again after Ns` | Rust's main thread missed a ping: a native deadlock, a sync command, or a huge IPC body being parsed |
| `window 'x' renderer silent for Ns, last input: …` | that window's JS stopped beating while the GUI thread was fine; names the last click or key |
| `long frame` / `slow interaction` (`[responsiveness:<window>]`) | renderer jank after the fact: the scripts that ran (LoAF), or the clicked element |
| `private memory jumped A -> B MiB in one second` | a giant allocation in `borgdock.exe` |
| `whole process paused for Ns` | system sleep, debugger, or machine-wide starvation; not a BorgDock bug |
| `window 'x': renderer process unresponsive` / `GPU process exited` (…) | WebView2's own `ProcessFailed` verdict |

`renderer stats` and the watchdog's resource line (every 10 min) give the heap, private-bytes and handle trend for leaks over uptime.

**IPC bodies are parsed on the GUI thread.** On 2026-10-28 (4.7.2) every poll cycle sent the whole ETag cache (~450 MB of GitHub response bodies) through `cache_save_etags`; the webview spiked to 10 GB, `borgdock.exe` to 6 GB, and the window froze every ~70 s. Send deltas over IPC, never a whole cache, and cap anything persisted (`ETAG_ROWS_KEPT`, 500 rows).

`window.__TAURI_INTERNALS__.invoke` is read-only (`Object.defineProperty`): assigning to it throws and the window never boots. The e2e mock (`tests/e2e/helpers/mock-tauri.ts`) was writable and hid this; it is read-only now, but check anything touching Tauri internals in a real build.

Older pattern (2026-09-08, 2.2.0): webview lines stop dead while Rust-side `worktree cache refreshed` lines keep coming, then Windows reports `AppHangTransient` for `borgdock.exe` in the Application event log (Event 1001). Things to know before chasing a hang:

- **Log timestamps are UTC**; WER / event-log / file mtimes are local time. Convert before correlating.
- `borgdock-panic.log` only covers panics, never hangs. WER keeps no dump for transient hangs, and `[profile.release] strip = true` means a post-hoc dump would show borgdock frames as module+offset only.
- **To catch the next one**, run `pwsh -File src/BorgDock.Tauri/scripts/diag/hang-watchdog.ps1` and leave it open. It triggers on `Process.Responding = false` (its stale-log trigger rarely fires now: the watchdog keeps writing during a freeze), attaches `cdb` non-invasively, and writes `logs\hang-<stamp>.txt` (all thread stacks, OS/WebView2 frames symbolized) plus a full minidump. Read thread 0 (main) first: a wait inside `EmbeddedBrowserWebView.dll` means WebView2, a wait under a `borgdock` frame means a Rust-side Mutex/oneshot deadlock (see "Tauri sync commands and main-thread operations").
- For symbolized borgdock frames, build a local release with `strip = false` and `debug = 1` temporarily (don't commit) and run that instead of the installed exe.

## Crashes: a dead renderer, a render error, the log

Three different things look like "BorgDock crashed", and each leaves its own trace in `borgdock.log`:

| What you see | Log | What the app does |
|---|---|---|
| Edge's error page "This page is having a problem" (WebView2) or a frozen last frame (WebKitGTK) | `responsiveness: window 'x': renderer process exited (…)` | `platform/process_failures.rs` reloads that window after half a second, at most three times in ten minutes. Through 4.24.0 it only logged this, and on Linux not even that |
| Every window blank at once (Windows) | `browser process exited` | restarts BorgDock, unless it had run for less than two minutes |
| "Pull requests hit an error" | `[error-boundary] Pull requests crashed { error, stack, component }` | that part shows the error, the rest keeps working |
| The app is gone | `borgdock-panic.log` | nothing: a panic on the GUI thread ends the process |
| The app is gone and there is no panic log | Windows: Event Viewer → Application, "Application Error" for `borgdock.exe` (`0xc0000374`, `0xc0000005`, `0xc0000409`). Linux: `malloc(): …`, SIGABRT or SIGSEGV in the journal | nothing: memory was corrupted |

- **Two faults in Tauri 2.11 could make BorgDock vanish** (until 4.24.0). Every window handle held a copy of tao's event loop count, an `Rc`, and each command cloned and dropped those on the GUI thread and on tokio's threads, so the count drifted: 17 too low after 14 million changes on Linux, 25 too high after 2.7 million on Windows. Once it is as far too low as there are handles, the event loop is freed while in use (tauri#15793, Linux tauri#16639, fixed in 2.13.0); that end was never seen here, not in three runs of an hour and up to 4.5 million commands on Windows. And Tauri kept its list of windows locked while one was torn down, so anything that reached a window at that moment panicked with "RefCell already mutably borrowed" (tauri#16811): starting BorgDock again while a PR window closed did it within a few tries. That fix has no release yet: `[patch.crates-io]` in `src-tauri/Cargo.toml` takes it from Tauri's repository. Drop the patch once a release has it.
- **Upgrading Tauri**: `gtk`, `windows` and `webview2-com` in `Cargo.toml` follow the versions `wry` uses. The npm half of `tauri` and of each plugin needs the crate's minor version, or `tauri build` stops. The CLI stays at 2.11.1 on purpose: its installer template from 2.12 on can abort a silent update and leave the app closed (tauri#16809).
- **Every entry point calls `startWindowLog('<window>')`** (`services/logger.ts`): the console, uncaught errors and rejected promises. Six windows had no log at all until this was shared; `build-integrity.test.ts` checks it.
- **`ErrorBoundary` with an `area` is a part of a window, without one it is the whole window.** The main window has one per section, detail view and overlay; an overlay also passes `onClose`, which must reset the store flag that opened it. The window's own screen offers Reload and Close, because a frameless window lost its title bar too.
- **At login Linux runs what the menu entry runs** (`platform/autostart.rs`). The autostart plugin writes the executable's own path, which skipped the launcher script and its `WEBKIT_DISABLE_COMPOSITING_MODE=1`, so every login started on the accelerated compositor the launcher exists to avoid.
- **A keyring that gives no answer costs the tokens, never the settings** (`loadSettings` in `settings-store.ts`). Until 4.24.0 one failed `get_credential` threw away the settings file it had just read: BorgDock ran on its defaults, opened the setup wizard and removed the login entry. To test it, run the app in a D-Bus session whose `gnome-keyring` was never unlocked.
- **A `WebKitWebProcess` crash report whose stack starts in `__run_exit_handlers` is not a crash the user saw**: Mesa fails while the process is already ending. Compare its time with the log before chasing it.
- **To reproduce a dead renderer**, kill it and click: `pkill -9 WebKitWebProcess` (Linux), or stop the `msedgewebview2.exe` with `--type=renderer` (Windows). On Linux a screenshot proves nothing, the last frame stays. An Ubuntu 24.04 container with `libwebkit2gtk-4.1-dev`, Xvfb and openbox builds and runs the app without a Linux desktop (`cargo build --features tauri/custom-protocol` after `bun run build`); CI compiles no Linux Rust, so this is also how to check `cfg(target_os = "linux")` code.

## Check for existing patterns before implementing

Before writing a new component, hook, command, store, or utility, search the codebase for something similar that already exists. Reuse it, or extract the shared piece into a reusable abstraction — don't fork a near-duplicate.

Concrete examples:
- New pop-out window? `open_pr_detail_window` / `open_workitem_detail_window` in `src-tauri/src/lib.rs` already encode the main-thread + oneshot pattern. Follow it; don't reinvent.
- New list with filter/sort/group? `WorkItemsSection` and the PR list have done this already — check whether the existing query/store machinery covers your case.
- New keyboard shortcut? Hotkeys are centralized in `src-tauri/src/platform/hotkey.rs` and the frontend's `useHotkeys` plumbing — wire into those, don't add a parallel listener.
- New ADO/GitHub API call? `src/services/ado/client.ts` and the GitHub services already handle auth, retries, and rate limits — extend them instead of opening a raw `fetch`.
- New panel/section in the main window? Check `src/components/work-items/` for the existing section/rail/panel split before introducing a fourth layout primitive.

If a similar thing exists but doesn't quite fit, the right move is usually to extract the shared core (a hook, a util, a base component) and have both the old and new call sites consume it — not to copy-paste-tweak.

When in doubt, grep first, then ask the user "I saw X already does Y — should I extend it or build a separate thing?" before writing code.

## Release notes, What's New, and hero screenshots

`/CHANGELOG.md` (repo root) is the single source of truth. The Vite changelog plugin (`scripts/changelog/`) parses it on `bun run dev`/`build` and generates `src/generated/changelog.ts`, which feeds the in-app **What's new?** window. Format: `## X.Y.Z — YYYY-MM-DD`, then `### New Features` / `### Improvements` / `### Bug Fixes`. A `- **Title** — desc` bullet becomes a highlight (and **must** have a hero image — `bun scripts/changelog/validate-release.ts <version>` fails otherwise); a plain `- ` bullet under Bug Fixes becomes an "Also fixed" line.

Hero images are **real screenshots captured from Storybook**, written large (not the old 74px banner). To produce a release's heroes:
1. Author `design/whats-new/<version>.heroes.json` — `[{ slug, storyId, viewport?, theme?, delay?, selector?, seedIdle?, emit? }]`. Get story ids from `http://localhost:6006/index.json`.
2. `node_modules/.bin/storybook dev -p 6006 --no-open`, then `node scripts/screenshot-stories.mjs <version>` → `docs/whats-new/<version>/<slug>.png` (2×, forced dark theme). Reference them as `![alt](whats-new/<version>/<slug>.png)`.
3. `bun run build` regenerates `changelog.ts` and copies `docs/whats-new/*` → `public/whats-new/*`.

Voice: emulate the Home Assistant release blog — benefit-first, "you", per-feature, not root-cause engineering prose. The marketing site's `site/src/pages/changelog.astro` parses `/CHANGELOG.md` at build time, and `site/src/pages/whats-new/[version].astro` builds a post for every release with a highlight from the same entry and its hero images in `docs/whats-new/` (a hand-written `whats-new/<v>.astro` replaces it). So a release reaches the site's changelog and posts with no extra step; new *surfaces* still need entries in `design/site/screens.json` / `recordings.json` and a `bun run site:assets` (see `site/README.md`). A feature that changes or removes behaviour also needs the site checked by hand: nothing fails when `site/src/pages/*.astro`, the manifests' `alt` text or a recording's `steps` still describe the old UI (slots stayed on the site after 4.9.0 removed them, and a recording clicked a slot that no longer existed). Grep them for the old vocabulary. The main window (Focus / PRs / Work Items) Storybook catalog is `src/components/layout/MainWindow.stories.tsx`.

A story or meta that sets `globals: { theme: 'dark' }` ignores `globals=theme:light` in the iframe URL; capture light mode from a `…Light` story (`SharedFailuresLight`, `LongTitlesLight`). In a worktree the Storybook binary is hoisted to the repo root: `../../node_modules/.bin/storybook.exe dev -p 6007 --no-open`.

Capturing from Storybook in a fresh worktree: `src/BorgDock.Tauri/public/whats-new/` is gitignored and filled by the build, and Vite serves only the public files that existed when Storybook started. Stories that show description images (`pr-detail-overviewtab--description-with-screenshots`) then render "Image could not load". Copy `docs/whats-new` there (or run `bun run build`) *before* starting Storybook. The first visit to each story compiles on demand, so a cold Storybook times out some `page.goto` calls in the capture scripts; rerun the failed slugs with `--only`.

## Tooltips for cut-off text

`HoverPopover` with `variant="tooltip"` and `when={isTextClipped}` explains text cut off with an ellipsis: it opens after 300 ms, only while the trigger's `[data-clip]` element is actually clipped. Drop the native `title` where you add one. A nowrap ellipsis span's min-content is its full text, so a flex item holding one never shrinks below that unless it has an explicit `min-width` (see `.bd-ci-marker-slot`).

## Hover cards: AB# references and PR check bars

`HoverPopover variant="card"` has no chrome of its own: the content draws the card (`styles/hover-cards.css`), the wrapper `.bd-hover-card` pins the header and footer and scrolls only `.bd-hover-card__scroll`, so a card's actions never scroll away. Designs: `design/work-item-hover/mockups.html`, `design/check-hover/mockups.html`; stories `Work Items/Hover card` and `PR/Checks hover card` (the `In…` stories hover the real trigger).

- **AB# references.** `Markdown` turns plain `AB#123` into a link (`rehypeWorkItemRefs`, after `rehype-raw` so raw HTML counts; href `#bd-ab-123`; rehype-sanitize may prefix it `#user-content-`) and renders any link to `/_workitems/edit/<id>` as `WorkItemRef`. `WorkItemPreview` is lazy inside `WorkItemRef`: a static import closes the cycle Markdown → WorkItemRef → WorkItemPreview → detail panel → Markdown, and `PrDetailView`'s import hangs in tests. The card reads through `useWorkItemPeek` (link-store cache, one request per id) only when it opens.
- **Checks card.** `PrRow` passes `checksCard` to `PrRowCore`; the check bar then takes its own click (opens the PR on its Checks tab). Quick Review's CI chip (`QuickReviewPrHeader`) opens the same card; its click shows the walk's Checks panel (from the card it opens the walk first). Size: `CHECKS_CARD_SIZE`. The reason per failed job comes from the CI failure store (`usePrCiFailures`, signals of the job's occurrence); `checks-card-data.ts` is pure. With related CI failures off no log is read, and the card says so.
- **e2e.** ADO reads go through the mocked `ado_fetch` command, not the network: route them there. Mock handlers are serialized into the page, so a handler function can't use variables from the spec. The first spec against a cold dev server can take 20 s+ to open a detail view (lazy chunks compile); run against a warm server before reading a timeout as a bug.

## Work item detail: the ADO layout drives the form

The full view (main window and pop-out), the peek from a pull request and the AB# hover card read one model. Design: `design/work-item-detail/mockups.html`.

- **The layout places every field.** `services/ado/layout.ts` keeps pages, sections, groups and control kinds; `services/ado/form-model.ts` (`buildFormModel`, pure) turns item + layout + field definitions into tabs, main-column long text and rail groups with ADO's labels, with a one-tab fallback without a layout. An `HtmlFieldControl` counts as long text even before field definitions load.
- **Each fact has one home: the header's fact strip.** `HEADER_FIELDS` plus the type's own fact, the first of `TYPE_FACT_FIELDS` the layout has (Severity, Effort, …). Koen chose a rule over a per-type setting; the rail skips these fields.
- **The hover card always shows the description** (`gistText`: Repro Steps for a Bug without one, else the first long-text field), with email clutter removed; the latest update is one line under it, never in its place. Koen's call: the description is what tells you what an item is about.
- **Discussion lives in the Activity tab**; its latest message reaches Latest. Latest uses Dispatch's `latestMessage` over the newest comment, the newest block of the dated log (`dated-log.ts`) and the agent, so a comment on the same day as a note wins.
- **Email clutter only folds** (`services/ado/html-noise.ts`): Show restores the banner and signature, and Edit edits the original HTML.
- **Unknown types and states get ADO's colours.** Known names keep BorgDock's tokens (`WI_TYPES`, `WI_STATES`); others use `/wit/workitemtypes` (`workItemTypes` in the work-items store), else the state category (`typeVisual`, `stateDot`).
- **The peek grows with the window.** Its size lives in `components/shared/review-previews.css`, which is unlayered: unlayered CSS beats every `@layer components` rule, so a size set in `work-item-detail.css` never applies. From 1200 px of body the peek shows the full Details (`DetailsPane`) and every rail group; from 1900 px Activity gets a column beside it.
- **Stories seed the store.** Storybook mocks only `@/services/ado/workitems`, so layout, type and field reads fail there; `Work Items/Redesign` puts `workItemTypeLayouts`, `fieldDefinitions` and `workItemTypes` in the store (`__fixtures__/redesign-data.ts`). A new function in `workitems.ts` needs the mock too.

## Focus: pills, Dispatch tiles, one list

Design and decisions: `design/focus-overview/mockups.html`. Focus is list only since the redesign (the Board, `ui.focusLayout` and its setting are gone; old settings files still load and drop the key).

- **One page scroll.** `.bd-focus-wb` scrolls; the toolbar (`.bd-focus-bar`) and the tabs stick, the tabs at `--bd-focus-bar-h`, which `useBarHeight` keeps at the toolbar's height (the pills wrap). The list is as tall as its rows: never give `.bd-focus-list` its own scroll box again, that is what squeezed it to a few rows under the cards.
- **Anything outside the PR list is a pill** (`components/shared/SignalPill`), not a card above the list: `AiUsageSignal`, `DiskSignal`, `CiFailuresSignal`, `TasksSignal`. A pill renders nothing when there is nothing to say and opens a `RailCard` under itself. Pills, tiles and "N left out" share `components/shared/Flyout` (`placement: 'below'`); `RailFlyout` is the same Flyout placed beside the rail.
- **Dispatch is `DispatchBand`**: a tile per walk state (`walkLanes`, `laneHeadline`), one row that scrolls sideways when tight. A tile opens its items with `rowAction` and `dispatchActions`; Ctrl+click selects the lane's first item in Dispatch.
- **Shared CI failures count per current head** (`sharedFailuresOnMine` in `services/ci-failures/lens.ts`): a group counts only while one of my open PRs' latest failed jobs is in its `prJobIds`. `prNumbers` is every PR the group ever failed on (closed and fixed ones too) and must never drive a count: it made Focus say "124 shared CI failures".
- **Tasks on Focus** are today's note plus tasks tagged `#focus` (`services/notes/focus-tasks.ts`); everything else stays in Notes → Tasks.
- **Later** (snooze until tomorrow) is in the row's right-click menu on Focus, for a PR that needs you (`services/focus-later.ts`, with Undo); a snoozed row keeps Bring back.
- The `.bd-fb-*` board CSS now lives at the end of `dispatch-workbench.css`: Dispatch's board still uses it.

## Pull requests list: views, query, display, board

Tabs (All, Your turn, Mine, Failing, Ready to merge, Stale, saved views), filter chips, Group / Sort / Display, and the PRs as a table, list or board. Rules: `docs/superpowers/specs/2026-11-11-pr-overview.md`; design: `design/pr-overview/mockups.html`.

- **The header is two rows** (`design/pr-head/mockups.html`): the view tabs, then one toolbar. The section's name is in the title bar; `PrList` keeps an `sr-only` `h1`. `.bd-prl-bar__query` (search, chips, Filter) wraps under itself so `.bd-prl-bar__view` (Group, Sort, Display) stays on the first line. `pr-list.css` is imported at the top of `index.css`, so inside `@layer components` its rules come *before* index.css's own: overriding `.bd-wb-head__search` there needs more specificity (`.bd-prl-bar .bd-prl-search`).
- **One pure model.** `services/pr-list/model.ts` `buildPrListModel` turns per-PR facts (`facts.ts`: bucket, next step, review state, size, age) into filtered, sorted, grouped rows and the tab counts. `hooks/usePrListModel.ts` feeds it from the stores; `readPrListModel()` is the same outside React (keyboard navigation). `pr-store` no longer filters or sorts (`filteredPrs` and `sortBy` are gone).
- **The search query is the only filter state.** Chips render its qualifiers (`query.ts`); the Filter menu and chip × rewrite the string (`setTerm`, `removeTerm`). A saved view stores the string, the tab and the display.
- **Display lives in `stores/pr-view-store.ts`**, persisted in `ui-state.json` (`prListDisplay`, `prSavedViews`, `prActiveView`, `prCiSummary`). While a saved view is on screen, display changes are the view's until Update view; `ui-store.prGroupBy` is gone.
- **"Your turn" is `PrFacts.yourTurn`, not `isNeedsYou`**: drafts never, conflicts count, a red PR whose every failure is shared and not its doing does not. `pr-store.counts().needsYou` still uses the old rule; only `.failing` is read.
- **A change waits for its leaving rows to fade (FLIP).** Anything that reads the stores meanwhile (a second change, saving a view) calls `settleChange()` (`services/pr-list/pending-change.ts`) first; without it, Group then Sort dropped the grouping.
- **Rows stay 42 / 32 px.** `PrListRow` puts AB# chips, labels and the shared-failure chip on existing lines; table columns come from `--bd-prl-cols` (`tableTemplate`). Below 760 px of list width the CSS drops the headings and puts the title on its own line (`display: contents` on the text cell).
- The row behaviour (clicks, context menu, trailing action) is `usePrRowBehaviour` in `PrRow.tsx`, shared by the classic row (Focus), table rows and board cards. On a table row the middle is the check bar, which opens the Checks tab: e2e clicks the title (`.bd-wb-row__title`), and Ctrl+click needs `ControlOrMeta` on macOS.
- Stories: `PR/PrList` (`Overview*` use the mockup's data, `__fixtures__/pr-overview-data.ts`).
- **The rail folds to icons** (`ui-store.railCollapsed`, persisted as `railCollapsed`; `[` from any view, or its Collapse button). `MainWindow` sets `data-rail-collapsed` and the grid column goes from 200 to 56 px. The narrow PR layout (≤760 px of list) still needs a narrower window than the 1200 px `minWidth`.

## Changes pushed after my request for changes

A colleague's PR I requested changes on, where the author pushed but never asked me again, moves to Your turn / Needs you ("Changes pushed", next step Re-review, Review button, priority factor `changesPushed`) and adds one Activity entry per request (`pr.changes-pushed`).

- **Standing reviews come from `latestOpinionatedReviews`** (`PullRequest.opinionatedReviews`; REST: `opinionatedReviewsFromRest`). GitHub's `latestReviews` turns my request into COMMENTED as soon as I reply in a thread (checked on real PRs, 2026-12-01).
- **The poll attaches the verdict** (`services/github/changes-pushed.ts`, `PullRequestWithChecks.changesPushed`), once per request and head, at most four per repository and poll, ten minutes back-off after a failure. Everything that decides is pure in `services/changes-pushed.ts`; read the verdict through `changesPushedOf`, which drops it once the head or my review moved (an approval from Quick Review clears it before the next poll).
- **What does not count:** merges (Update branch), bot commits, my own commits, commits made before my request, and a rebase whose diff against the base adds and removes the same lines (two compares from `baseRefOid`). A reviewed commit GitHub no longer has counts as pushed.
- **With merge conflicts or the PR's own red checks it stays the author's move** (`isReReviewDue`); the review column still says Changes pushed.
- The Activity rule keeps the entry while a newer push waits for its check, resolves it when my request goes (I reviewed again) or the PR merges, and treats a baseline from before the rule as already seen, so an upgrade adds no burst.

## Author runs and the E2E report

Right-click a PR → "Review <author>'s PRs, oldest first", or the end card's "Next from <author>": Quick Review over one author's open PRs, oldest first, leaving out conflicts and PRs failing their own checks (`services/author-run.ts` is pure; `author-run-session.ts` reads the stores; `quick-review-store` `startRun`/`fillRun`). The first PR opens at once; the rest fill in once the E2E reports are read.

- **The E2E report is a PR comment** headed `## E2E Test Results` with a `### Failed Tests` table (File / Test / Error), posted by the repository's E2E workflow (`services/e2e/report.ts` parses and judges, `load.ts` reads it). Only comments newer than the failed E2E jobs count (`since`), so a report of an earlier push never judges the new head.
- **Which failed checks the report covers comes from its run**: `**Run:** #N` and the `actions/runs/<id>` link, matched with the jobs' `runNumber`/`runId` (`coveredChecks`). A name with E2E in it (`E2E reproducer advisory`, another workflow) is only a reason to read the report; a failing check it doesn't cover holds the PR like any other.
- **A failed test is the PR's own** when the PR changes its spec or the test carries one of its work items (`@AB<id>`). Untouched tests clear the PR only when the run is complete, smoke passed, and the PR changes no E2E helpers, unless the same test fails on another open PR too (read from up to 12 neighbours).
- **Approve & merge** replaces Approve & auto-merge when the PR is red only from failures that are not its doing (cleared E2E tests, or a shared CI failure group with an outside cause): the approval posts after Undo, then `gh pr merge --admin --match-head-commit <reviewed head>`.
- The phone runs the same rules in Swift (see "iPhone app and server"); it reads the reports only for an author run.
- The walk's tree column is resizable (`hooks/useResizableWidth.ts`, shared with Dispatch's list): until you drag it, CSS keeps its responsive default.

## Quick Review proof: what isn't proof

`services/review-proof.ts` drops a bot's footer between its own markers (`<!-- codesmith:footer -->` … `<!-- /codesmith:footer -->`, any tool name) and linked images at most 40px high (badges and buttons like Blacksmith's "Autofix with [code]smith") before it looks for proof.

## Vitest: a hook that returns a function

`beforeEach(() => someMock.mockReset())` returns the mock, and Vitest runs a function returned from `beforeEach` as that test's teardown. A mock that later rejects then fails the test with its own error after every assertion passed. Give hooks a block body: `beforeEach(() => { someMock.mockReset(); })`. The same goes for `onTestFinished`.

## Vitest on a saturated machine

`Failed to start forks worker … Timeout waiting for worker to respond` with "no tests" is machine load, not a test failure: with other sessions building, jsdom setup alone takes longer than the worker's 60 s start limit. Run one file per invocation with `vitest run --pool=threads --maxWorkers=1 <file>`, and wait for your own cargo or Storybook to finish first. When even that times out, raise `START_TIMEOUT` and `WORKER_START_TIMEOUT` in your own worktree's `node_modules/vitest/dist/chunks/cli-api.*.js` (never committed). `bun install` in a worktree on `D:` took 50 minutes in that state. `App.test.tsx` has a 30 s `beforeAll` that only passes once the load drops.

## Quick Review approvals wait for Undo

Approve (card, walk, composer) moves the deck on at once and posts the review only when its Undo toast runs out (`components/focus/quick-review-approval.ts`, `APPROVAL_UNDO_MS`); GitHub cannot take a review back. A test that expects `submitReview` after an approval must run the toast out first (`sendHeldApproval()` in `QuickReviewOverlay.test.tsx`), and e2e specs `expect.poll` the posted review with a timeout above 5 s. A refused approval brings the PR back with the error (`reopen`). Request changes and Comment still post immediately.

The walk's design reference is `design/quick-review-v2/mockups.html`; the stories `WalkWithProof`, `AllFilesReviewed` and `ReReviewSinceLastReview` render its three frames.

## Dependency updates: Approve without Quick Review

A Dependabot or Renovate PR gets Approve on its row (instead of Review; a ready one keeps Merge), two items at the top of its context menu, and the strip above the PR list opens the bulk sheet. Design and rules: `design/dependency-approve/mockups.html`.

- `services/dependency-updates.ts` is pure: who counts as a bot (`dependabot`/`renovate`, with or without `[bot]`), versions from the title or body (Dependabot's "Updates \`x\` from a to b" lines, Renovate's `` `a` -> `b` `` table), the bump, what blocks an approval and what keeps an update out of Safe.
- `services/dependency-approve.ts` sends: Undo toast (`APPROVAL_UNDO_MS`), then one PR at a time, each re-read first and approved only at the head that was on screen (`commit_id`), auto-merge with the same expected head. "Merge when checks pass" lives in `localStorage` (`borgdock-dependency-merge`). `dependency-updates-store` holds the sheet flag and the pending keys that hide a row's Approve.

## Quick Review reading order: Guide, Folders, Commits

The walk's tree reads a PR in one of three orders (`ReadingOrderSwitch`, `O` cycles them, kept in `localStorage` as `borgdock-quick-review-order`, Guide by default).

- **Guide** is written by the summary agent (Settings → Summaries: provider and model) through `run_headless_prompt`, once per head commit. `stores/review-guide-store.ts` `ensureReviewGuide` runs it and caches it in prcache as tab data `reviewGuide`. `services/review-guide.ts` is pure: the prompt (a patch budget; generated files by name only) and `parseGuide`, which puts every changed file in exactly one chapter and anything the agent left out in "Other changes". A failed run stays failed until Retry (`force`), so a broken CLI is not started on every render. Every reading order asks for it (its breaks show on the card), on its own only while `summaries.autoReviewGuide` is on (Settings → Agents → Summaries, default on); off, a cached guide still shows and otherwise the entry is `idle` with a Write guide button (`force` again). While the guide is written, when it failed or before it is asked for, the tree shows folders.
- **Writing the answer is most of a guide's wait** (measured 2026-11-10: ~7 s CLI startup, ~4 s to the first token, the rest output at ~120 tokens/s; no tool calls at low effort). The prompt numbers the files (`### [3] path`) and the answer names them as `[number, why]`: paths were half the output tokens, and a 114-file guide went from 63 s to 36 s with the same chapters and longer whys. `parseGuide` takes `paths` in the prompt's order and still reads `{path, why}`. Don't add fields the agent must write per file without timing it. In Guide order the next PR in the deck gets its guide while you read the current one (`usePrefetchReviewSnapshot(pr, { guide })`).
- **A simple PR gets no guide unless you click Write guide** (`guideSkipReason`, entry status `skipped`): a dependency bot's PR, only generated or mechanical files, or at most 60 changed lines in the files that need reading. A rule, not a model call: starting the CLI to ask costs more than half a small guide. A test fixture needs more than 60 lines in its `additions` to get a guide.
- **Guides written ahead** (`summaries.backgroundReviewGuides`, off by default): `runtime/review-guide-writer.ts`, main window only, walks every open PR I can review (`needsMyReview()` first, then the rest that is not mine and not a draft) one at a time: guide in prcache → nothing to do; simple by the poll's own totals → `skipped` without reading its files; else `loadReviewSnapshot` (not the cached loader: its three slots belong to the open review) and `ensureReviewGuide(snapshot, { background: true })`. After a failed run it waits ten minutes, so a broken CLI or a spent allowance fails once, not once per PR.
- **The summary agent** (guide, CI compare) runs through `services/summary-agent.ts` `runSummaryAgent`: provider, model, effort and Codex's fast tier from Settings → Agents → Summaries. Rust passes on only efforts the CLI knows. Claude runs with `--restricted --strict-mcp-config --disable-slash-commands --tools Read,Grep,Glob`: `--restricted` alone still connects the account's MCP servers and sends ~25k tokens of tools and skills on every run. Claude starts in an empty temp folder and gets the checkout as `--add-dir` (`claude_args`): started inside a repository the CLI spends seconds on it at boot and again before the request leaves (one-word prompt on a busy machine: 15 s in the checkout, 7 s outside it). `--name` stops a second request that writes the session a title. To see where a run's time goes, pass `--debug-file` and read `turn 1 start` → `[API REQUEST] … source=sdk` → `first byte`. Measured 2026-11-10 at low effort: Sonnet writes the same chapters as Opus in ~20% less API time, Haiku thinks first on a large PR and ends up slower. Codex runs with `--ignore-user-config` and computer use, browser use and apps disabled: with the user's config it loaded every MCP server (~150k tokens of tools, OAuth noise on stderr) and a "read-only" summary used computer use to press keys in another window. Codex reports why it failed on **stdout** (`turn.failed`, `error` events); stderr is only its log. Switching the provider resets the model: Codex refuses `sonnet`.
- **Guide instructions and skipped files** (`summaries.guideInstructions`, `summaries.guideSkip`, `.gitignore`-style patterns via `utils/glob.ts`). A skipped file is in the prompt by name only and the agent is told not to open it: an instruction alone can't take back a patch that is already in the prompt. A cached guide keeps its old settings until Retry.
- **Noise** (`services/review-noise.ts`, pure): a hunk is whitespace only, imports only, or moved (its significant lines found, in order, on the other side of another hunk anywhere in the PR). Only the hunk's own lines must be found, so a block pasted into a new class folds where it was cut, not where it landed. `DiffFileSection`'s `hunkFolds` draws the fold lines; a hunk that holds a draft comment never folds. Mechanical files are muted in the tree and still count toward review progress.
- **Commits**: `useReviewCommits` reads the PR's commits and each commit's files (kept by SHA for the session). Reading a commit is `commitsRead` on the review document, separate from `reviewed`; once every commit is read, the tree offers to mark the files reviewed. A commit's diff takes no line comments.
- **Tests**: mock `getClientForRepo` with one stable object (`vi.hoisted`). A new client per call re-runs `useReviewSince`'s effect forever, and the vitest worker dies of OOM without a failing test to show for it.
- **Stories**: `resetReviewDisplayPreferences` pins the design-frame stories to Folders. `GuideOnCard`, `GuideWriting`, `GuideOnClick`, `GuideWalk`, `NoiseFolded` and `CommitsWalk` show the new parts; the story mock's `getCommitFiles` gets `{ commitSha }`.

## Quick Review: what could break, and the header's chips

The separate regression-risk assessment is gone (4.21): it took a median two minutes, said Unknown on 51 of 52 PRs over 500 lines and never said High. What could break now comes from the review guide's own run, and rules put chips in the header. Design: `design/risk-in-guide/mockups.html`; stories `Focus/Quick review` `BreaksOnCard`, `BreaksWalk`.

- **Breaks are part of the guide** (`ReviewGuide.breaks`, at most three). The agent names a file and quotes one diff line; `pinQuote` finds that line (exact first, then contains; added over unchanged over removed, with or without the `+`/`-` marker). A quote that matches nothing keeps the break, greyed, as "No matching line" (`unmatched`). BorgDock never trusts a line number from the agent. Guides cached before 4.21 have `focus` strings: `cachedGuide` reads them as breaks without a line.
- **The guide runs in every reading order** now, because the card's breaks come from it; only Guide order reads the tree in its chapters. The next PR's guide is prefetched in every order too.
- `ReviewGuide.patches` says how many readable patches the prompt held whole (`guidePatches`, the same budget as the prompt); the card says so beside the breaks.
- **Chips are rules over paths** (`services/review-signals.ts`, pure): Database change, API contract, CI workflow, Deploy config, No tests changed / Tests changed, Tests only / Docs only. Database and contract patterns are per repository (`repos[].reviewSignals`, Settings → Repositories → Review signals); a missing kind uses `DEFAULT_REVIEW_SIGNALS`, an empty list turns it off. Files with their own chip don't ask for tests.
- `run_headless_prompt` has no snapshot files or read audit any more (`agents/sources.rs` is gone): the prompt carries the patches.

## Rendered files in Quick Review: Markdown, HTML, SVG

A changed `.md`, `.html` or `.svg` file opens as the page it is; `E`, or Diff / Rendered in the pane's header, shows its diff (`borgdock-quick-review-rendered`, on by default). A picture without code (PNG, JPEG) is always drawn and has no switch. Design: `design/rendered-files/mockups.html`; stories `Focus/Quick review/Rendered files`.

- **Never serve a pull request's HTML from a Tauri custom protocol.** Tauri counts a registered custom protocol as a local origin (`Webview::is_local_url`), this app has no ACL manifest for its own commands, and on Windows wry adds the IPC script, invoke key included, to every subframe: such a frame could call any command. `src-tauri/src/file_preview.rs` serves the page from `http://127.0.0.1:<port>`, a remote origin Tauri's ACL refuses, into `<iframe sandbox="allow-scripts">` (an opaque origin). `srcdoc`, `blob:` and `data:` frames inherit the app's CSP, so their scripts never run in a packaged build. Checked on 2026-11-18 in a build with the production CSP (WebView2 157): the frame does get `__TAURI_INTERNALS__.invoke`, and a command it invokes never runs (its fetch to `ipc.localhost` dies on the page's `connect-src`, the postMessage fallback reaches nothing); storage, the parent window, top navigation, popups, other origins and a self-navigation to another local port are all refused.
- **To run a second BorgDock beside the installed one** (the single-instance guard goes by identifier): `bunx tauri build --debug --no-bundle --config <file with another "identifier">`, start the exe with `BORGDOCK_DATA_DIR` set to an empty folder, and add `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>` to drive it with Playwright's `connectOverCDP`. An empty profile polls nothing and starts no agent, and its keychain entries are scoped to the profile (`app_data::credential_service`). With `BORGDOCK_DATA_DIR` set it also leaves alone what exists once per user: the "Run at startup" entry and the GNOME shortcuts (`app_data::may_change_desktop_integration`; the log then says `[autostart] failed to sync: plugin autostart not found`). Until 2026-12-28 a test copy's empty settings deleted the installed app's autostart entry and overwrote its shortcuts, so a build from before that needs `HOME` set to an empty folder too. Anything new that writes outside the data folder asks the same function first. Its windows open on the user's screen, though: say so before you start it, and stop it when you are done. It shows the setup wizard, and once that is completed (the `gh` CLI needs no stored token) it is a second BorgDock polling the real repositories: on 2026-11-24 that was four minutes after launch.
- **The preview ports are a fixed list** (`PREVIEW_PORTS`), and `frame-src` in `tauri.conf.json` names each one; a Rust test keeps them equal. With a wildcard port a page could navigate its own frame to another local server.
- **The page gets a bridge script** (`services/file-preview.ts` `withPreviewBridge`): it reports its width and scroll position, takes scroll orders (J/K, the two sides of Side by side) and keeps a click on a link to another page from replacing this one. Read whatever it posts with `readPreviewReport`; never act on a key or a command from the frame. A click inside the frame takes the keyboard until the pointer leaves it.
- **Markdown marks come from a remark plugin** (`services/rendered-file.ts` `remarkChangeMarks`), on the markdown tree, where every node still has its source lines. It wraps a touched top-level block in a `div` with data attributes; `Markdown`'s `dataAttributes` lets them through the sanitizer and `RenderedMarkdown`'s `div` renderer draws them. A page can write those attributes itself, so a comment needs a line the diff added (`patch.added`).
- **Removed text is an edit only when a new block reads like it** (`planChanges`, `REWRITE_LIKENESS`); otherwise it gets a marker where it stood. Without that, a section replaced by another showed as "changed" with the old text gone.
- **`.markdown-body` rules for a rendered file start with `div.`**: `.qr-overlay .markdown-body :is(h1, h2)` has the same specificity and comes later.
- Storybook and e2e have no preview server: outside Tauri `publishPreview` makes a blob, and `mock-tauri.ts` answers `file_preview_publish` with one.

## Plans: read beside the diff, or in windows of their own

A pull request description that links to a plan (`## Plan: *title*` with `…/plan-documents/<slug>`, `.md`, `.pdf` links) gets a Plan tab in Quick Review's context panel (`5`, the header's Plan chip) and Pop out. Design: `design/plan-reader/mockups.html` (A was chosen, plus pop-outs); stories `Plan/PlanReader`, `Focus/Quick review/Plan`.

- **The links are behind a sign-in, so BorgDock reads them with the `vera` command** (`src-tauri/src/plans.rs`, `plan_read`): `vera plan read <slug> --format md|html`. A link only counts when its origin is the hub `vera whoami --no-remote` names (without the flag it also asks GitHub and Azure DevOps who you are: 14 s once); the address from a description never goes to `vera` (`--hub` would send the sign-in to whoever wrote the link). The hub's address appears nowhere in this public repository.
- **One `vera` at a time.** Several at once make some answer 78 (signed out) while the sign-in is fine. 66 is not found, 78 signed out; the reason is JSON on stderr, sometimes after a GLib warning.
- `services/plans/links.ts` (`planLinksOf`) finds the plans. The PDF link opens in the browser like any other link.
- **The HTML page runs in the same sandboxed preview frame as rendered files** (`components/shared/PreviewFrame`). A link to another page would replace the plan in the frame and the CSP leaves that blank, so the bridge script stops the click; the Markdown view opens links.
- **A plan's tables are full of whole paths and test names, in code and in plain text.** One that cannot break sets its column's width, and the last column falls outside the panel. `rehypeBreakableWords` gives long words `<wbr>`s after separators and at capitals; a table that is still too wide scrolls by itself (`components/shared/wide-tables`, shared with PR comments). Try a layout change on a real plan: made-up ones have short words.
- A plan window is labelled `plan-<hash>` per plan and version (`open_plan_window`): any number side by side, and opening the same plan again brings its window to the front. They share one saved size and position (`window_geometry`).
- The diff's header follows the diff's own width (`@container qr-pane`), not the window's: with the plan open it is narrow in a wide window.

## Quick Review walk: comment before the last file, proof key

The walk's footer offers the overall comment, Request changes (`R`), Comment (`C`), and Approve from the first file. Settings → Appearance → Quick Review can require marking every non-generated file before approving. `I` opens the first proof on the card and in the walk: a screenshot in the viewer, a recording in the browser (`firstProofMedia`). A recording is a `<video>`, a link to a video file, or a GitHub upload on a line of its own (`proofRecordings`); an uploaded image is written `![…](…)`.

## Quick Review context panel: width, Checks, Comments

- **The panel's left edge resizes it** (`.qr-side-divider`, `useResizableWidth` with `edge: 'start'`, kept as `borgdock-quick-review-side-width`). The file list's reserve follows the panel's width, so the diff keeps `PANE_MIN_WIDTH`.
- **Two checks components.** The walk's Checks tab is `QuickReviewChecks`: every check of the head commit by workflow, each job a bar on one clock (`quick-review-checks-model.ts` is pure). The deck card keeps the compact `QuickReviewChecksSummary`. The tab reads `getCheckSummaryForRef` itself (`useWalkChecks`) when it opens and when the poll's counts move, plus `getRunJobs` (steps, queue time) for workflow runs that still run, every 20 s while one does. The clock's width comes from container queries on `.qr-ci`, so widening the panel widens the bars.
- **Failure reasons reuse the hover card** (`FailureDetail`, `FailureActions` in `ChecksHoverCard.tsx`). A failure's `file:line` opens the file in the walk only when `prFileFor` finds exactly one PR file ending in that path.
- **Comment kinds** come from `services/comment-authors.ts`: the Settings lists (`commentAuthors.agents`, `.bots`; Settings → Agents → Comment authors) win over GitHub's marks, then `github-actions`, then any `[bot]`/`-bot` account. The chips are multi-select (none selected = everyone) and, with the sort, live in `localStorage` (`borgdock-quick-review-comment-kinds`, `-comment-sort`). Right-click a comment to move its author: `ContextMenu` from `components/shared/Menu`, which writes the same setting.
- **Stories**: `Focus/Quick review` `ChecksTabWide`, `ChecksTabNarrow`, `CommentsByKind`, `CommentsByFile`. The checks mock answers `getCheckSummaryForRef` with `githubResponses.getCheckRunsForRef`; jobs reads go through `getRepositoryObject(path)`.

## Self-Improvement

Whenever you learn something new that is important to remember, run into the same issue twice, or encounter an issue that might happen again — update this CLAUDE.md so the next session avoids the same pitfalls.
