# BorgDock — Complete Feature List

A catalog of every feature in BorgDock, the developer desktop app for keeping on top of GitHub pull requests, Azure DevOps work items, the coding agents working on them, notes, worktrees, and SQL Server — from one window, a tray flyout, and a set of hotkey tool windows. Built with Tauri 2 + React 19 + TypeScript + Rust.

Current as of **4.22.0** (2026-12-02). `/CHANGELOG.md` records what changed per release; this file describes what exists now. Settings that are stored but not yet wired up, and known defects, are listed under [Known gaps](#known-gaps) rather than as features.

---

## 1. Main Window & Tray

### Main Window
- Regular resizable window (default 1400×900, minimum 1200×720) with a custom title bar
- **Rail** on the left:
  - BorgDock logo and name
  - Sections **Focus**, **Dispatch**, **Pull requests**, **Work items**, **Notes** (keys `1`–`5`), with a sliding highlight on the active one
  - Counts: Pull requests always (red when any PR is failing); Focus, Dispatch (the items waiting on you) and Work items when above zero
  - Foot, top to bottom: **Limits left** (what is left of each Claude and Codex account on this machine, with GitHub's API quota last and only when it runs low; opens the AI usage card, see §19), **Machines** (free disk space per machine, amber or red before a disk fills; opens a card with prunable worktrees and cache cleanup), "Syncing…" / "Synced 12 s ago", and a bar of icon buttons: **Settings** in the corner, **Open window**, **Recent** (a bell counting what needs you now; opens the Recent card, see §8) and **Collapse**
  - Last section remembered (default Focus)
  - Folds to icons (`[`, or **Collapse**): counts become badges (99+ above 99), names show on hover, each account becomes a ring of what is left; remembered across launches
- Title bar: the section name, or "Pull request" / "Work item" when a detail view is open; the update chip when an update needs something, status dot (red when any PR is failing), Refresh, min/max/close
- Status bar per view:

  | View | Left | Right |
  |---|---|---|
  | Focus | focus computed · weights from settings | `R` Quick Review · `Ctrl+R` refresh |
  | Dispatch | your work in Azure DevOps and its T3 threads | `J K` move · `Enter` open · `A` act · `S` start · `M` move state · `O` open in T3 |
  | Pull requests | synced time · rate for the tightest account and pool | `/` search · `R` refresh · `Ctrl+F7` worktrees · `Ctrl+F8` quick note · `Ctrl+F9` ADO |
  | Work items | `ado: org/project` | `/` search · `R` refresh · `J K` move · `Enter` open |
  | Notes | markdown notes, linked to your pull requests, items and threads | `Ctrl+O` open · `Ctrl+Shift+F` search · `Ctrl+Enter` tick task · `Ctrl+F8` quick note |
  | PR / work item detail | `owner/repo #n` / `work item AB#id` | `Esc` back · `Alt+←` back |

- **Open window** launcher (in the rail's bar, and in the flyout): Worktrees, Quick note, Work items, SQL (with their hotkeys), What's new; the flyout's adds Settings
- Closing hides to tray (tool windows hide too and reopen fast); single-instance (a second launch focuses the existing window)
- Window size and position restored per window, DPI-safe across mixed-DPI monitors, only onto connected displays
- Start minimized to tray and run at startup

### Full-Screen Detail & Back
- Clicking a PR or work item row (or `Enter`) opens it full screen over the list
- Opening a PR switches to Pull requests, except from Focus, which stays put so Back returns there; opening another PR replaces the view instead of stacking
- Back button, `Esc` (no text field focused, no dialog, menu or Quick Review open), `Alt+←` or the mouse back button return to the list
- The list stays mounted while hidden, so scroll position and selection survive the round trip; focus returns to where it was
- The row's title and avatar morph into the header (View Transitions); clicking a rail section from a detail view goes straight to that list
- **Open in window**: Ctrl/Cmd+click, middle-click or `Ctrl+Enter` on a PR row or Focus card, the header button, or the context menu open the PR in a separate window. Work items open in place only (the work item palette still opens pop-outs).

### Toasts
- In-window toasts at the bottom right of the main window: tone stripe, optional action, Dismiss
- Default 5 s; at most 3 shown, plain toasts hidden first so an Undo stays reachable
- Undo for queued merges (`M` in Focus, 3 s) and snoozes (Later in a Focus row's right-click menu)
- Errors such as "Failed to merge PR #n: …" and "Review not submitted: …"

### System Tray
- Tray icon drawn at runtime: a flat square in the worst state's colour (failing red, pending amber, passing green) with the open-PR count in dark ink under a small BorgDock mark (`99+` above 99)
- With nothing to count, or while loading, the BorgDock mark on indigo; the icon pulses while loading
- T3 sessions waiting for input add to the count and force the pending colour
- Tooltip: "BorgDock — N open PRs · X failing · Y pending · Z T3 sessions waiting"
- Left-click shows/focuses the main window (hides it if already in front)
- Right-click menu: **Show flyout**, **Show BorgDock**, **Settings**, **What's new…**, **Quit**

### Tray Flyout
- Borderless always-on-top panel anchored near the tray, toggled by its own global hotkey (default Ctrl+Win+Shift+F) or the tray menu; closes on click-outside or focus loss
- Header: logo, open count, Refresh, **Open window** launcher, open main window, Settings
- Summary strip with failing / running / passing counts and a **Focus N** shortcut
- **Activity that needs you** from the journal (see §8)
- **Agents that need you**: up to three Dispatch items above the pull requests, each with why it waits; clicking one opens it in Dispatch
- Compact PR rows (avatar, title, check bar, review chip, number) with **Review** or **Merge** and **More actions**; `j`/`k` navigation
- Clicking a PR brings the main window to the front and opens the PR there
- Row context menu: Review, Open in GitHub, Open pull request, copy branch / URL / errors for Claude, checkout, open T3 thread, rerun failed checks, merge, fix / monitor with the default agent
- Skeleton ("Loading pull requests…") while data is still loading
- Hosts BorgDock's notification toasts (see §8)

---

## 2. Pull Request List

### Views, Filters & Layout
Design: `design/pr-overview/mockups.html`; rules: `docs/superpowers/specs/2026-11-11-pr-overview.md`.
- View tabs with counts: **Queue** (your review queue, see below), **All**, **Your turn**, **Mine**, **Failing**, **Ready to merge**, **Stale**, then your saved views and **+ View**
  - Your turn: a review requested from you or your team, or your own PR that fails (not when every failure is a shared one that is not its doing), has conflicts, changes requested or comments to answer; never a draft
- Search ("Search, or author:me is:failing repo:…") takes free text (title, author, head branch, owner/repo, labels, number) and qualifiers: `is:` (yourturn, mine, failing, running, passing, ready, draft, conflicts, stale, shared, automerge), `status:`, `author:` (`me`), `review:` (me, changes, commented, others, approved, none), `reviewer:`, `checks:`, `waiting:` (you, author, reviewers, ci), `repo:`, `label:`, `base:`, `ab:`, `age:` / `updated:` (`>7d`, `<12h`), `size:` (`<100` or xs–xl); commas for any of, `-` to exclude, quotes for spaces; Enter applies at once, `Esc` clears
- When nothing in the list matches, the search asks GitHub: words or a PR number search the repositories you track (open, merged and closed), and a pasted PR link also opens a PR from a repository you haven't added, when your GitHub account can read it; results list under **On GitHub**, ready to open like any other row
- Qualifiers show as chips ("Author is sam"); × removes one, a click changes its values, **Clear** removes them all
- **+ Filter**: pick a field (Repository, Author, Requested reviewer, Review state, Checks, Waiting on, Status, Label, Base branch, Work item, Age, Size, State), then values with counts; "is any of" / "is none of"
- **Saved views**: **+ View** names the current tab, query and display; its tab shows its count, a dot while the list differs from it, and a menu (save changes, discard, rename, delete); **Update view** / **Discard** in the view bar
- **Group** button: Status (Your turn, Failing, Waiting for review, Ready to merge, Draft), Author, Repository, Review state, Waiting on, Work item (AB#), Label, Base branch, Age, Size, or no grouping
- **Sort** button: Priority (your turn first, then ready, failing, waiting, draft), Last updated, Created, Title, Size; picking the current order again reverses it
- **Display** menu: layout (**List**, **Table**, **Board**), grouping and a second level (**Then by**), ordering and direction, switches (pin Your turn above other groups, collapse groups with nothing for you, show empty groups, compact rows, shared CI failures summary), **Failures** (Show all, Keep unrelated failures, which hides failing PRs except those failing only from base-branch, infrastructure or flaky causes, or Hide all failing), table columns (Checks, Reviews, Next step, Size, Updated, Created, Repository, Author, Number), **Reset to default**; remembered across launches
- Group headings: the mix of the group as a bar, counts in words ("3 your turn · 2 failing"), what puts a PR in it, its lines added and removed; click to fold, `E` folds every group on screen; with a pinned Your turn group, the oldest request's wait badge (`<1h`, `5h`, `2d`)
- **Shared CI failures** as one line ("3 shared CI failures block 6 PRs", the worst one named): open it for each failure's cause, owner and actions; × hides it (Display menu brings it back); a failure picked from a row shows in full regardless
- **Dependency updates** (Dependabot, Renovate) as one line beside it with **Approve N…**: a sheet lists each update with its versions and the size of the jump, pre-ticks patch and minor updates with healthy checks, approves the picked ones after an Undo toast (only at the head commit shown) and can enable merge when checks pass
- This session's review progress (approved, reviewed) beside the view tabs
- **Review load** group (a reviewer row filters to `reviewer:<login>`) and **Recently closed** group (virtualized above 50 rows) in list and table
- Narrow window (the docked sidebar): no column headings; title on its own line, checks and next step beside the meta line

### Review Queue
Design: `design/review-queue/mockups.html`.
- Pick the PRs you want to review and the order: the circle at the start of a row (shows on hover), `Q` on the selected row, the context menu, the check on a board card or **Add to queue** on the PR's page; Shift-click a circle adds every row in between
- A queued PR keeps its place in every list, faded, with a grey check (an × on hover takes it out) and "in your queue" on its meta line; hover, selection or keyboard focus bring it back to full strength
- **Queue** tab: the queue in your order with plain order numbers; drag a row or `Alt+↑`/`Alt+↓` to reorder, × takes one out, "N new commits since you queued it", search the queue, **Clear queue**
- A PR you submit a review on (approve, comment or request changes) moves to **Reviewed** with its verdict until **Clear**; a merged or closed PR leaves with one line saying so (**Dismiss**)
- **Review queue N** / **Review N in this order** runs Quick Review over the queue in that order
- On a queued PR's page: "2 of 4 in your queue" with previous and next, `Shift+J` / `Shift+K`; also in the pop-out's title bar
- Saved in `ui-state.json` and kept across restarts; not synced to the phone

### PR Row (table and list)
- The review queue's circle in the gutter, then the status mark (Your turn, Failing, Waiting, Ready, Draft, Closed), title with its conventional-commit scope muted, `AB#` items as chips with the work item hover card, up to two labels; meta line "shop-web #6398 · sam · opened 2 d ago · stale" without what the grouping already says
- Columns: **Checks** (bar and count; hover card; a shared failure as a "shared ×4" / "not this PR" chip that opens the PRs it fails), **Reviews** (reviewer avatars ringed by verdict, "Awaiting you", "Changes requested", "Approved"), **Next step** (who acts and what: Your review, Fix checks, Resolve conflicts, Reply to comments, Address changes · author, Blocked by shared CI, Checks running, Merge, Review · maria, Needs a reviewer), **Size** (XS–XL, +/−), **Updated** (amber when stale); sortable headings for title, size, created and updated
- Density (Settings → Appearance or Display → Compact rows): **Comfortable** 42 px rows with a meta line, **Compact** 32 px title-only rows
- One trailing action on hover, keyboard focus and selection: **Review** (opens Quick Review), **Approve** (dependency update) or **Merge** (Merging → Merged)
- Click, `Enter` or `Space` opens the PR full screen; Ctrl/Cmd+click, middle-click or `Ctrl+Enter` opens the pop-out window; the check bar opens the Checks tab

### Board
- One column per group of the chosen grouping (Status by default), cards in the list's order: status mark, two-line title with the review queue's check, author, repository, number, age, check bar, next step and the row's action on hover
- `J`/`K` walk the cards column by column; the same clicks and context menu as rows

### Context Menu
Also on Focus rows and board cards.
- Add to review queue / Remove from review queue
- Dependency updates first: Approve, Approve all dependency updates…
- Walk through this PR (your own, or any merged or closed PR), Review <author>'s PRs, oldest first (others')
- Open in GitHub, Open in window
- Copy branch name, Copy PR URL, Copy errors for Claude, Copy monitor prompt, Copy fix prompt
- Checkout branch, Open a new thread in T3
- Mark as ready / Mark as draft (confirmed)
- Rerun failed checks, Fix / Monitor with the default agent (Claude Code, Codex, or a T3 thread)
- Merge, Bypass merge (admin, confirmed), Close PR (confirmed)
- Items are disabled when they can't apply (no failing checks, no worktree path, PR not mergeable)

### Rerun Failed Checks
- From the context menu and the detail view
- Reads the head commit's failed check runs (failure, timed out, startup failure); reruns the failed jobs of each GitHub Actions workflow run once, and re-requests each other app's check suite once
- "No failed checks to re-run" when nothing failed

### Related CI Failures
- Reads the tail of each failed job's log (Rust side; raw logs never reach the webview), extracts the failing test or error, and groups the same failure across PRs and the default branch
- Each group: the failure, its likely cause (flaky test, CI runners, a break on the base branch), how many PRs it blocks, who owns it, when it was first and last seen
- **Related failures** card in a PR's Checks tab: **Claim** (renew, release), **Investigate…** (a T3 thread or a terminal agent, with the evidence from every affected PR), **Rerun affected…** or **Update affected…** (merges the default branch into every blocked PR once the fix is there), **Show N PRs**; a group can be marked resolved, merged with another or split
- Failures on the default branch name the merge that broke it ("Broke after #123 by alice") and offer a message to its author or a draft revert; "Passing on main again" once it recovers
- A PR that is red only from a shared failure says "not this PR" and keeps its Review button
- Settings → GitHub → Related CI failures: collect evidence, include the default branch, suggest matches across repositories, evidence reads per day, log tail, log read timeout, history kept, owner check-in, notify at; Settings → Maintenance clears the history

### Review SLA
- Tiers: fresh (<4h), aging (4–24h), stale (>24h) — drive the Needs you wait badge, Focus scoring, and nudges

---

## 3. Focus & Quick Review

### Focus
- One page that scrolls, with the toolbar and the tabs staying put
- Toolbar: one pill per thing outside the PR list that wants you, each shown only when it has something to say and opening a card under itself:
  - **AI limits**: an account that ran out, when it is back, the threads that stopped on it and which account still has room
  - **Low disk**: a machine running out of space, until it recovers
  - **Shared CI failures** on your pull requests
  - **Tasks**: today's note and tasks tagged `#focus`
- Then a **Merged today** tally and **Start Quick Review** (everything waiting on your review, or all of Focus if nothing is)
- **Dispatch** tiles: one per ADO state; a tile opens its items with their actions
- **N left out**: the open PRs Focus leaves out, with reasons and counts
- Contents: every PR with a priority score above zero (others' drafts get none), plus any Needs you PR that scored zero
- Buckets, assigned in order: **Stale** (no update in the "Stale after" setting's days), **Needs you** (snoozed PRs go to waiting), **Ready to merge**, **Waiting on others**
- Tabs per bucket and **Everything**; rows are comfortable PR rows whose meta line reads "repo · reason"
- Reason sentences, e.g. "mira asked for your review 2 d ago.", "Your PR, 2 checks failing.", "Approved and all N checks passed.", "No update in N days.", "Snoozed until tomorrow."
- **Later** (a row's right-click menu, for a PR that needs you) snoozes until midnight ("#N snoozed until tomorrow", Undo); snoozes persist; **Bring back** on snoozed rows
- Keys: `R` Quick Review for the selected PR, `M` merge (ready PRs only, squash, after a 3 s Undo toast), `Shift+R` Quick Review over everything waiting on you (any section), `O` open on GitHub, `Q` put the selected PR in your review queue

### Priority Factors
| Signal | Points |
|---|---|
| Your PR is ready to merge | 45 |
| Your PR's build is failing | 20 |
| Changes requested on your PR | 15 |
| Your PR is unreviewed | 10 after 8h, 15 after 24h |
| Unanswered comments on your PR | 12 |
| Your PR is stale (>24h) with an open problem | +10 |
| Review requested from you / your team | 15 |
| Review aging / overdue | +7 / +8 |
| Updated since your last review | 8 |
| General staleness | 2–10 |
| Someone else's build failing | 5 |

Ties break on oldest update, then smallest PR. The weights are fixed in code.

### Quick Review
- Opens from a row's Review, the board, the detail view, the tray flyout, `R`, `Shift+R` or Start Quick Review; your own PR opens as a **walk-through** (Walk through in the detail bar or context menu): same guide, what could break, tree and diff, files marked read, **Done** posts nothing, line notes can be posted as one comment; merged and closed PRs offer Walk through too, the same way
- **Queue run**: **Review N in this order** on the Queue tab walks your review queue in your order; Review later keeps a PR in its place, and the end card offers **Review the N left** and **Open the Queue tab**
- Card deck: the current PR on top with the next two behind; title bar "Quick review", "PR i / n" with progress, **Previous PR**, maximize / restore the BorgDock window, Close
- PR header: title and labels in their GitHub colours, author, repository and branch, with CI, conflicts and the work item as chips; hovering the CI chip opens the checks card (what failed and why, what runs, what passed; rerun or fix from it), clicking it opens the Checks panel
- PR card: description with its screenshots (Show more), file and commit counts, +/−, review chip, files by folder, check bar, proof from the description, the E2E verdict
- **Before you approve**, first on the card: what needs a look, worst on top (a required check that never ran on the head, failing or running checks, conflicts or the PR it is stacked on, open threads, proof, linked work items), each with a button to the answer; below it the walk's panel with a **Files** tab (folders and review progress), `1`–`5` switch tabs
- **What could break**: up to three things from the review guide's run, each pinned to the diff line it quotes (greyed "No matching line" when the quote matches nothing), on the card and in the walk
- Header chips from path rules: Database change, API contract, CI workflow, Deploy config, No tests changed / Tests changed, Tests only / Docs only; database and contract paths per repository (Settings → Repositories → Review signals)
- **Review guide**: the summary agent groups the changed files into chapters with a note per file, once per head commit and cached; skipped for small changes, dependency updates and generated-only PRs (**Write guide** asks anyway); the next PR's guide is written while you read the current one, and **Write review guides ahead** writes guides for every PR you can review in the background (Settings → Agents → Summaries: provider, model, effort, Codex fast mode, guide instructions, files the guide skips)
- Card buttons: **Review later**, **Review files** (or Continue reviewing / Review files again), **Write review**, **Approve** / **Approve & auto-merge**; card keys `→` approve, `←` review later, `Enter` review files, `W` write review, `Z` undo approval, `Esc` close
- **Approve** is available while files are still unread; Settings → Appearance → Quick Review → **Require file review before approving** locks it until every non-generated file is marked ("Approve · N left")
- File walk:
  - Reading orders **Guide** (default), **Folders** and **Commits**, cycled with `O`; Commits walks the commits in order, tracks which you read and offers to mark their files reviewed
  - Tree marks reviewed files, drafts, what could break and each file's open threads; mechanical files muted; resizable, width remembered
  - **Search** above the tree (`/` or `Ctrl+F`): filters the files by name and folder and lists the lines that contain the text, in the diff and in the unchanged rest of each changed file; matches are marked in the code, `Enter` / `Shift+Enter` step through them, a line outside the diff opens in **Full file**, `Esc` ends the search; generated files are searched by name and diff only
  - Folds whitespace-only, import-only and moved hunks
  - **Re-review**: back at a PR you reviewed, only files changed since your review (`S` shows all)
  - Image files as Before / After with zoom and pan; Markdown, HTML and SVG render as the page (`E` switches to the diff), with change marks and comments on changed text in Markdown, and before / after side by side for HTML
  - Context panel beside the diff: Proof, Checks, Work items, Comments (`1`–`4`, `]` folds it); its left edge resizes it
  - **Plan beside the diff**: when the description links to a plan (`## Plan:` with HTML and Markdown links), a **Plan** chip on the card and in the header, or `5`, opens it in the context panel, as Markdown or as its own HTML page, read with your `vera` sign-in; **Expand** gives it the diff's space, **Pop out** opens it in a window of its own (as many plans at once as you like), and it keeps your place
  - **More of the file**: open 20 lines or all hidden lines above, between and below the changes, or the **Full file** (`f`)
  - Review threads under the lines they are about, in Unified and Split view: open threads in full, resolved ones folded to one line, comments on code that has since changed in a strip above the file; reply, resolve or open on GitHub; `T` / `Shift+T` next and previous open thread, across files
  - **Skip generated** (lockfiles, `*.generated.*`, `*.g.*`, `generated/`, snapshots, minified files, source maps, root `dist/` / `obj/`), **Previous**, **Next file**, **Mark reviewed & next**
  - Footer decision bar from the first file: overall comment, **Request changes** (`R`), **Comment** (`C`), **Approve** (`A`, or `Enter` once every file is reviewed), **Approve & auto-merge** when auto-merge is off, **Approve & merge** when the PR is red only from failures that are not its doing (admin merge pinned to the reviewed head)
  - Keys: `v` mark reviewed and next, `n`/`p` next / previous file, `j`/`k` scroll, `h`/`l` scroll sideways, `w` wrap lines, `i` first proof, `d` description, `/` search, `Esc` back to the card
- Approvals post after a few seconds' Undo toast ("Approving…", `Z` takes it back); Request changes and Comment post at once
- **Author run**: "Review <author>'s PRs, oldest first" (context menu) or **Next from <author>** at the end: that author's open PRs, oldest first, leaving out conflicts and PRs failing their own checks, with the reasons at the end
- **E2E verdict**: reads the repository's E2E report comment and says per failed test whether the PR caused it (a spec it changed, a test tagged with its work item) or not (the same test fails on other PRs too)
- Next-PR suggestions skip changes requested and conflicts and put passing checks first
- **Inline comment drafts** beside diff lines — save, edit, delete; drafts on changed code are flagged outdated and can be re-anchored with "Choose new line"
- **Write review** ("Your review"): Approve / Comment / Request changes with an overall comment (required for Request changes); posts as a single GitHub review
- Drafts, reviewed files, and position persisted per account and PR ("Drafts saved on this device"); reconciled against file fingerprints with "New changes are available." and **Reload files**
- Comments tab: replies kept with the comment they answer, each thread's file, line, code and state (open, resolved, outdated); **All**, **On code**, **General**; filter by **Humans**, **Agents**, **Bots**, **Actions** (combinable; Settings → Agents → Comment authors, or right-click a comment to move its author); sort newest, oldest or by file; click a thread's place to jump to it in the diff; screenshots render inline and open full size
- Checks tab: every job of the head commit by workflow on one timeline; why a failed job failed (test, error, expected and actual, file); a running job's step; jobs waiting for a runner; the required checks a blocked merge waits for
- Session summary ("Review complete", or "Walk-through complete") with approved / commented / skipped counts

---

## 4. Pull Request Detail

The same detail opens full screen in the main window (default) or in a pop-out window (Ctrl+click, **Open in window**).

### Header
- **Full screen**: Back, `owner/repo #n`, **Open in window**, avatar and title, "author wants to merge head into base +a −d, N files", and a readiness sentence ("Ready to merge: approved, all checks passed", "Not ready: 2 checks failing and merge conflicts with main", "Waiting: N checks still running", "Waiting for review", …)
- **Pop-out window** (appears in taskbar / Alt+Tab, one window per PR): readiness ring; Merged / Closed / Mergeable / Conflicts / Draft / review-state pills; passed and running counts; branch, age, +/−, file / commit / comment counts; a checks strip that jumps to the Checks tab

### Action Bar
- **Full screen**:
  - Primary action: **Rerun failed** when checks are red, else **Merge** when ready (repo's merge method), else **Review** when your review is requested, else **Checkout** for your own PR, else **Open in GitHub**
  - **Walk through** on your own PR and on merged or closed PRs (Quick Review without posting)
  - **Add to queue** / **In your queue · N** (`Q`); a queued PR's page shows "2 of 4 in your queue" with previous and next (`Shift+K` / `Shift+J`)
  - **Fix** (labelled for the default agent) when checks fail; **Checkout**, **Open in T3**, **Open in GitHub**; **Resolve conflicts** when conflicting
  - **More actions** menu with the row context menu's items
  - Keys: `R` rerun failed checks and `F` fix (both when checks fail), `J`/`K` switch tabs
- **Pop-out window**: **Merge** (squash) when ready, otherwise **Review**; Open in Browser, Copy Branch, Checkout, Open in T3; Mark Ready / Mark Draft; Resolve Conflicts when conflicting; Bypass Merge and Close PR (both confirmed)

### Checkout Panel
- Detects a worktree that already has the branch ("Already checked out") and goes straight to launch actions
- Otherwise pick an existing worktree (favorites, favorites-only toggle) or create a new one with an editable name and path preview; main worktree hidden behind "show main worktree (unsafe)"
- Shows the planned git commands while running and the step log afterwards
- Launch buttons: Explorer, Terminal, Claude, VSCode, T3

### Tabs
Full screen: Overview, Checks, Files, Commits, Discussion, Notes. Pop-out: Overview, Commits, Files, Checks, Discussion, Notes. Tabs show counts.
- **Overview**
  - Merged / Closed state card ("Merged 3h ago")
  - Description with its screenshots, clamped with Show more (links open in the OS browser)
  - Linked work items (`AB#` hover card, click for the peek) and T3 session chips (refreshed with Dispatch's T3 poll); click a chip to open that thread in T3
  - **Merge Readiness** checklist (checks passed, approved, no conflicts, not draft) with a score
  - **Summarize with AI** — headless Claude or Codex, cached per head commit, with Regenerate
- **Checks**
  - **Related failures** card when a failed check matches other PRs or the default branch (see §5)
  - Full screen: "Checks — X of Y passed in N suites", grouped by suite (failing suites open), **Rerun** per failing suite, **Fix** per failed check, and a **First failure** excerpt parsed from the job log
  - Pop-out: progress bar with passed / failed / in-progress / skipped / cancelled counts, pinned "In progress" group, failures first with durations, per-check **Fix**, click a check to open it on GitHub
- **Files**
  - File tree with "Filter files...", Flat list / Grouped view (source first, tests last); visibility remembered
  - Unified / split diff (`Ctrl+Shift+M`, remembered)
  - Expand / collapse all; filter all / added / modified / deleted; per-commit view
  - Per file: previous / next hunk (`p` / `n`), copy path, open on GitHub; `[` / `]` jump between files
  - Review threads inline under the diff lines they refer to
  - Review composer in the diff toolbar
  - Large-PR warning above 300 files
- **Commits** — short SHA, first line of the message, author, relative date
- **Discussion**
  - Single chronological timeline of reviews, comments, and code threads
  - Filter chips: All / Reviews / Comments / On code, Show / Hide resolved
  - Composer for plain comments or reviews (Approve / Comment only / Request changes)
  - Code threads support resolve / unresolve and **View in Files** (scrolls to and highlights the line)
- **Notes** — the notes that mention the PR, with the mentioning lines, and **New note about this**

### Merge Celebration
- A merge made in BorgDock shows a gold "🎉 PR #N merged!" toast with View on GitHub and the optional tada sound; merges found by polling (yours and other people's) pop up as the same gold toast from the activity journal, never twice for one merge

---

## 5. Coding Agents & T3 Code

### Agent Actions
- Default provider: **Claude Code**, **Codex** or **T3 Code**, with configurable binary paths, not-found warnings, and Codex model; labels follow the provider ("Fix with Codex", "Start thread in T3")
- **Fix** — writes a prompt with the failing checks, CI failure evidence (log excerpts, shared failure groups), the repo's custom prompt template and your notes about the PR, then instructs the agent to commit, push, and watch CI (up to 5 cycles)
- **Monitor** — launches the agent to watch the PR's checks and fix regressions
- **Resolve Conflicts** — merge-base-and-push prompt in the PR's worktree
- With Claude Code or Codex, the agent runs in a new Windows Terminal tab in a worktree for the PR branch (reused, or created with a shallow fetch); with T3 Code, the prompt goes to the **Open in T3** dialog and starts a thread there
- **Launch guard**: before Fix or any Open in T3, BorgDock checks whether the head's failures belong to a shared CI failure someone already owns, and offers to open their thread or message them instead
- Copy helpers: errors for Claude (failed checks as Markdown), fix prompt, monitor prompt
- Every agent prompt BorgDock writes says where your notes vault lives

### T3 Code
- **Open a new thread in T3** from the detail view, PR list, or flyout: a dialog picks the T3 environment (this machine or another host), the project, and the workspace: **Check out the branch** (T3 prepares the PR's worktree, reusing one that has the branch) or an **Existing thread** (open it, continue it, or a new thread in its checkout); brings T3 to the front
- Pairing in Settings → Agents: **Pair with T3 on this machine** takes one click (T3's own CLI issues a token that can read and operate threads, valid for 30 days), or paste a pairing link or raw token; the token is kept in the OS keychain
- Linked T3 sessions shown as status chips in the detail Overview (approval needed, input needed, running, settled); click one to open that thread in T3
- When no T3 host answers, the launch sheets say so and point to pairing

### Dispatch
- Rail section, second after Focus: your open Azure DevOps work, each item joined with the T3 threads and pull requests that belong to it
- Items: everything assigned to you that is not closed, plus the items you starred
- A thread belongs to an item when its title, first message, branch or pull request names the item (`AB#id`, or a bare id that is one of yours); link or unlink a thread by hand in the detail. Subagent threads count toward their root thread
- Every T3 project's threads count; an agent is named by its branch, or its project when it works in the project's own checkout
- **Briefing** at the top: how many items need you, are out of sync, are worth a look, have an agent working, and are fine; each count is a filter (`Esc` clears it). **Fix all N** sits under the out-of-sync count, and a strip per state shows one square per item in its verdict's colour
- Three layouts, remembered:
  - **States** (default): one section per ADO state in the order of a morning walk (Code Review, Development In Progress, Testing Failed, Needs Human, New, then any other state with items); each row has a verdict, evidence chips and the latest message (newest of the item's comments, its Developer Notes and the agent's last message); **Sync with agent** per state; **Next pickup** at the bottom with **Suggest my next item**
  - **List**: groups **Waiting on you**, **Out of sync**, **Agents working**, **Up next**, **Not started**, **Paused**, **In review or QA**, with the detail beside the list
  - **Board**: columns **Needs you**, **Agents working**, **Up next**, **Not started**, a lane for Paused and In review or QA, and a drawer with the detail (`Esc` closes it)
- Thread status: Agent asks, Plan to review, Needs approval, Your turn, Agent failed, Running, Settled
- **Detail**: the item's own workflow as a track, ADO state, where the agent works, the pull request with its checks, what the agent last said, its questions with their options (answer in place), the next action with its reason, and earlier threads
- Actions, the one the item needs first: the recommended answer, **Approve plan** (sends a go-ahead message), **Open in T3**, **Move to <state>** / **Keep <state>**, **Settle thread**, **Start in T3**, **Up next** / **Remove from Up next**, **Open in ADO**
- **Out of sync**: when the pull request and the item's state disagree, Dispatch suggests the state move, following the item's own workflow
- **State changes go through an agent**: Move to <state>, the state menu ("Have an agent move it") and the sync actions open a run sheet and start a T3 thread that fills in the notes and fields the repository's own skills ask for; BorgDock writes no ADO state itself except the optional move when an agent starts
- **Runs**: **Sync with agent** (one state), **Fix out of sync** (every item that fell behind), **Sync all** (every item, one at a time) and **Suggest my next item** each start one T3 thread for many items; a running sync shows its progress per item in its section. Sync all can also run by itself at a set time on chosen days while BorgDock is open, in a fresh worktree of the repository the last run used
- **Launch sheet** (Start in T3, `S`): T3 environment (with a disk-space warning and **Clean up first** when it runs low), project (the repository the work lives in), workspace (**New worktree** from a branch, or an **Existing thread**: continue it or start a new thread in its checkout), model and reasoning effort from the host's own catalogue (recent models first), how to begin (**A plan for me to approve**, **Straight to work**, **Update for QA**, **Close as done**), and the first message, which you can edit. Optional: move the ADO state, assign the item to you. **Start and open T3** or **Start in background**. Model, effort per model, way of beginning and target are remembered
- An ADO step that fails after the thread started is reported; the thread keeps running
- **Up next** is the ★ track star from Work items; an item leaves the queue when an agent picks it up
- Drag the divider to widen the list (arrow keys, double-click resets)
- T3 is polled every 10 s and on window focus, Azure DevOps every 60 s; Refresh reads everything again
- **T3 on other machines** (Settings → Agents): add a host by name and address, pair it with the link `t3 pair` prints on that machine. Its threads show beside the local ones, polled every 30 s. A host that stops answering keeps its last known work, marked offline, also after a restart; you cannot start an agent there until it is back. **Open in T3** opens a remote thread in the T3 app on this machine, which needs T3 itself connected to that host

---

## 6. Worktrees & Repositories

### Worktrees Window (Ctrl+F7)
The only place worktrees are listed; there is no Worktrees section in the main window.
- Frameless, resizable window listing every worktree of every configured repo (local and remote), with a count and an error pill for repos that failed to load; size and position remembered
- Hotkey hides a focused window, raises a buried one, or opens it fresh
- Filter by branch, folder, or repo; grouped by machine and repo, main worktree first, natural folder ordering
- Each machine's heading shows a disk meter per drive (amber or red when low) and, once a disk runs low, **Clean up disk** / **Open cleanup thread** in T3
- Toolbar: count, favorites-only star, **Prune**, Refresh
- Star favorites and toggle favorites-only (main worktree always shown)
- Row actions: open terminal (click / Enter), open folder, open in VS Code
- **Remote worktrees** over SSH, shown beside local ones with host labels, a "remote" chip, and view-only rows (starrable)

### Worktree Management
- Shallow worktree creation for PR branches (fetch `--depth 1`, `worktree add -B`)
- Shared, event-driven worktree cache refreshed at startup, every 5 minutes, and after create / checkout / remove; failed repos keep their last good list
- Worktree status in the checkout panel: clean / dirty / conflict, uncommitted count, ahead / behind
- **Prune worktrees**: classifies worktrees as Open PR / Closed / Orphaned from the rail's Machines card, with the merged or closed ones ticked; bulk removal with progress. From the worktrees window and Settings → Maintenance, PR states are unknown ("PR unknown") and nothing is marked orphaned. Remote worktrees are counted but not pruned.

### Machines
- One view of every machine agents work on (this one and each SSH or T3 host): free space per drive, worktrees with a merged or closed PR, build caches to clear
- Shown in the rail's Machines block and card, the environment picker of every launch sheet (warns on the host's worst disk), and a Focus card while a disk is low
- A low disk notifies once, and again when it gets worse

### Repositories
- **+ Add repository** by folder picker, or **Scan folder…** to discover every git repo up to 4 levels deep and read owner/name from `origin` (HTTPS, SSH, and SSH host aliases)
- **Per-repo GitHub account**: pick a `gh` account or **Detect** which account can access the repo — personal and enterprise repos poll side by side without switching `gh`
- **Deployments**: environment patterns per repo (suggested from its last 100 deployments) decide which deployments create activity entries
- Remote worktree repos: host label, SSH target, owner/name, remote path, optional private key
- Setup wizard auto-discovers repos in common folders (`~/source/repos`, `~/repos`, `~/projects`, `~/dev`, `~/code`, `~/git`, `~/Documents/GitHub`)

---

## 7. Azure DevOps

### Work Items Section
- Rail section with a header: "Work items", query picker, search ("Search work items", matches title, tags and ID), filter button
- Query picker adapts: a segmented control for 1–4 favourites, a single select for up to 12 queries, otherwise a queries rail (Favorites, My Queries) beside the list; **Browse all queries** opens the full query browser
- Filter popover: State, Assignee (Anyone, @Me, names), Tracking (All, Tracked, Working on)
- Items grouped by state, in the order states appear in the results ("No state" for the rest); row = type pill, `AB#id`, title, "State, P2"; density follows the Pull request density setting
- Per row: ▶ Start in T3 (opens the Dispatch launch sheet for the item), ★ Track / Untrack (also Dispatch's Up next queue) and ● Start / Stop working on
- Click, `Enter` or `Space` opens the item full screen; Back returns to the list
- Selection kept across section switches; query re-run on a configurable poll interval (30–900s)

### Work Item Palette (Ctrl+F9)
- Empty query shows **Working On**, **Assigned to Me**, and **Recent** sections
- Search by ID prefix or title / assignee text
- Operator chips: `state:`, `type:`, `assignee:`, `iter:`, `@name`, `@me`
- Filter chips: All / Open / Mine / Testing Failed
- Group by none / state / owner / iteration, collapsible groups, preferences remembered
- Keyboard navigation; opens items in pop-out detail windows with prev / next through the list

### Work Item Detail
- Full screen in the main window, or a pop-out window from the palette; the same model drives the peek from a pull request and the `AB#` hover card
- Header: type, `AB#id` (copy), area path, title (click to edit), and a fact strip where every fact lives once and is edited in place: state, assignee (**Assign me**), priority, iteration, tags and the type's own field (Severity on a bug, Effort on a backlog item, …); auto-saves
- Actions: **Track** / **Tracked**, **Start in T3** (main window), and a menu with Start working / Stop working on it and Delete…
- **Now**: the pull request with its checks and conflicts, the T3 agent working on the item, and the next step
- **Latest**: the newest of the item's comments, its Developer Notes and the agent's last message
- Tabs: the ADO form layout's pages (groups, labels, custom fields in your team's order; empty fields fold away; an extension BorgDock can't draw gets an Open in ADO row), **Activity**, **Links** (including open PRs that mention `AB#id`), **Attachments** (download), **Notes**; `J`/`K` switch tabs
- **Activity**: every state change, field change, linked PR and comment, newest first; an agent's steps fold into one run; filters for comments, changes or the agent; a comment box
- Rich HTML fields with authenticated ADO images; email clutter (external-sender banner, signature, images that can never load) folds to one line with Show; Developer Notes as a list of dated updates; `[FAILED]` in repro steps shows as a Fails badge
- Types and states BorgDock doesn't know take their colour and icon from ADO
- Open in ADO, Delete (returns to the list)

### Work Item Hover Card & Peek
- Hovering an `AB#` in a PR description, comment or note opens a card: type, state, title, assignee, sprint, priority, the description (or repro steps) without email clutter, the latest update on one line, the type's own field, the parent and how many children are done, its PRs and T3 thread
- Click for the peek, which grows with the window (full details from 1200 px, Activity beside it from 1900 px); Ctrl+click opens the item in ADO

### Authentication
- Azure CLI (`az`, auto-selected when installed) or Personal Access Token
- Connection test with specific errors (not installed / not logged in / token failure)
- Expired sessions prompt a single sign-in warning

---

## 8. Activity & Notifications

### Activity Journal
- One journal of what changed, fed by the polls BorgDock already runs: T3 threads, Dispatch's work items, GitHub PRs and reviews, CI failure groups, deployments
- Something that needs you (an agent's question or plan, a failed check on your PR, a review request, …) counts until it is over, wherever you handled it
- **Recent** (the bell at the rail's foot): what needs you now with an action per row, then what happened earlier today; **All history** and **Notification settings** at the bottom
- **History** window: filters Needs you / Unread / All, search (`Ctrl+K`), group chips and a source filter, mark read / unread, dismiss; keys `J K` move, `Enter` act, `E` read, `U` unread, `#` dismiss, `Z` undo
- Optional count on the taskbar icon

### Toasts
- Rendered in the tray flyout's toast area near the tray, or as an in-flyout banner when the flyout is open
- Up to 3 at a time; auto-dismiss after 7s (8s for merges), paused on hover; clicking a toast opens the PR in the main window
- Severity stripe and icon: error, warning, success, info, merged
- Live entries pop up one by one; catch-up after a restart and bursts of more than four become one summary ("While you were away", "N updates")
- In-window toasts with Undo are separate (see §1)

### Categories
Each has a Popup and a Phone switch (Settings → Notifications → What pops up).
- **Agents**: asks a question, has a plan to approve, needs approval, stopped with an error, was interrupted, hit a usage limit; reports on your items (quiet)
- **Pull requests**: a review on your PR, review findings on your PR, your review is requested, checks fail on your PR, checks pass again, your PR is ready to merge, has a merge conflict, was merged, someone else's PR was merged; your PR was closed (quiet)
- **CI failures**: a shared failure with your PR in it, an investigation went quiet, a fix was merged, a fixed failure came back; resolved (quiet)
- **Deployments**: your PR head was deployed, your merged PR reached an environment, a deploy carrying your PR failed (environments per repository in Settings → Repositories)
- **Work items**: someone moved your item, a comment on your item; assigned to you (quiet)

### Review Nudges
- Reminders for pending reviews every 15 minutes / 30 minutes / 1 hour / 2 hours / 4 hours while BorgDock is not in view, with a **Start Review** action
- Optional escalation: nudges come more often as a review ages; stale ones are marked "Urgent: "

### Phone
- **Push to my phone**: entries that need you go to a webhook (Home Assistant preset) once you have been away from the computer for a set time; cleared again when read or resolved here; titles can be hidden
- **BorgDock for iPhone**: link this desktop to the iPhone app's server (Settings → Notifications); share whether you are at your desk and, optionally, what you have read in both directions; saved PR views sync between desktop and phone

### Settings
- What pops up (per category: popup, phone), reading (a T3 visit or opening something marks its updates read, count on the taskbar icon), phone push, BorgDock for iPhone, sounds and play sound on merge
- Nudge for pending reviews, remind every, escalate urgency over time
- **Test notification** button

---

## 9. SQL Server Query Tool (Ctrl+F10)

### Editor
- CodeMirror 6 with MSSQL dialect and schema-aware table/column autocomplete (schema cached, refreshable)
- `Ctrl+Enter` runs the selection, or the whole script when nothing is selected; **Cancel** stops a running query
- **Snippets rail**: filter, star, rename, duplicate, delete; resizable and collapsible
- Snippet shortcuts: New, Save (`Ctrl+S`), Save as snippet (`Ctrl+Shift+S`); unsaved-changes indicator
- `Esc` closes the window

### Results
- Virtualized grid — 10,000-row result sets scroll smoothly
- Row numbers and NULL markers
- Multiple result sets
- Status bar with rows, time, columns and selection, or "N rows affected"; caps of 10,000 rows per result set, 100 result sets and 16 MiB in total, with a truncated marker
- Queries stop after 120 seconds (connect timeout 10s)
- Affected-row counts for UPDATE / INSERT / DELETE / MERGE / DDL / GRANT / REVOKE
- Row selection: click, Ctrl-click, Shift-click; click a selected row to deselect; click outside to clear
- Copy Values, + Headers, or All including the query (tab-separated)
- Unsupported column types (`geography`, `geometry`, `hierarchyid`, CLR UDTs) return a friendly error instead of crashing

### Connections
- Named connection profiles: server, port (default 1433), database, trust server certificate
- Windows Integrated (SSPI) or SQL Server authentication; passwords in the OS keychain
- Add / edit dialog with inline connection test and status pill; the list refreshes when the window reopens

### Persistence
- Last query and active snippet
- Rail and editor sizes
- Window position

---

## 10. Notes (Ctrl+F8 for a quick note)

### Vault
- Plain Markdown files in `<sync folder>/BorgDock Notes/` (else the app data folder), so Obsidian and VS Code open the same files and a synced folder reaches your other machine
- Folders: create, rename, move notes and folders, collapse all, open folders remembered; trash goes to the vault's `.trash/`
- Changes on disk are never overwritten: when a note changed on disk under an unsaved edit, nothing is overwritten and a banner lets you pick your version or the one on disk
- Note history: restore an earlier version or insert one passage at the cursor
- Pasted screenshots and dropped files are copied into the vault's `Attachments/` folder

### Editor
- Live preview: headings, lists, code (with syntax colours), tables and images render as you type; click a table or image to edit its Markdown
- Links: `[[Title]]`, or `@` to find a note by title or alias (Enter inserts the link, or creates a missing note); links to a heading or paragraph, hover preview, `![[…]]` embeds the linked text; autocomplete for `AB#` items, `#tags` and `/` templates
- `AB#123`, `repo#45` and T3 thread references become chips with the live state of the item, PR (checks, approval) or thread
- **Extract selection** moves text into a new note or under a heading of another, leaving a link behind
- Tasks (`- [ ]`); `Ctrl+Enter` ticks the one under the cursor

### Navigation
- Tree with Files and Outline tabs, a title filter and **Bookmarks** (a note, a heading or a search)
- Side pane: linked mentions (backlinks), unlinked mentions with a one-click Link, references in this note, tags, and a local graph two links deep (notes, PRs, work items, threads)
- **Split editor**: open a link in the right pane to keep both notes in view
- **Workspace layouts**: save, update and reopen a layout
- `Ctrl+O` opens a note by title, `Ctrl+Shift+F` searches the text of every note, `Ctrl+N` makes a new note

### Views
- **Notes** (the editor), **Tasks** (every open task across the vault, grouped by note; tick to edit the file), **Library** (a table of note properties: edit fields such as project and status, add columns, filter, sort, save a view), **Canvas** (place notes, text, images, PRs and work items on a board and connect them with arrows; PR and work item cards show their current status)
- **Today** opens or creates the daily note in the folder set in Settings → Notes (from a template when the vault has one)

### Across BorgDock
- PR and work item details have a **Notes** tab: the notes that mention them, the lines that do, and **New note about this**
- **Start a T3 thread** from a note (whole note or selection); the thread is linked back into the note
- Fix and Resolve conflicts bring along your notes about that PR; every agent prompt says where the vault is
- Focus shows a Notes card with Today and the open task count

### Quick Note Window (Ctrl+F8)
- Global hotkey from any app; the same live preview; saves as you type into today's note and links the PR or work item you last had open
- `Enter` starts a new line, **New note** starts a separate capture, `@` links a note, pasted images go into the vault, `Esc` closes

### Syntax Highlighting
- Diffs (PR Files tab, Quick Review): Tree-sitter (`web-tree-sitter` 0.26) with grammars compiled from source into `public/grammars/`: `tsx`, `typescript`, `javascript`, `rust`, `c_sharp`, `sql`, `json`, `yaml`, `toml`, `css`, `html`; runs in a worker and falls back to plain text if a grammar fails to load
- CSP includes `'wasm-unsafe-eval'` so grammars instantiate in packaged builds
- Notes code blocks and the SQL editor use CodeMirror's language support

---

## 11. Settings

### Settings Window
- Dedicated resizable window (remembers size and position), same title bar, status bar and theme as the rest of the app
- Navigation rail:
  - **Data sources** — GitHub, Repositories, Azure DevOps, SQL Server
  - **Application** — Appearance, Notifications, Notes
  - **AI** — Agents, Accounts
  - **System** — Updates, Maintenance
- **Ctrl+K search** across indexed fields by label, hint, and keywords; jumps to, scrolls to, and highlights the field
- Deep links to a section; last section remembered
- Built hidden shortly after launch and hidden on close, so it opens at once; saves pending edits on blur and when hidden
- Auto-save with 300ms debounce; theme and motion changes apply to every window at once

### Sections
- **GitHub**
  - GitHub CLI (multi-account) or PAT
  - Username, poll interval (15–600s)
  - Separate REST and GraphQL rate-limit bars
  - Test connection
  - Related CI failures (see §2)
- **Repositories** — tracked repos, per-repo GitHub account, scan folder, deployment environments per repo, remote worktree repos
- **Azure DevOps**
  - Organization, project, Azure CLI or PAT
  - Poll interval (30–900s), test connection
- **SQL Server** — connection profiles with add / edit / delete
- **Appearance**
  - Look and layout: Theme (System / Light / Dark), **Reduce motion**, Pull request density (Comfortable / Compact), Stale after (days)
  - Hotkeys: main window and flyout hotkey recorders
  - Quick Review: Require file review before approving
  - Terminal & startup: Windows Terminal profile, run at startup, start minimized to tray
- **Notifications** — see §8
- **Notes** — vault (sync folder) and the daily note's folder
- **Agents**
  - Default provider (Claude Code, Codex, T3 Code), Claude / Codex paths, Codex model
  - T3 path, model, model instance, and pairing; T3 on other machines (name, address, pairing per host)
  - Dispatch prompts: the first messages for Pick up, Update for QA, Close as done, Sync with agent and Suggest my next item (`{id}`, `{title}`, `{branch}`)
  - Summaries (PR summary, review guide, regression risk): provider (Claude or Codex), model, effort, Codex fast mode, guide instructions, files the guide skips, write review guides automatically, write review guides ahead, assess regression risk automatically
- **Accounts** (AI accounts) — every Claude and Codex account on this machine: a short label and colour (suggested from T3's name for it), show or hide, drag to reorder; show GitHub API with the limits, keep my order in the rail, warn under a percentage left
- **Updates**
  - Auto-check and auto-download
  - Check / install with progress; when it last checked and the last error
  - View release notes, open releases, three most recent releases with the installed one marked
- **Maintenance**
  - Prune worktrees
  - Clear cache (shows current size), clear CI failure history
  - Reset onboarding hints
  - Reset all settings (with confirmation)
  - Diagnostics: copy diagnostic info, open log folder, run self-test (gh token, az on PATH, cache DB)

---

## 12. Setup Wizard & Onboarding

### Setup Wizard
- Three steps (Connect, Repositories, Look) with a sliding progress track:
  1. **Connect to GitHub** — GitHub CLI or access token, validated, username detected
  2. **Pick the repositories to watch** — auto-discovery, add by path or owner/name, Select all / Clear all
  3. **Pick your look** — theme
- Shown when setup is incomplete, no repos are configured, or PAT mode has no token

### Onboarding
- Inline hint and "new" badge on **Summarize with AI** in the PR detail Overview, dismissible and remembered
- First-start sheet for AI accounts: nothing is read until you pick which accounts to show (**Not now** hides them all); an account found later gets its suggested label and a toast

---

## 13. Theme & Visual Design

- Graphite dark, porcelain light, or follow the system; follows OS changes live
- One theme for every window: a pre-paint script in every window prevents a flash of the other theme, and changes apply everywhere at once
- **Reduce motion** (Settings → Appearance, or the OS setting): views, filters and lists switch instantly and looping animations stop
- Inter for lists and chrome, Instrument Sans for reading views (PR and work item detail, Quick Review, What's new), JetBrains Mono for code; all bundled
- One indigo accent for selection and the primary action; red, amber and green for status
- Short purposeful motion: view push / pop, section crossfade, sliding highlights, row reorders, tool windows fading in on first paint
- Lucide icon set across every window
- WebView2 default context menu disabled in release builds (except the Settings window); browser shortcuts (find bar, print, reload, zoom, devtools) disabled in every window
- Details: `docs/design-system.md`

---

## 14. Keyboard Shortcuts

### Global Hotkeys
| Shortcut | Action |
|---|---|
| Ctrl+Win+Shift+G (configurable) | Toggle main window |
| Ctrl+Win+Shift+F (configurable) | Toggle tray flyout |
| Ctrl+F7 | Worktrees window |
| Ctrl+F8 | Quick note |
| Ctrl+F9 | Work item palette |
| Ctrl+F10 | SQL window |

Tool-window hotkeys hide a focused window, raise a buried one without losing input, or open it fresh. Each hotkey registers independently, so one conflict doesn't block the rest.

### Main Window
- **Anywhere**: `Ctrl+K` / `Ctrl+F` focus the section's search (from a detail view, back to the list first; from Focus, the Pull requests search); `Ctrl+R` refreshes; `[` folds or unfolds the rail
- **Lists**:
  - `1`–`5` switch sections, `/` search
  - `J`/`K` or `↓`/`↑` move, `Enter` open full screen, `Ctrl+Enter` open in window, `Esc` clear the selection
  - `O` open on GitHub, `E` collapse groups, `R` refresh, `Shift+R` Quick Review over everything waiting on you
  - Focus: `R` Quick Review for the selected PR, `M` merge with Undo, `Q` review queue
  - Dispatch: `A` the selected item's first action, `S` start an agent on it, `M` move its state, `O` open its thread in T3, `Esc` close the drawer, then clear the briefing filter
- **Notes**: `Ctrl+O` open a note, `Ctrl+Shift+F` search all notes, `Ctrl+N` new note, `Ctrl+Enter` tick a task
- **Detail views**: `Esc`, `Alt+←` or mouse back to go back, `J`/`K` switch tabs; PR detail `R` rerun failed and `F` fix when checks fail
- **Quick Review**: card `→` approve, `←` review later, `Enter` review files, `W` write review, `Z` undo approval, `Esc` close; file walk `v` mark reviewed and next, `n`/`p` next / previous file, `j`/`k` scroll, `h`/`l` scroll sideways, `w` wrap, `e` rendered / diff, `f` full file, `o` reading order, `s` changed / all files, `i` proof, `d` description, `1`–`4` context panel, `5` plan, `]` fold it, `r` request changes, `c` comment, `a` approve, `z` undo, `Esc` back to the card
- **PR Files tab**: `Ctrl+Shift+M` unified / split, `[` / `]` previous / next file, `p` / `n` previous / next hunk

### Tool Windows
- **Quick note** — `Enter` new line, `Esc` close
- **History** — `J K` move, `Enter` act, `E` read, `U` unread, `#` dismiss, `Shift+E` mark shown read, `Z` undo, `Ctrl+K` search
- **SQL** — `Ctrl+Enter` run, `Ctrl+S` save snippet, `Ctrl+Shift+S` save as snippet, `Esc` close
- **Settings** — `Ctrl+K` search

---

## 15. Polling, Caching & Persistence

### GitHub Polling
- One GraphQL query per repo per cycle fetches open PRs, check rollup, latest reviews, and counts
- Repos polled in parallel, each with its own `gh` account
- A failing repo keeps its last known state
- Adaptive backoff: interval doubles when either the REST or GraphQL pool drops below 500
- While the window is hidden, polls run at a quarter of their pace; showing the window polls at once when the data is older than the interval
- ETag conditional requests for REST calls, persisted across restarts
- State-transition detection between polls drives notifications and merge celebrations
- Recently closed PRs fetched at startup (30 per repo)

### Caching
- SQLite cache (`prcache.db`): PRs, tab data (summaries, review guides, risk assessments), ETags (capped), SQL schema, SQL snippets
- `ci-failures.db` (related CI failures, kept apart from the cache) and `activity.db` (the activity journal)
- JSON state beside them: UI state and saved PR views, Dispatch state and remembered hosts, window geometry
- Warm start: cached PRs render immediately while the network refresh runs in the background
- Changelog content loaded on demand; vendor code split into chunks

### Settings & Credentials
- `settings.json` in the app data dir (`%APPDATA%\BorgDock` on Windows, `~/Library/Application Support/BorgDock` on macOS, `~/.config/BorgDock` on Linux)
- Atomic writes (temp file + rename) with `.bak` backup and fallback on corruption
- Schema migrations
- `settings.dev.json` overlay in debug builds
- Secrets (GitHub PAT, ADO PAT, SQL passwords, T3 tokens, the iPhone link) stored in the OS keychain and stripped from the JSON

---

## 16. Updates & What's New

### Auto-Updates
- Tauri updater plugin with signed releases from GitHub (`latest.json`)
- Checks run in the app's Rust side: first 10s after launch, then every hour (10 minutes after a failure), and within a minute of the machine waking; debug builds never check by themselves
- Optional auto-download with progress; installs on restart (**Restart to apply**)
- Title bar chip while an update needs something ("vX available", "Updating… N%", "Restart to update"); one notification per version
- Every window shows the same status, Settings included

### What's New Window
- Opens automatically after an update that includes new or improved highlights; "don't auto-open" option
- Release accordion with Storybook-captured hero screenshots, highlight cards, and "also fixed" lists; shows how many versions behind you are
- Generated at build time from `/CHANGELOG.md`
- Reopen from the tray menu, the **Open window** launcher, or Settings → Updates

---

## 17. Reliability & Diagnostics

- Blocking file, git, cache, settings, SQL, and auth work runs off the GUI thread; window operations use bounded waits so a stalled WebView can't freeze IPC
- Tool windows, Settings and the main window are hidden and reused instead of destroyed and rebuilt
- Responsiveness watchdog: logs when the GUI thread or a window's renderer stops answering (with the last click or key), long frames, slow interactions, memory jumps, and a resource line every 10 minutes
- Structured log at `<config dir>/BorgDock/logs/borgdock.log` (5 MB rotation)
- Panic hook writes a flushed `borgdock-panic.log` with backtrace
- Release profile uses `panic = "unwind"` so decoder panics in SQL queries surface as errors
- Hang watchdog script (`src/BorgDock.Tauri/scripts/diag/hang-watchdog.ps1`) captures thread stacks and a minidump when the app stops responding
- Console windows suppressed for spawned processes on Windows
- Pop-out windows stay hidden until first paint
- Perf budget e2e test for the detail push

---

## 18. Platform

- **Windows** — primary and only packaged target (NSIS installer)
- **macOS / Linux** — code paths exist for theme, logging, terminals, keychain, and autostart, but no release builds are published
- Integrations:
  - GitHub CLI and REST / GraphQL APIs
  - Azure CLI and Azure DevOps REST
  - SQL Server via TDS
  - T3 Code orchestration API (HTTP reads, WebSocket commands)
  - Claude Code and Codex CLIs (agents, summaries, account limits)
  - A webhook for phone push (Home Assistant preset) and the BorgDock for iPhone server
  - Windows Terminal, VS Code, Explorer, OS browser, clipboard

---

## 19. AI Account Usage

- Finds every Claude Code (`~/.claude*`) and Codex (`~/.codex*` with a ChatGPT sign-in) account on this machine without the network; tokens never leave the Rust side
- Reads what is left of each account's week, its session and any per-model limit, with when each resets; Claude every ten minutes, Codex through its own app server
- Rail: **Limits left** rows, a ring per account when the rail is folded, and the AI usage card with the details; GitHub's API quota joins the list only when it runs low
- Each account has a short label and an identity colour, suggested from what T3 Code calls it (Settings → Accounts); amber and red only say how much is left
- T3 threads are linked to the account they run on, so Focus can say which threads stopped when an account ran out, when it is back and which other account still has room; under a launch sheet's model picker, the account that model spends and what is left of it (this machine's T3 only)
- BorgDock never refreshes a Claude sign-in: an expired one keeps its last numbers and asks you to open Claude Code with that account

---

## Known Gaps

Code or settings that exist but aren't connected to anything yet, and known defects:

- **Settings stored but unused:**
  - Quick Review hotkey, "Restore last selection"
  - Post-fix action
  - ADO work-item linking (Match by, Show work-item state on PR card)
  - SQL read-only by default, confirm destructive without WHERE, default connection
  - Editor command has no setting any more; Open in editor always runs VS Code
- **Last-used SQL connection** is read at startup but never saved
- **Work item palette operators** also pass their raw tokens into the ADO text search, which can suppress results
- **7-day cache cleanup** command is never invoked
- **Maintenance "Reset onboarding"** says it replays the welcome wizard but only resets hints and badges
- **Settings window** doesn't install the context-menu blocker used by other windows
- **Settings search** misses several Agents fields (post-fix action, Claude / Codex / T3 paths, Codex model, T3 model and instance, summary provider and model) and still lists removed Sidebar edge / mode / width entries
- **Code thread Reply** (Discussion tab) renders but posts nothing; inline threads in the Files tab have no Resolve or Reply
- **Fix prompts** never include the changed files; **Copy fix prompt** also leaves out the CI failure evidence that Fix itself sends
- **Agent sessions** ignore the Windows Terminal profile setting (only the checkout panel's Claude button uses it)
- **Terminal agent sessions** (Fix, Monitor, Resolve with Claude Code or Codex) only launch through Windows Terminal; on macOS they fail, and the checkout panel's Claude button runs without a terminal window
- **Focus "weights from settings"** in the status bar: the weights are fixed in code
- **Flyout "Focus N"** switches the section but leaves an open detail view on top
- **Stale onboarding hint ids** (`focus-priority-ranking`, `review-mode-shortcuts`) are defined but never rendered

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Tauri 2.11 |
| Frontend | React 19.2 with the React Compiler, TypeScript 6.0, Vite 8, Tailwind CSS 4, clsx |
| Fonts | Inter, Instrument Sans, JetBrains Mono (`@fontsource-variable`, bundled) |
| State | Zustand 5 |
| UI libraries | lucide-react, CodeMirror 6 (SQL editor, Notes), @tanstack/react-virtual, focus-trap-react |
| Markdown | react-markdown 10, remark-gfm, rehype-raw, rehype-sanitize, DOMPurify |
| Syntax highlighting | web-tree-sitter 0.26 (grammars built from source) |
| Backend | Rust, Tokio, reqwest, ignore / grep-searcher, keyring |
| Data | SQLite via rusqlite (cache, snippets, CI failures, activity journal); Markdown files (Notes); SQL Server via tiberius |
| APIs | GitHub GraphQL + REST, GitHub CLI, Azure DevOps REST, Azure CLI, T3 orchestration API, Claude and Codex usage |
| Testing & tooling | Vitest 4, Playwright (+ axe-core), Storybook 10, Biome 2 |
| Tauri plugins | global-shortcut, notification, shell, dialog, autostart, single-instance, updater, store, clipboard-manager, opener, fs, log, os |

The React Compiler (`babel-plugin-react-compiler`) runs on application components and hooks through `reactCompilerPreset` and `@rolldown/plugin-babel` in `vite.config.ts`; tests and stories are excluded.
