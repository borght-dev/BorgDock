# Changelog

## 4.26.0 — 2026-12-30

### New Features

- **Search a pull request's files** — Looking for one file in a long list, or for every place a name is used? Press `/` or `Ctrl+F` in Quick Review and type. The list keeps the files whose name or folder matches and shows the lines that contain your text, in the changes and in the rest of each changed file. Matches light up in the code, `Enter` takes you to the next one and `Shift+Enter` to the one before. A line outside the changes opens in the full file, and `Esc` brings the whole list back. ![Searching the files of a pull request in Quick Review, with the matching lines listed under each file](whats-new/4.26.0/search-files.png)

### Bug Fixes

- The full file now opens for files that start with a byte order mark, as many C# files do, when the change is near the first line.

## 4.25.0 — 2026-12-29

### New Features

- **Read the whole file around a change** — A diff used to stop three lines above and below a change. Now you can click the grey bar between two changes to open the lines it hides, 20 at a time or all at once. Or press `F` in Quick Review to see the full file with its changes in place, while the line you were reading stays where it was. The Files tab of a pull request has the same bars and a Full file button. ![A full file in Quick Review with its changes in place](whats-new/4.25.0/full-file.png)
- **Keep the plan next to the code** — When a pull request links to its implementation plan, Quick Review opens it in a Plan tab beside the diff: press `5` or click the Plan chip. Expand gives the plan all the space, and Pop out opens it in a window of its own, as many side by side as you like. BorgDock reads these plans through the `vera` command and the sign-in it already has. ![A pull request's plan open beside its diff in Quick Review](whats-new/4.25.0/plan-beside-the-diff.png)

### Improvements

- **Know how fresh your list is** — When a sync fails, the rail tells you how old your list is and why, like "Not synced for 13 h" with "No GitHub token" under it, and the Refresh button turns amber. Each repository now syncs on its own, so one that doesn't answer no longer holds up the rest, and a sync that hangs makes way for the next one. ![The Pull requests list with the rail saying it has not synced for 13 hours](whats-new/4.25.0/sync-age.png)
- Merging from BorgDock only merges the commit you saw. If the author pushed in the meantime, BorgDock says so and reads the pull request again.
- On Linux, BorgDock uses far less memory while it sits in the tray, its windows have a border, and the GNOME extension supports GNOME Shell 50.

### Bug Fixes

- BorgDock could disappear without a message on Windows while one of its windows was closing. That is fixed, and so is a memory fault that could end it on Windows and Linux.
- A window whose page crashes now reloads by itself, instead of staying blank or showing "This page is having a problem". An error in one part of BorgDock no longer takes over the whole window.
- A pull request no longer shows as ready to merge while a reviewer's request for changes still stands.
- A locked keyring no longer brings back the setup wizard, switches off "Run at startup" or asks you to unlock it over and over. GitHub keeps syncing with the token BorgDock already has.
- On Linux, notifications no longer take the keyboard away from the app you are typing in.
- On Linux, Settings opens on the first click, and "Run at startup" starts BorgDock the same way as the menu does.

## 4.24.0 — 2026-12-15

### New Features

- **Find the comments that need your reply** — Discussion now shares Quick Review’s filters and sort order. Show only comments from people, agents, bots or GitHub Actions, or narrow the list to one account. Read replies alongside the code, resolve a thread or jump straight to its file. Wide tables scroll inside the comment. ![Discussion showing all four author filters, a review and an open code thread with a reply](whats-new/4.24.0/pr-discussion.png)

### Bug Fixes

- Teams now makes shared BorgDock PR links clickable. If the app doesn’t open automatically, choose Open PR on the download page.
- Screenshots in Azure DevOps work items and previews now load with your signed-in account.
- On GNOME Wayland, global shortcuts and the tray icon work again. The flyout and notifications open at the top right.
- On Linux, returning to search with `Ctrl+F` or `Ctrl+K` no longer crashes the app. Each Settings section opens at the top.

## 4.23.0 — 2026-12-08

### New Features

- **Share PR links and save hotspot data** — Choose Copy BorgDock link from a pull request's More actions menu to share a link that opens the PR in BorgDock, even after it merges. On Windows, BorgDock pauses background PR downloads on metered connections and resumes on unmetered ones. You can still refresh manually and open proof images. If Windows treats your phone hotspot as ordinary Wi-Fi, turn on Metered connection in that network's settings. ![Copy BorgDock link in the toolbar of a merged pull request](whats-new/4.23.0/copy-borgdock-link.png)

## 4.22.1 — 2026-12-03

### Bug Fixes

- The Pull requests overview shows Merge as soon as a pull request is ready, even if a review request is still open.
- The Refresh button spins while BorgDock fetches the latest pull request status from GitHub.

## 4.22.0 — 2026-12-02

### New Features

- **Line up your reviews in your own order** — Pick the pull requests you want to review and the order you want to take them in. Hover a row and click the circle at its start, press `Q` on the selected row, or use the right-click menu, a board card or Add to queue on a PR's page. Shift-click a circle to add every row in between. A queued PR stays where it is in your lists, faded and marked with a grey check, so the rest stands out. ![Pull requests with two queued PRs faded and marked with a grey check](whats-new/4.22.0/queue-in-the-list.png)
- **Your queue waits for you** — The new Queue tab keeps your picks in your order, even after you leave Pull requests or restart BorgDock. Drag a row or press `Alt+↑` and `Alt+↓` to reorder, and see when an author pushed new commits after you queued their PR. Review in this order takes you through the queue in Quick Review. PRs you review move to Reviewed, and merged or closed ones leave on their own. On a queued PR's page, "2 of 4 in your queue" and `Shift+J` / `Shift+K` take you to the next one. ![The Queue tab with four PRs in order, one merged PR that left and two reviewed](whats-new/4.22.0/queue-tab.png)

## 4.21.0 — 2026-12-02

### New Features

- **Know what to look at before you approve** — The Quick Review card now opens with a short list of what needs a look first, worst on top: a required check that never ran on the latest commit, failing or running checks, conflicts or the PR it is stacked on, open threads, proof and the linked work items. Each row has a button that takes you straight to the answer, and the panel below it is the same one you get in the walk, with a Files tab for the folders and your review progress. Press `1` to `5` to switch tabs. ![The Before you approve list above the Checks tab on a Quick Review card](whats-new/4.21.0/before-you-approve.png)
- **See what could break, on the line that could break it** — The review guide now names up to three things the change could break, each pinned to the line it is about, so you see them on the card and again in the file as you walk it. Chips in the header tell you at a glance when a PR touches the database, an API contract, CI or deploy config, or changes no tests. Set which paths count as database or API changes per repository in Settings → Repositories → Review signals. ![A Quick Review card listing what could break, with the review signal chips in the header](whats-new/4.21.0/what-could-break.png)
- **Walk through merged and closed pull requests** — Want to catch up on a PR that already landed? Merged and closed PRs now offer Walk through in the detail view, the pop-out and the row's right-click menu. You read and comment in Quick Review the same way as on your own PRs, and nothing is approved or posted when you finish. ![Walking through a merged pull request in Quick Review](whats-new/4.21.0/merged-walk-through.png)
- **Find any pull request from the search box** — When your search matches nothing in the list, BorgDock asks GitHub. Type words, a PR number or paste a PR link, and the results show up under On GitHub, ready to open like any other row. A link works even for a repository you haven't added. ![The PR list showing search results found on GitHub](whats-new/4.21.0/github-search.png)

### Improvements

- The separate risk check is gone. It took about two minutes per pull request and rarely had an answer; what could break now comes from the review guide's single run.

## 4.20.0 — 2026-12-01

### New Features

- **See what reviewers said, right on the line** — The comments already on a pull request now show up in Quick Review's diff, under the line they are about, in Unified and Split view. Open threads are shown in full and resolved ones fold to one line. Comments on code that has since changed wait in a strip above the file. The file list counts each file's threads, and `T` takes you to the next open thread (`Shift+T` goes back), across files. Reply, resolve or open a thread on GitHub without leaving the review. ![An open thread under its line in the Quick Review diff, with a resolved one folded below it](whats-new/4.20.0/threads-in-walk.png)
- **Comments come together as threads** — The Comments tab now keeps a reply with the comment it answers, and shows which file and line a thread is on, the code itself, and whether it is open, resolved or outdated. Switch between All, On code and General, and resolved threads stay out of the way until you want them. Click a thread's place to jump to it in the diff. ![The Comments tab with an open thread, its code and the author's reply](whats-new/4.20.0/comments-as-threads.png)

## 4.19.0 — 2026-12-01

### New Features

- **See what your checks are doing, job by job** — Click the CI pill in Quick Review and the Checks tab now lays out every job of the commit by workflow, on one timeline from the first job to now. A failing job tells you why: the test, the error, what was expected and what came back, and the file, which you can open right there in the review. A running job shows the step it is on, and a job stuck waiting for a runner stands out. When the merge is blocked, the tab names the required checks it is waiting for. Drag the panel's left edge to give it more room. ![The Checks tab with two failing jobs, the reason for each and the required checks that block the merge](whats-new/4.19.0/quick-review-checks.png)
- **Read the comments that matter** — Filter Quick Review's comments by Humans, Agents, Bots and GitHub Actions, combine them, and sort newest first, oldest first or by file with the file you are reading first. Tell BorgDock which accounts your agents post from in Settings → Agents → Comment authors, or right-click a comment to move its author. ![The Comments tab showing only humans and agents](whats-new/4.19.0/quick-review-comments.png)
- **Focus fits on one page** — Focus now scrolls as one page with its toolbar and tabs staying put, so your pull requests get the room instead of a few rows in a box. Anything else that wants you, like an AI account out of usage, a low disk, shared CI failures on your PRs or today's tasks, is a pill in the toolbar, and Dispatch shows a tile per state. Focus is a list now: the board is gone, and Later moved to a row's right-click menu, with Undo. ![Focus with the Dispatch tiles above the pull requests](whats-new/4.19.0/focus.png)
- **Know when it's your turn again** — You request changes, the author pushes a fix but never asks you again. The PR now moves to Your turn with a Changes pushed chip and Re-review as the next step, and Activity tells you once. Merges, bot commits and rebases that changed nothing don't count. ![A pull request on Focus marked Changes pushed](whats-new/4.19.0/changes-pushed.png)

### Bug Fixes

- The shared CI failures count on Focus counts only failures on the latest commit of your open pull requests, instead of every PR a failure ever touched.
- A reviewer who replied in a thread after requesting changes no longer shows as having only commented.

## 4.18.0 — 2026-11-29

### New Features

- Type `@` in Notes or Quick Note to find a note by title or alias. Press Enter to insert a link, or create a missing note and keep typing. Link to a heading or paragraph, preview it on hover, or embed its text with `![[…]]`. Turn earlier mentions into links from the note's sidebar.
- Open a link in the right pane to keep both notes in view. Follow headings in the outline, bookmark a note, heading or search, and save the layout to reopen it later.
- **Find notes by their properties** — Edit fields such as project and status in Library. Filter and sort the table, then save the view to see matching notes as your vault changes. ![Six Exports notes with editable project, type and status columns](whats-new/4.18.0/notes-library.png)
- **Connect notes on a canvas** — Arrange notes, screenshots and questions on a board and draw arrows between them. Add a pull request or Azure DevOps work item to see its current status alongside your notes. ![The CSV export investigation connected to its work item, pull request and QA checklist](whats-new/4.18.0/notes-canvas.png)

### Improvements

- Move selected text into a new note or under a heading in an existing one. BorgDock leaves a link where the passage used to be.
- Paste a screenshot or drop a file into Notes or Quick Note to keep a copy in your vault. Open note history to restore an earlier version or insert a single passage at your cursor.

## 4.17.1 — 2026-11-25

### Bug Fixes

- GitHub only appears in Limits left when its API quota runs low. It appears last so your Claude and Codex accounts stay in place.
- Tooltips open to the right of the folded rail, so you can hover down the list without moving the pointer away between accounts.

## 4.17.0 — 2026-11-24

### New Features

- **See what's left of every AI account** — The foot of the rail now shows each Claude and Codex account on this machine, with what is left of its week and its session. Click it for the details and when each limit resets. Each account gets a short label and a colour, taken from what T3 Code calls it, and you can change both in Settings → AI accounts. When an account runs out, Focus tells you when it is back, which threads stopped on it and which of your other accounts still has room. ![The rail's Limits card with three Claude accounts and two Codex accounts](whats-new/4.17.0/ai-limits.png)
- **Free disk space for every machine** — The rail shows how much room is left on each machine your agents work on, and turns amber or red before a disk fills up. Its card lists the worktrees whose pull request already merged, so you can prune them or clear the build caches in a click. Starting an agent on a machine that is short on space warns you first, and Focus keeps a card up until the disk recovers. ![The Machines card with a laptop and a Mac mini that is low on space](whats-new/4.17.0/machines.png)

### Improvements

- **Catch up from the bell** — The bell at the bottom of the rail counts what needs you right now: a question from an agent, a plan to approve, a failed check on your pull request, a review request. Click it for Recent: what needs you first, then what happened since you last looked. Something stops counting the moment it's handled, wherever you handled it. All history opens the full list in its own window. ![The Recent card opened from the bell, with three things that need you](whats-new/4.17.0/recent.png)
- **A rail of five sections** — Focus, Dispatch, Pull requests, Work items and Notes, on keys 1 to 5. Settings sits in the bottom left corner, next to Open window, the bell and the fold button, so the title bar keeps only what the window needs. Worktrees stays one Ctrl+F7 away. ![The main window with the five sections and the rail's new foot](whats-new/4.17.0/rail.png)
- The pull request list's header fits in two rows: the view tabs, then one toolbar with search, filters, Group, Sort and Display. That leaves room for two more pull requests.
- BorgDock checks for updates every hour, also after your laptop wakes up, and Settings → Updates says when it last looked. When an update is ready, a chip in the title bar offers the restart.
- Settings opens at once.
- When someone else's pull request merges, you get the same gold toast as for your own.
- On iPhone, the pull request list has the desktop's tabs, filters, groupings and saved views, and your saved views sync between the two. Quick Review on the phone reviews one pull request or runs through one author's.
- Workstreams is gone. A goal fits in a note now, and your existing workstream files stay where they are.

### Bug Fixes

- Review requests, failed checks and agent questions stop counting as "needs you" once they're over, so the count only shows what's actually waiting.
- Fewer notifications: a CI failure that doesn't touch your pull requests no longer pops up.

## 4.16.0 — 2026-11-19

### Improvements

- **Approve and maximize from Quick Review** — Approve a pull request while files are still unread. If you prefer to review every non-generated file first, turn on Require file review before approving in Settings → Appearance → Quick Review. Use the square button in the Quick Review title bar to maximize or restore the whole BorgDock window. ![Quick Review with unread files and the Approve and maximize controls](whats-new/4.16.0/quick-review-controls.png)

## 4.15.0 — 2026-11-18

### Improvements

- **Organize your notes in BorgDock** — Create and rename folders, add notes inside them, and move notes between folders or back to the vault root. Send notes and folders to the trash. Collapse all folders in one click, and BorgDock remembers which folders you leave open. In Notes settings, choose where Today opens or creates your daily note. New daily notes start without an automatic Activity list. ![The Notes vault with the daily folder and its folder controls](whats-new/4.15.0/notes-vault-controls.png)
- **Read rendered files in Quick Review** — Open Markdown, HTML and SVG in their rendered form, or press E to see the diff. Jump between changes in Markdown and comment on the changed text. Compare the before and after versions of an HTML page side by side. You can also comment or request changes from the first file. ![Quick Review showing rendered Markdown with inline change markers](whats-new/4.15.0/quick-review-rendered-files.png)

## 4.14.0 — 2026-11-17

### Improvements

- **Quick notes that save while you write** — Open quick notes with Ctrl+F8 and write freely. Your text saves automatically to today's note, and Enter starts a new line. Headings, lists, code, tables and image links render as you write, with syntax colours for TypeScript, SQL and other languages. Click a table or image to edit its Markdown, or choose New note for another capture. ![Quick notes with live Markdown, a rendered table, TypeScript highlighting and an embedded image](whats-new/4.14.0/quick-notes.png)

## 4.13.0 — 2026-11-17

### New Features

- **Walk through your own pull requests** — Quick Review now works on your own PRs too, as a walk-through instead of a review. Choose Walk through in the PR's detail bar or its right-click menu (or press R on Focus) and you get the same guide, risk check, file tree and diff, with each file marked read as you go. Press Done when you've seen enough (nothing is posted to GitHub), or leave notes on lines and post them as a comment. ![Walking through your own pull request in Quick Review](whats-new/4.13.0/own-pr-walk-through.png)

## 4.12.2 — 2026-11-16

### Improvements

- **Keep reviewable PRs in view** — In Display, set Failures to Keep unrelated failures to hide failing PRs while keeping those affected only by known base-branch, infrastructure or flaky failures. Unknown or mixed causes stay hidden, and your choice is remembered between launches. ![The Display menu keeping unrelated CI failures visible](whats-new/4.12.2/pr-failure-filter.png)
- On iPhone, the PR and work item pages put the details you need together, and Quick Review lets you skip a PR and move on.

### Bug Fixes

- Draft PRs stay out of the iPhone review queue.
- Swipe between proof images on iPhone without closing the image viewer.

## 4.12.1 — 2026-11-12

### Improvements

- **See why CI failed without leaving Quick Review** — Hover the CI chip above a pull request in Quick Review and the checks card opens, the same one the pull request list shows: what failed and why (the test, expected against received, the file and line), what is still running and what passed. Rerun the failed checks or start a fix from the card, or click the chip to open the Checks panel beside the diff. ![The checks card under the CI chip in Quick Review](whats-new/4.12.1/quick-review-checks.png)

## 4.12.0 — 2026-11-12

### New Features

- **A work item page that tells you where it stands** — Open a work item and every fact sits once in the header, where you change it: state, who it's assigned to (one click on Assign me), priority, iteration, tags, and the one field your type cares about, like Severity on a bug or Effort on a backlog item. Below it, Now shows the pull request with its checks and conflicts, the T3 agent working on the item and the next step, and Latest puts the newest Developer Notes update, comment or agent message at the top. ![The work item page with the fact strip, Now and Latest](whats-new/4.12.0/work-item-detail.png)
- **The whole history on one timeline** — The Activity tab now shows every state change, field change, linked pull request and comment, newest first. An agent's steps fold into one run you can open step by step, and filters show just the comments, just the changes or just the agent. ![The Activity timeline with an agent run](whats-new/4.12.0/work-item-activity.png)
- **A work item peek that grows with your screen** — Click an AB# in a pull request and the peek now uses the room you have. On a laptop it stays compact; on a big screen every field opens, and on a 4K screen Activity sits right beside the details. ![The work item peek on a large screen](whats-new/4.12.0/work-item-peek.png)
- **Hover cards that say what an item is about** — Hover an AB# and the card always shows the description (or the repro steps when there is none) without the email disclaimer, with the latest update on one line under it. It also shows the type's own field, the parent item and how many children are done. ![Work item hover cards for a bug, a backlog item and a custom type](whats-new/4.12.0/work-item-hover-cards.png)

### Improvements

- The work item side panel follows your Azure DevOps form: its groups, its labels and your custom fields, in the order your team set up. Custom pages become tabs, empty fields fold away, and an extension BorgDock can't draw gets an Open in ADO row.
- Work items filed from an email are readable again. The external-sender warning, the signature and images that can never load each fold to one line, and Show brings them back.
- Developer Notes reads as a list of dated updates, and `[FAILED]` in repro steps turns into a red Fails badge.
- Work item types and states that BorgDock doesn't know take their colour and icon from Azure DevOps.
- In the Pull requests overview, the Group and Sort descriptions fit their rows, + View stays visible beside a long row of tabs, and large groups use the full height of the list.
- The regression risk assessment now reads complete copies of the change instead of trimmed code, and only claims full coverage for what it actually read.

### Bug Fixes

- The counters on the folded sidebar are readable again in both themes, and a "99+" no longer covers its icon.

## 4.11.0 — 2026-11-11

### New Features

- **Pull requests that tell you what's next** — The Pull requests list is now a table that answers one question per row: what has to happen next, and whose move it is. A Next step pill says Your review, Fix checks, Resolve conflicts, Blocked by shared CI or Merge · maria, next to the checks, the reviewers and their verdicts, the size and the age. By default the list is grouped by status, with Your turn on top. ![The Pull requests table grouped by status, with a Next step for every pull request](whats-new/4.11.0/pr-table.png)
- **Group, sort and lay out the list your way** — Use the Group, Sort and Display buttons to group by status, author, repository, review state, who acts next, work item, label, base branch, age or size, with a second level inside each group. You can sort by priority, last updated, created, title or size in either direction, and pick which columns the table shows. Click a column heading to sort by it. Your choices stay put between launches. ![The Display menu with layout, grouping, ordering, switches and columns](whats-new/4.11.0/display-menu.png)
- **Type a filter, save it as a view** — Type `author:vera is:failing repo:shop-web age:>7d` straight into the search, or pick values from + Filter with their counts. Each filter shows as a chip you can change or remove. Like the result? + View saves the tab, the filters and the layout as a tab of your own. ![Filter chips, the Repository values with their counts, and saved views as tabs](whats-new/4.11.0/filters-views.png)
- **See your pull requests as a board** — Switch the layout to Board for one column per status: Your turn, Failing, Waiting for review, Ready to merge and Draft. Every card shows its next step, and J and K walk the board column by column. ![Pull requests as a board with a column per status](whats-new/4.11.0/pr-board.png)
- **Fold the sidebar away** — Click Collapse at the bottom of the sidebar, or press [, and it folds to a strip of icons, leaving more room for your work. Counts stay visible as badges, and names show when you hover. BorgDock remembers your choice. ![The main window with the sidebar folded to icons](whats-new/4.11.0/rail-folded.png)

### Improvements

- Shared CI failures now take a single line above the pull requests. Open it for each failure's cause and actions, or hide it from the Display menu.
- A shared CI failure now shows as a small "shared ×4" or "not this PR" tag in the Checks column, instead of a long red line under every affected pull request.
- Your turn no longer counts drafts, or pull requests that are only red because of a shared failure that isn't their doing. Your pull requests with merge conflicts now count.

## 4.10.1 — 2026-11-11

### Bug Fixes

- Dismissed notifications no longer leave an invisible area blocking clicks in other applications.

## 4.10.0 — 2026-11-11

### New Features

- **See what could break before you merge** — Quick Review now gives each pull request a regression risk assessment, including small changes and dependency updates that skip a guide. See Low, Medium, High or Unknown, what could break, what keeps the risk down and how much of the change the agent read. New commits mark an older assessment as outdated. Automatic assessments use your summary agent and can be switched off in Settings → Agents → Summaries. ![Regression risk with reasons and code evidence above the review guide](whats-new/4.10.0/regression-risk.png)
- **Follow a risk to the code** — Expand a reason to read its cited lines, then open the file walk at that change. Reason tags in the file tree and beside the diff keep the concern in view while you review. Citations outside the diff are checked against the pull request's commit and can open on GitHub. ![Risk reasons and cited lines in the Quick Review file walk](whats-new/4.10.0/regression-risk-walk.png)

### Bug Fixes

- Notifications now appear even before you open the tray flyout for the first time.

## 4.9.12 — 2026-11-10

### Improvements

- **See your review progress** — Your Pull Requests overview and review summary now show how many pull requests you approved and reviewed this app session, even when you click Done and open another PR. Skips stay out of the reviewed total, and undo or failed approvals remove their counts. Restarting the app starts a fresh session. ![Approval and review totals beneath the Pull Requests toolbar](whats-new/4.9.12/review-progress.png)

### Bug Fixes

- **Move on to a PR that's ready for review** — Next-PR suggestions now skip changes requested and merge conflicts, and put passing checks first. When checks fail or are still running, the suggestion says so. You can also switch to another author's PR without waiting for a review request. ![An explicit failing-check fallback beside a passing PR from another author](whats-new/4.9.12/next-review.png)

## 4.9.11 — 2026-11-10

### Bug Fixes

- Codex installed through npm on Windows now starts correctly when writing review guides and summaries.

## 4.9.10 — 2026-11-10

### New Features

- **Review guides that are ready before you are** — Turn on Write review guides ahead (Settings → Agents → Summaries) and BorgDock writes the guide for every open pull request you can review while you do something else, your review requests first. Open Quick Review and the chapters are already there. With the setting off, Quick Review still writes the next pull request's guide while you read the current one. ![The Summaries settings with Write review guides ahead turned on](whats-new/4.9.10/guides-ahead.png)
- **Small changes skip the guide** — A change of a few lines, a dependency update or a pull request with only generated files reads faster than a guide is written. BorgDock now tells you so and leaves the guide out, and Write guide is one click away when you want one anyway. ![Quick Review on a small change, saying why there is no guide](whats-new/4.9.10/guide-skipped.png)

### Improvements

- **Review guides in about half the time** — A guide for a 32-file pull request that took 45 seconds now takes about 25, and a 114-file one went from over a minute to 36 seconds, with the same chapters and notes. Starting a guide also no longer costs extra seconds in a large repository. Want more? Sonnet writes the same chapters as Opus about 20% faster (Settings → Agents → Summaries → Model). ![A review guide on the Quick Review card: summary, risks and chapters](whats-new/4.9.10/faster-guides.png)

## 4.9.9 — 2026-11-09

### New Features

- **Approve your dependency updates in one go** — When Dependabot or Renovate has pull requests waiting, a strip above your pull requests counts them and opens a sheet that lists each update with its versions and how big the jump is. Patch and minor updates with healthy checks are picked for you; a major update or one with failing checks waits for you to tick it. One click approves them all, and with Merge when checks pass on, each one merges by itself once its checks are green. ![The Approve dependency updates sheet with the safe updates picked](whats-new/4.9.9/dependency-sheet.png)
- **Approve a dependency update right from the list** — A Dependabot or Renovate pull request now offers Approve on its row and at the top of its right-click menu, so you no longer walk its lockfile in Quick Review. Every approval waits a few seconds for Undo, and BorgDock approves only the commit you saw: if the bot pushed again in the meantime, it leaves the pull request alone and tells you. ![A dependency pull request with Approve on its row, under the dependency updates strip](whats-new/4.9.9/dependency-row.png)

## 4.9.8 — 2026-11-09

### Bug Fixes

- Opening a pull request in T3 now gives large repositories up to five minutes to prepare the checkout, instead of timing out after thirty seconds.
- New pull request threads use your T3 environment's default model and reasoning settings.
- Pairing with T3 now includes the permissions needed to prepare a pull request checkout, and permission errors name the missing permission.
- Builds now catch duplicate editor packages that could make Notes show an extension error instead of opening your note.

## 4.9.7 — 2026-11-05

### Bug Fixes

- The SQL window colours your queries again: keywords, strings, numbers and functions stand out instead of showing as plain text.
- Clicking Restart to apply now shows Restarting… while the update installs, and no longer flashes "Restart failed" right before BorgDock restarts.

## 4.9.6 — 2026-11-05

### New Features

- **Review one author's pull requests, oldest first** — Right-click a pull request and choose "Review <author>'s PRs, oldest first", or pick "Next from <author>" when you finish a review. Quick Review lines up the pull requests of theirs you can merge, oldest first, and when you're done it tells you which ones it left out and why: a merge conflict, or a check they broke. ![The end of an author run listing the pull requests it left out and the author's next one](whats-new/4.9.6/author-run.png)
- **Know whether a pull request broke its E2E tests** — Quick Review reads your E2E workflow's test report and tells you, test by test, whether the pull request is to blame: a spec it changed, a test tagged with its work item, or a test that fails on other pull requests too. When the failures aren't its doing, Approve & merge approves it and merges it past them with your admin rights, and never merges a branch that moved since your review. ![Quick Review saying the failing E2E test also fails on another pull request, with Approve & merge](whats-new/4.9.6/e2e-verdict.png)

### Improvements

- **Shape your review guides** — Choose how hard your summary agent thinks, turn on Codex's fast mode, add your own instructions to every guide, and list files the guide should skip, like HTML plans, so they cost no tokens. ![Summaries settings with effort, guide instructions, skipped files and fast mode](whats-new/4.9.6/guide-settings.png)
- **Make room for the guide** — Drag the edge of the file tree to widen it, and Quick Review remembers the width. Chapter notes now show in full instead of stopping mid-sentence. ![A wider file tree with a long chapter note shown in full](whats-new/4.9.6/wider-tree.png)

### Bug Fixes

- When a review guide finishes writing, Quick Review starts you at its first chapter instead of leaving you mid-guide on the file you were reading.
- Writing a review guide with Codex no longer loads your MCP servers or lets the agent use your computer, and a failed run now tells you why instead of showing log noise.
- Switching the summary provider resets the model, so Codex is never asked for a Claude model.
- The Proof panel no longer shows bot footers and badges such as "Autofix with [code]smith".

## 4.9.5 — 2026-11-02

### New Features

- **Follow a guide through your review** — Quick Review can group files into chapters written by your chosen summary agent, so you can follow how a change fits together. Switch between Guide, Folders and Commits, or press O to cycle through them. ![Quick Review with chapters in the file tree and the current chapter above the diff](whats-new/4.9.5/review-guide.png)

### Improvements

- **Read the changes commit by commit** — Walk through a pull request's commits in order and keep track of which ones you've read. Once you've read them all, mark their files reviewed together. ![Quick Review showing the commits reading order](whats-new/4.9.5/review-commits.png)
- **Skip the mechanical changes** — Quick Review folds moved code, whitespace changes and import-only changes so you can spend your attention on the logic. Expand any fold to inspect it. ![Quick Review with moved code folded into one line](whats-new/4.9.5/folded-changes.png)

### Bug Fixes

- Link your desktop to BorgDock for iPhone from Notifications settings. Share desktop presence and optionally sync what you've read between your phone and desktop.
- Quick Review preloads review files so revisiting a pull request spends less time loading.
- BorgDock recovers when GitHub refuses a saved token and uses an account that can access each repository.
- Fix, Resolve and Monitor now start a thread when T3 is your selected agent provider.
- Repositories added through a GitHub SSH alias now keep the correct owner, fixing repeated 404 responses when polling.

## 4.9.4 — 2026-10-29

### Bug Fixes

- The Proof tab now uses the PR description only, keeping review bot banners and legacy proof comments out of your evidence.
- PR description text now uses the available width alongside tables and screenshots.
- Dispatch checks linked PRs in repositories outside your polled list, so an old thread cannot keep a merged PR looking open.

## 4.9.3 — 2026-10-29

### Improvements

- **Approve only once you've seen every file** — Quick Review puts the pull request on two calm rows: the title and labels, then who, where and the branch, with CI, conflicts and the work item as chips. Approve shows a lock and how many files are left until you've reviewed them all, so it never looks ready when it isn't. The comment button now waits in the line numbers until you hover a line, so a diff reads as `+` and `−` again, and code shows `=>` and `!==` exactly as typed. ![The Quick Review file walk with the locked Approve button and the two-row header](whats-new/4.9.3/locked-approve.png)
- **Decide with your comment right there** — Review the last file and the footer becomes your decision: the overall comment sits next to Request changes, Comment, Approve and Approve & auto-merge, and Enter approves. Your draft comments open from the same bar, each with a Jump to its line. ![The decision bar with the overall comment beside the buttons after the last file](whats-new/4.9.3/decide-beside-comment.png)
- **See the clock on an approval** — The Undo toast now says "Approving…" until the review is actually posted, drains a bar so you see how long you have, and Z takes it back. Re-reviews stay calm too: only stale proof is flagged in amber. ![A re-review with the Approving toast counting down and Undo on Z](whats-new/4.9.3/undo-countdown.png)
- The overview shows your review progress once instead of four times, and only problems get a colour.
- The file tree has a reviewed box you can click, quieter line counts, and long names that keep their ending.
- A pull request whose files fail to load says so instead of "loading" in three places, and "PR 1 / 1" no longer shows for a single pull request.
- Quick Review uses Inter for all its text, with a narrower measure for long descriptions.

## 4.9.2 — 2026-10-29

### New Features

- **See a work item without leaving the pull request** — Rest your pointer on an AB#61021 in a PR description or comment and a card shows what the work item is: its type and state, the title, who has it, the sprint, the priority and the start of its description, plus its pull requests and the T3 thread working on it. Click to read the whole item, or Ctrl+click to open it in Azure DevOps. ![A work item card over the AB# reference in a pull request description](whats-new/4.9.2/work-item-hover.png)
- **Know why a check failed before you open the PR** — Rest your pointer on a pull request's checks in the list and you see every check of its latest commit: the failing ones first, each with the step that broke and the test or error that failed (expected against received, and the file and line), then what's still running, what passed and what was skipped. A failure that's also red on master says it isn't this PR's fault and who's on it. Rerun the failed checks or hand them to Claude right from the card, or click the checks to open the Checks tab. ![The checks card on a pull request row, with a failing test, a build error that also fails on master, and what passed](whats-new/4.9.2/checks-hover.png)

## 4.9.1 — 2026-10-29

### Bug Fixes

- Quick Review's Proof tab now shows images from every section of the PR description, while keeping generated Claude and bot badges out.

## 4.9.0 — 2026-10-28

### New Features

- **Start an agent on any machine, in a fresh worktree** — Starting an agent no longer means finding a free slot. Pick the machine T3 runs on, the repository (BorgDock picks the one your work lives in) and the branch to start from, and T3 makes a fresh worktree for the thread, just like a thread you start in T3 itself. You get the same choice everywhere you start an agent: a work item, Sync and Fix out of sync, a CI failure to investigate, a workstream and a note. ![Fix out of sync with the machine, the repository and a new worktree picked](whats-new/4.9.0/fresh-worktree.png)
- **Pick up where an agent left off** — Choose Existing thread to send your message to a thread that already worked on it, or to start a new thread in the same checkout. Handing a work item to QA goes back to the thread that did the work, so the agent already knows what it changed. ![Handing a work item to QA in the thread that did the work](whats-new/4.9.0/existing-thread.png)
- **Open a pull request in T3 on any machine** — Open in T3 asks which machine to use and lets T3 check out the pull request's branch, reusing the worktree that already has it. Or pick a thread that already works on it. It works the same from the pull request list, its detail window and the tray. ![Opening a pull request in T3, with T3 checking out its branch](whats-new/4.9.0/open-pr-in-t3.png)

### Improvements

- Slots are gone from Dispatch: you no longer keep a row of W0, W1 … worktrees around, and the Dispatch slots setting is gone. Dispatch follows the threads of every T3 project and names an agent by its branch.
- The scheduled Sync all starts in a fresh worktree of the repository your last run used. Until you've run Sync all once by hand, it waits and tells you why.

## 4.8.0 — 2026-10-28

### New Features

- **Notes, right inside BorgDock** — The new Notes section keeps your notes next to your pull requests and work items. Write in a live preview that shows formatting as you type, link notes with `[[Title]]`, and see every note that links back. Notes are plain Markdown files in a folder, so Obsidian and VS Code open the same files, and with a sync folder set your other machine sees them too. Ctrl+O opens a note by title and Ctrl+Shift+F searches all of them. ![The Notes section with a note in live preview, its links and its local graph](whats-new/4.8.0/notes.png)
- **Notes that know your work** — Type AB#60102 or shop#3712 in a note and it becomes a chip that shows what the work item or pull request says right now: its state, its checks, whether it's approved. T3 threads and workstreams show up the same way. Pull requests, work items and workstreams get a Notes tab with every note that mentions them, and a button to start a new one. ![A pull request's Notes tab listing the notes that mention it](whats-new/4.8.0/notes-tab.png)
- **A daily note that writes itself** — Press Today and BorgDock starts the day's note with what happened since yesterday: merges, items that moved, threads that finished, checks that failed. You add the why. ![Today's note with yesterday's activity written in](whats-new/4.8.0/daily-note.png)
- **Jot it down from anywhere** — Press Ctrl+F8 in any app for a quick note. It lands in today's note and links the pull request or work item you last had open. Ctrl+F8 used to open the Files window, which is gone. ![The quick note window linked to a pull request](whats-new/4.8.0/quick-note.png)
- **Hand a note to an agent** — Start a T3 thread from a note, and when the agent stops, its answer is added to the note. Fix with Claude and Resolve conflicts bring along your notes about that pull request, and every agent BorgDock starts knows where your notes live. Decisions you make in a workstream are written up as notes too. ![Starting a T3 thread from a note](whats-new/4.8.0/note-to-agent.png)
- **Every open task in one list** — Every `- [ ]` task from every note shows up in one list where you can tick it off, and Focus tells you how many are still open. ![The open tasks across all notes](whats-new/4.8.0/tasks.png)
- **Review with the pull request in view** — Quick Review keeps the pull request above the files while you walk them: its description, its labels in their GitHub colours, CI and the linked work item. Its proof, checks, work item and comments sit in a panel beside the diff. ![Quick Review with the pull request above the diff and its proof beside it](whats-new/4.8.0/review-in-view.png)
- **Decide the moment you're done** — Marking the last file reviewed turns the footer into your decision: request changes, comment, approve, or approve and auto-merge. You move straight on to the next pull request, with five seconds to undo. ![The decision bar after the last file is reviewed](whats-new/4.8.0/decide-in-place.png)
- **Re-review only what changed** — Back at a pull request you reviewed before, Quick Review shows only the files that changed since your last review. Press S to see them all. ![A re-review showing only the files changed since the last review](whats-new/4.8.0/re-review.png)

### Bug Fixes

- BorgDock no longer freezes for a few seconds every minute or so. Clicks, alt-tab and the next file in a review respond right away again, and the first start of this version shrinks the cache BorgDock keeps on disk. If BorgDock ever does hang, its log now records where, and what you last clicked.

## 4.7.2 — 2026-10-28

### Bug Fixes

- **See the whole failure** — Shared CI failures above your pull request list were cut off after 90 characters, even with room to spare. Now you see the whole test or error. The tag on a pull request uses all the space on its line, too. When a name still doesn't fit, rest your cursor on it: a tooltip shows the full failure, the workflow and step it fails in, how many pull requests it blocks and who's on it. Failures BorgDock already knew about get their full names back the first time you start this version. ![The full text of a shared CI failure in a tooltip on the pull request list](whats-new/4.7.2/failures-in-full.png)

## 4.7.1 — 2026-10-27

### New Features

- **Everything that changed, in one place** — The new Activity section shows what happened since you last looked: questions from your agents, plans waiting for your approval, failed checks, new reviews, and your merged work reaching an environment. Each row comes with the action that fits, and what needs you comes first. Focus opens with a Since you last checked card, and the tray and the taskbar icon show how much is waiting for you. ![The Activity section with what changed since you last checked](whats-new/4.7.1/activity.png)
- **One shared failure, one place to fix it** — When the same CI failure breaks several pull requests, it now gets its own row above your pull request list. The row names the failing test, says how many pull requests it blocks and who's on it, and offers the next step. Click the tag on any pull request to see only the ones that share its failure. A pull request that's red only because of a failure on master, a flaky test or the CI runners now says "Not caused by this PR" and keeps its Review button. ![Shared CI failures above the pull request list](whats-new/4.7.1/shared-failures.png)
- **See which merge broke master** — When a failure is also on master, BorgDock compares the last passing run with the first failing one and names the pull request merged in between. Ask its author in a comment you can edit before it posts, or open a draft revert. ![A failure on master traced back to the pull request that caused it](whats-new/4.7.1/broke-after.png)
- **Bring every blocked pull request back at once** — Once the fix is on master, Update affected merges master into every pull request the failure blocked, so their checks run again with the fix. Flaky tests and runner hiccups get a plain rerun instead. ![Updating every affected pull request from master](whats-new/4.7.1/update-affected.png)

### Improvements

- **Show only the pull requests that are ready to go** — Hide failing in the pull request list leaves out every pull request with a failing check, so what's left is green or still running. It works with every filter, and BorgDock remembers your choice. ![The pull request list with Hide failing turned on](whats-new/4.7.1/hide-failing.png)

## 4.7.0 — 2026-10-27

### New Features

- **Workstreams** — Some goals take more than one work item, a couple of agent threads and a handful of pull requests. A workstream keeps them together under one goal, with the outcomes that goal needs and a next action you set yourself. BorgDock checks each outcome against the real records: when the pull request merges or the item reaches Done, the outcome turns green, and if the item is reopened later you hear about it. Find it in the new Workstreams section, right after Dispatch. ![A workstream with its goal, outcomes and next action](whats-new/4.7.0/workstreams-overview.png)
- **See how the pieces fit** — The map shows which pull request blocks which outcome, which one replaced an earlier attempt, and the decisions still open between two approaches. Record the decision with its reason, and the option you didn't take stays visible, greyed out, so nobody picks it up again by accident. ![The relation map of a workstream](whats-new/4.7.0/workstreams-map.png)
- **Let an agent review the workstream** — Review with agent sends everything the workstream links to a T3 thread. The agent reads the items, pull requests and conversations and comes back with proposals: a missing pull request, a duplicate to drop, the next action. You accept or reject each one, and nothing changes without you. Work next action starts a thread on the next action itself. ![An agent's proposals for a workstream](whats-new/4.7.0/workstreams-review.png)
- **Workstreams on every machine** — Point Settings → Workstreams at a folder that OneDrive, Dropbox or iCloud syncs, and your laptop and desktop share the same workstreams. When both changed the same thing, BorgDock shows both versions and lets you pick, instead of overwriting one. ![The sync folder setting](whats-new/4.7.0/workstreams-sync.png)
- **Know when a failing check isn't just yours** — When a check fails, the Checks tab now shows whether the same failure is also breaking other pull requests or the default branch. Each match comes with how sure BorgDock is, the likely cause (a flaky test, the CI runners, a break on the base branch) and who is already working on it. Claim it, investigate it, or open every affected pull request in one click. ![The Related failures card above a pull request's checks](whats-new/4.7.0/related-failures.png)
- **No more fixing the same failure twice** — Fix with Claude and Open in T3 now check first. If someone already owns that failure, BorgDock offers to open their thread or send them a note before you start a second fix. ![BorgDock asking before starting a second fix for a failure someone already owns](whats-new/4.7.0/launch-guard.png)
- **Investigate once, rerun everywhere** — Investigate hands an agent the failure, the evidence from every affected pull request and what is still unknown. Once the fix is in, Rerun affected reruns the failed checks on every pull request that hit it, and tells you which ones need to update their branch first. ![The Investigate sheet for a failure shared by several pull requests](whats-new/4.7.0/investigate.png)

### Improvements

- **Workstreams wherever you look** — Pull requests and Dispatch rows show which workstream they belong to, and the details of a pull request or work item have Add to workstream. The Focus tab shows the workstreams that need you. ![Dispatch rows with their workstream chips](whats-new/4.7.0/workstreams-chips.png)
- **Shared failures in Focus and your pull request list** — Failing pull requests that share their failure carry a small tag, and Focus lists the shared failures nobody owns yet. Collection, limits and notifications live in Settings → GitHub. ![Focus listing shared CI failures that need you](whats-new/4.7.0/focus-shared-failures.png)

### Bug Fixes

- A work item deleted between two reads no longer stops the rest of your work items from loading.

## 4.6.0 — 2026-10-26

### New Features

- **Stop a running SQL query** — You can now cancel a query from the toolbar when you no longer need it. A two-minute timeout also stops queries that get stuck, and large results stay within a fixed memory limit. ![The SQL window with a running query and Cancel button](whats-new/4.6.0/sql-cancellation.png)

### Improvements

- **Faster startup and browsing** — Move between pull requests and files with less waiting. Large pull request lists stay responsive, and file coloring and symbol search keep working while you browse. ![The file palette with a highlighted source file](whats-new/4.6.0/responsive-browsing.png)

### Bug Fixes

- Refreshes now ignore replies from a previous account, project or session, so older data cannot replace your current work.
- Saved SQL snippets and cached schemas are available before GitHub sign-in finishes.
- Disconnecting or unpairing T3 clears its live session indicators instead of leaving agents marked as running or waiting for approval.

## 4.4.3 — 2026-10-22

### Bug Fixes

- Fixed freezes when opening Worktrees, Files, Work items or SQL with keyboard shortcuts, including repeated presses.

## 4.4.2 — 2026-10-22

### Bug Fixes

- Approve & auto merge in Quick Review now moves on to the next pull request as soon as your approval is posted, instead of waiting several seconds for GitHub to finish the merge. The merge carries on in the background, and BorgDock tells you if it doesn't go through.
- Approve & auto merge now also merges pull requests that GitHub can merge right away while optional checks are failing or still running. These approvals used to end in "auto merge not enabled", leaving you to merge by hand.

## 4.4.1 — 2026-10-20

### Improvements

- **Each machine heads its own worktrees** — Worktrees now groups your worktrees by the machine they live on, with that machine's disks right above them. Healthy disks stay grey, so the one running low stands out, and Clean up in T3 only appears where a disk needs it. Each repository shows which drive it is on, and the rows line up in columns: the branch, its changes and how far it is ahead or behind, the pull request with its title and checks, and when you last opened it. Hover a row and its actions take the place of that time. ![Worktrees grouped by machine, each with its disk space](whats-new/4.4.1/worktrees-by-host.png)

## 4.4.0 — 2026-10-20

### New Features

- **See which host needs room** — Worktrees now shows free disk space beside each host name, with warnings when a disk is nearly full. You also get a popup wherever you are in BorgDock. Choose Clean up in T3 to start a cleanup thread on that host without picking a project. ![Free disk space beside each host in Worktrees](whats-new/4.4.0/host-disk-space.png)

### Improvements

- **Approve and let the merge follow** — Quick Review now offers Approve & auto merge. Press A or Right to approve and enable auto merge while it is off; when it is already enabled, the same shortcut approves your review. Plain Approve remains available. If auto merge fails, your approval stays saved and BorgDock tells you what still needs attention. ![Quick Review with Approve and Approve & auto merge](whats-new/4.4.0/approve-auto-merge.png)

### Bug Fixes

- Approving the current changes now updates the pull request immediately. Review gives way to Merge when the checks and other merge requirements pass. New commits bring Review back.

## 4.3.0 — 2026-10-19

### New Features

- **Click a number to see just those items** — The counts at the top of Dispatch are now filters. Click *out of sync* and the walk shows only the items that are out of sync, with "1 of 3" next to each state and the states without any folded into one line. It works the same for *need you*, *worth a look*, *agents working* and *fine*, and in the List and Board layouts too, where the counts sit as chips above your slots. Click the number again, choose Clear or press Esc to see everything. ![Dispatch narrowed to the items out of sync](whats-new/4.3.0/dispatch-count-filters.png)

### Improvements

- **A sync sheet that fills your window** — Fix out of sync and Sync all now open in a sheet that uses the room you have. Items are grouped by where they will move, so you see at a glance which go to Ready For QA and which to Code Review, and one checkbox picks or drops a whole group. Every item shows its full title, why it moves, where it is now and its pull request. Picking a model is quicker too: type to filter, your recent models come first and the rest are grouped per account. Reasoning levels are buttons, and each slot tile tells you which item holds it. ![The Fix out of sync sheet with the model picker open](whats-new/4.3.0/dispatch-fix-sheet.png)
- **Screenshots right in the pull request description** — Quick Review and the pull request overview now show the whole description with its images, including screenshots hosted on Azure that used to be blocked. The description is wider, its screenshots are bigger and linked work items moved to the side. The separate Developer Proof panel is gone, because the description shows it all. ![A pull request description with its screenshots](whats-new/4.3.0/pr-description-screenshots.png)

### Bug Fixes

- A finished sync no longer gets stuck at "0 of 8 moved". Dispatch reads Azure DevOps again when a sync stops or when you press Refresh, signs in again when ADO answers with its login page, and marks progress it could not check as unverified, with a Retry button.

## 4.2.1 — 2026-10-15

### Bug Fixes

- The Start in background button stays inside the sync and move sheet, even with a long model name. The summary next to it gets shortened instead, and you can hover it to read the full slot and model.

## 4.2.0 — 2026-10-15

### New Features

- **Your morning at a glance** — Dispatch now opens with a briefing. Big numbers tell you how many items need you, how many are out of sync, which are worth a look, how many agents are working and how many are fine. Below them, every state gets a strip with one square per item in the colour of its verdict. Click a state to jump to its section, or a square to open that item. Fix all brings every out-of-sync item in line with one click. ![The Dispatch briefing](whats-new/4.2.0/dispatch-briefing.png)

### Improvements

- **Watch a sync while it works** — Once you start a sync, a card in its section shows the agent at work, how many items it has moved so far and a bar per item. The items it covers are marked, so you know not to touch them. When the agent finishes, the card shows what it did, with Open in T3 one click away. ![A sync at work in Code Review](whats-new/4.2.0/dispatch-sync-live.png)
- **A sync sheet with room to breathe** — The sync sheet is now wide enough for real titles. Each item shows its pull request and the move it will get, with slot and model beside them. The long first message stays folded until you choose Edit instructions. When you start, a notice tells you what started and where, with Open in T3 and Show me. ![The wider sync sheet](whats-new/4.2.0/dispatch-sync-sheet.png)
- **A brighter light theme** — The light theme now uses a clean white background instead of grey, so nothing looks disabled anymore. ![BorgDock's light theme on white](whats-new/4.2.0/light-theme.png)

### Bug Fixes

- The notice that a sync started is readable again in the light theme. It no longer shows the buttons behind it through its text.
- The state menu on a Dispatch item now has a solid background in the light theme.

## 4.1.5 — 2026-10-15

### New Features

- **Walk your work the way you check it** — Dispatch now opens on States. Code Review, Development In Progress, Testing Failed, Needs Human and New each get a section, in the order you go through them every morning. Every item says what it needs and why, next to its pull request, its agent and the last thing anyone wrote about it. ![The States view in Dispatch](whats-new/4.1.5/dispatch-states.png)
- **Spot a status that fell behind** — A pull request merged last week while the item still sits in Code Review? An open pull request on an item that says New? Dispatch marks it Out of sync and shows the move it needs. Pick Move to Ready For QA, or any state from the state menu, and an agent makes the move in T3. It fills in the notes and fields your repository's ADO skills ask for, so you don't have to. ![An agent moving an item to Ready For QA](whats-new/4.1.5/dispatch-move.png)
- **Catch up on everything at once** — Fix out of sync hands every item that fell behind to one agent. Sync with agent does the same for one state, and Sync all walks every item you own, one at a time. Sync all can also run by itself at a time and on the days you pick, while BorgDock is open. ![One agent syncing all your items](whats-new/4.1.5/dispatch-sync-all.png)

### Improvements

- **See the shape of your work on Focus** — Focus shows a row of squares per state, one per item, and lists the items waiting on you with their latest message. You know where to start before you open Dispatch. ![The Dispatch card on Focus](whats-new/4.1.5/focus-shape.png)

### Bug Fixes

- Items an agent works on through subagents, or as part of an epic, now show that agent. They no longer look abandoned or out of sync.
- An open pull request now suggests Code Review instead of Plan Review.
- Dispatch reads every pull request linked in Azure DevOps, so an item still in Code Review after its merge shows up.
- A plan pull request linked on every item of an epic no longer makes all of them look ready for QA.
- Idle subagents no longer keep a slot busy or show up as waiting on you.
- Items in review or with QA are grouped as In review or QA instead of Handed off.

## 4.1.4 — 2026-10-15

### Bug Fixes

- Grouping pull requests by Author now keeps every PR under its author, including those needing your attention. The separate Needs you group no longer interrupts Author grouping.

## 4.1.3 — 2026-10-14

### Bug Fixes

- Pull request refreshes complete faster, especially with many CI checks. All check results stay current, including large check lists.
- Repositories with more than 100 open pull requests now show the complete list.

## 4.1.2 — 2026-10-14

### Bug Fixes

- Quick Review now puts PRs with passing checks first, both when starting a session and when suggesting your next review.

## 4.1.1 — 2026-10-14

### Bug Fixes

- The Review button stays available on open pull requests by other authors, even without a review request. It also stays available beside Merge or Rerun.

## 4.1.0 — 2026-10-14

### New Features

- **See what changed in your images** — Quick Review now shows Before and After previews for image files, including added, removed, and renamed images. Click a preview to zoom and pan, or turn off Rich diff to read an SVG's code. Private repository images use your connected account. ![Before and After image previews in Quick Review](whats-new/4.1.0/quick-review-image-diffs.png)

### Improvements

- **Give Quick Review the whole window** — Expand Quick Review to use all the space in your app window. Restore the dialog with the same button. BorgDock remembers your choice and keeps your current file, drafts, and review progress. ![Quick Review filling the app window](whats-new/4.1.0/quick-review-fullscreen.png)
- **Read long lines your way** — Turn on Wrap lines, or use H and L to scroll left and right. W toggles wrapping and J/K scrolls vertically. The bottom bar keeps the shortcuts visible, including in narrower windows. ![Wrapped code lines and keyboard tips](whats-new/4.1.0/quick-review-wrap-lines.png)

## 4.0.2 — 2026-10-14

### Bug Fixes

- Pull requests now show current check results when GitHub's bulk refresh fails, instead of incorrectly showing "No checks". Unavailable results get a clear label, and repeated runs use the newest result.
- Cached check results stay visible while BorgDock refreshes after startup.

## 4.0.1 — 2026-10-13

### Improvements

- **Give your work titles more room** — Drag the divider in Dispatch to widen the work-item list. BorgDock remembers your width, and you can use the arrow keys or double-click to reset it. ![Dispatch with a wider work-item list](whats-new/4.0.1/dispatch-width.png)
- **Settings take effect right away** — Changing your Dispatch slot pattern and other settings updates open windows without restarting BorgDock. Extra spacing between settings sections makes them easier to scan. ![Agent settings with space between sections](whats-new/4.0.1/settings.png)

### Bug Fixes

- Dispatch now finds work-item references throughout user and assistant messages, including references added later in a conversation. Broad triage conversations stay separate from individual work threads.
- Merged pull requests no longer remain under Needs you when GitHub's bulk refresh fails. BorgDock checks the current open list through a second API and clears outdated cached entries.
- The file palette and code previews now share one syntax engine startup, preventing an intermittent error when both open together.

## 4.0.0 — 2026-10-12

### New Features

- **Dispatch: your work and the agents on it** — A new section, second in the rail, shows every Azure DevOps item assigned to you with the T3 Code threads and the pull request that belong to it. Items are sorted by what they need: waiting on you, out of sync, agents working, up next, not started. Each row tells you why it is there, and the strip above shows which T3 projects are free. ![Dispatch with your work grouped by what it needs](whats-new/4.0.0/dispatch.png)
- **Answer your agents without leaving BorgDock** — When an agent asks a question you see its options next to the item, and you can pick one or type your own. A plan gets Approve plan, a finished thread gets Settle thread, and Open in T3 is one key away when you want the whole conversation. ![A plan from an agent, ready to approve](whats-new/4.0.0/dispatch-plan.png)
- **Start an agent on a work item** — Press S, drop an item on a free slot, or use Start in T3 on any work item. Pick the slot, the model and how the agent should begin: a plan for you to approve, straight to work, an update for QA, or closing as done. You can edit the first message before it goes out, and the prompts behind it live in Settings → Agents. ![The launch sheet with a slot, a model and the first message](whats-new/4.0.0/dispatch-launch.png)
- **A board for your work** — Switch Dispatch to Board and see Needs you, Agents working, Up next and Not started side by side. Drag a card onto a free slot to start it, or click one to open its detail in a drawer. ![Dispatch as a board](whats-new/4.0.0/dispatch-board.png)
- **Items that fell out of sync** — When a pull request merges and its work item stays behind in an earlier state, Dispatch lists the item under Out of sync and offers the state move that fits your own workflow. One click moves it, and Keep leaves it where it is. ![An item out of sync with a suggested state move](whats-new/4.0.0/dispatch-out-of-sync.png)

### Improvements

- **Agents that need you find you** — A question, a plan or a failed agent now sends a notification with the obvious action on it. The same items show at the top of Focus and above your pull requests in the tray flyout. ![Focus with the agents that need you at the top](whats-new/4.0.0/focus-agents.png)
- **T3 Code on other machines** — Add a Mac mini or a build machine under Settings → Agents and its slots and agents show beside the ones on this machine. A machine that goes offline keeps its last known work on screen, so you don't start a second agent on an item that already has one. ![Three T3 hosts in Settings](whats-new/4.0.0/t3-hosts.png)
- Pairing with T3 Code takes one click: Settings → Agents → Pair with T3 on this machine.
- The star on a work item now also queues it under Up next in Dispatch.
- Keys 1 to 5 switch sections, now that Dispatch sits between Focus and Pull requests.

### Bug Fixes

- T3 threads on pull requests are live again. BorgDock now speaks the protocol of current T3 Code builds, so the strip no longer shows week-old threads and Open a new thread in T3 works.
- An expired T3 pairing no longer shows as paired.

## 3.1.1 — 2026-10-06

### Bug Fixes

- Press Enter after finishing a Quick Review to open the next requested PR. A small footer hint shows the available keyboard shortcuts.

## 3.1.0 — 2026-10-05

### New Features

- **Proof where you review** — Developer PROOF comments now appear in Quick Review and the pull request overview. Hover to enlarge a screenshot or click to zoom and pan. Commit labels help you spot proof from an older revision, and the full comment is one click away. ![Quick Review with developer proof, linked work items and review progress](whats-new/3.1.0/review-overview.png)
- Hover over a linked Azure DevOps item for a summary, then click to read its description, acceptance criteria and attachments in an in-app popup.

### Improvements

- Quick Review separates the description and evidence from checks and file progress. Titles wrap, descriptions expand, folders show how many files remain, and review actions stay visible on narrow screens.
- Check summaries now distinguish required checks that passed, failed or are missing. Stacked pull requests show their target branch and parent dependency before you approve.

## 3.0.4 — 2026-09-30

### Bug Fixes

- Pull requests no longer show old check failures after a successful retry. Refresh includes every check, even on PRs with large check lists.

## 3.0.3 — 2026-09-29

### Improvements

- **Keep reviewing without starting over** — After you finish a requested PR, Quick Review offers the next one. You can also use J/K to scroll a diff, N/P to change files, F to finish the file walk, A to approve, and W to write a review. ![Quick Review showing the next requested PR](whats-new/3.0.3/review-next.png)

### Bug Fixes

- Moving between sections, lists, and pull request details is quicker, without overlapping views or bouncy transitions.
- Pull request titles now show in full in the tray flyout.
- You can select and copy text from pull request diffs.

## 3.0.2 — 2026-09-29

### Bug Fixes

- Quick Review now uses the full review window for pull request details and file diffs. Review actions stay visible on narrow screens.

## 3.0.1 — 2026-09-28

### Bug Fixes

- Downloading an update no longer restarts BorgDock. The update waits until you choose Restart to apply or Quit.
- Settings now shows Download before the update is ready and Restart to apply afterward.

## 3.0.0 — 2026-09-28

### New Features

- **A new layout with a rail and full-screen pull requests** — BorgDock now has a rail on the left with Focus, Pull requests, Work items and Worktrees, and your sync state and GitHub rate at the bottom. Click a pull request and it opens full screen right in the window, with its checks, files, commits and discussion one tab away. Press Esc or Back and you land on the same row, scrolled where you left it. Still want a separate window? Ctrl+click the row or pick Open in window. ![The rail with a pull request open full screen](whats-new/3.0.0/layout.png)
- **Focus as a list or a board** — Focus now tells you why each pull request is there, like "mira asked for your review 2 d ago." or "Your PR, 2 checks failing." Filter by Needs you, Waiting on others, Ready to merge or Stale with one click, or switch to the board and see all four side by side. Every card carries the one action it needs: Review, Fix with Claude, Rerun or Merge. ![Focus as a board with four columns](whats-new/3.0.0/focus-board.png)
- **Quick Review for large pull requests** — Review opens Quick Review wherever you are: a row, the board, the detail view or the tray flyout. Files are grouped by folder, you always see how many are left, and generated files like lockfiles and snapshots can be skipped in one go. Approve unlocks once every file that matters is marked, so nothing slips through. ![Quick Review walking through a large pull request](whats-new/3.0.0/quick-review.png)
- **Work items and worktrees in the main window** — Your Azure DevOps queries now live in the Work items section, grouped by state, and an item opens full screen just like a pull request. Worktrees has a section of its own: every worktree of every repository you watch, with favourites, its changes beside the list and a link to the pull request on that branch. `Ctrl+F7` still opens the worktrees window. ![Work items grouped by state in the main window](whats-new/3.0.0/work-items.png)
- **A calmer look, and Reduce motion** — Graphite in dark mode, porcelain in light, Inter for the lists and a quieter row: the title, one line of detail, a check bar and a single review chip. The score rings, hover pill bars and piles of badges are gone. Changes of view move briefly and on purpose, and if you'd rather they didn't, turn on Reduce motion in Settings → Appearance. Your system setting counts too. ![The pull request list in the new graphite look](whats-new/3.0.0/calm-look.png)

### Improvements

- **A new logo** — BorgDock has a new mark: a B built from a rail and two docked panels, the same shape as the new layout. You'll find it in the taskbar, the rail, every window's title bar and the tray. The tray tile turns flat red, amber or green with the pull request count in dark ink, so the number stays readable even at 16 px. ![The new BorgDock logo on the startup screen](whats-new/3.0.0/logo.png)
- **Tool windows in the same style** — SQL, the file palette, the file viewer, Settings, the setup wizard, What's new and the worktrees window now share the main window's title bar, status bar, fonts and colours, so moving between them feels like one app. ![The SQL window in the new style](whats-new/3.0.0/tools-sql.png)
- **One theme for every window** — Pick light, dark or system once and every window follows straight away, Settings included. No window flashes the other theme while it opens. ![Settings in the new style](whats-new/3.0.0/tools-settings.png)
- **One keyboard model** — 1 to 4 switch sections, J and K move, Enter opens, Esc goes back, / or `Ctrl+K` searches and R refreshes. In Focus, R starts Quick Review for the selected pull request. The status bar always shows the keys for the view you're on. ![The status bar showing the keys for the pull request list](whats-new/3.0.0/keyboard.png)
- **Rerun that reruns** — Rerun failed checks now reruns the failed jobs of each GitHub Actions workflow and asks other apps to run their check suites again, each once, from the row menu, the board or the detail view. ![A failing pull request with Rerun failed in the action bar](whats-new/3.0.0/rerun.png)
- **Toasts you can undo** — Results show up as a small toast at the bottom of the window, with Undo when the action can be taken back, like snoozing a pull request in Focus. ![A toast with Undo](whats-new/3.0.0/toast-undo.png)

### Bug Fixes

- Rerun failed checks no longer sends a check suite id where GitHub expects a workflow run id, so the rerun actually starts.
- Actions that GitHub answers with an empty response, like rerunning checks, no longer show up as failures.
- Clicking a pull request in the tray flyout brings the main window to the front and opens it there, instead of hiding the main window when it already had focus.
- Prune worktrees in the Settings window no longer marks every worktree as orphaned, so Select all orphaned can't remove worktrees whose pull requests are still open.
- The Settings window follows your theme instead of always opening light.

## 2.4.3 — 2026-09-21

### Improvements

- Open Worktrees, Files, Work Items, SQL, Settings, and What's New from the main window or tray flyout.

### Bug Fixes

- Closing and reopening a tool window, including SQL, no longer risks freezing BorgDock. Tool windows now hide and reopen instead of being destroyed and rebuilt.
- The SQL window refreshes its connection list when reopened, so newly added servers appear immediately.

## 2.4.2 — 2026-09-21

### Bug Fixes

- After skimming files with Next, you can now mark every remaining file reviewed from Finish review instead of reopening them one by one.
- Selecting Approve in Quick Review now reliably enables submission. When another choice cannot be submitted, BorgDock shows exactly what is missing.

## 2.4.1 — 2026-09-16

### Bug Fixes

- Searching the PR tab now filters everything you see, including Needs Your Review and Recently Closed, instead of leaving those sections untouched.
- Press Ctrl+F or Ctrl+K (⌘K on Mac) to jump straight to the search box on the PRs or Work Items tab. From Focus, it takes you to the PR search. The shortcut hint now shows the right key for your platform.
- Browser shortcuts like the find bar, print, reload, zoom and developer tools no longer pop up inside BorgDock windows and get in the way of the app's own shortcuts.

## 2.4.0 — 2026-09-15

### New Features

- **Choose how dense your PR list is** — Pick **Comfortable** or **Compact** in Settings → Appearance. Compact turns every section into a tidy table with Author, Pull request, Review, Checks, Δ lines, # and Ready columns, so twice as many PRs fit on screen. The change applies to the main window right away. ![Compact PR table](whats-new/2.4.0/pr-list-compact.png)

### Improvements

- **A calmer, easier-to-scan PR list** — Each section is now one clean panel with a title line and a single details line per PR. Status, review and label pills line up together, and noise like the repo name, branch and commit counts is gone. The base branch shows only when it isn't main or master. Grouping is a quick toggle, sorting sits in a menu, and the author strip has avatars. ![Comfortable PR rows](whats-new/2.4.0/pr-list-comfortable.png)
- **The same look everywhere you see PRs** — The Focus tab, the tray flyout, the Quick Review summary and a work item's linked PRs now share these rows. Focus rows also get hover actions and the right-click menu, and still show why each PR needs you. ![Focus tab with the new rows](whats-new/2.4.0/focus-rows.png)

### Bug Fixes

- Changing the theme in Settings now updates the main window immediately instead of after a restart.
- Pills on PR rows are no longer cut off when a title is long or the window is narrow.

## 2.3.1 — 2026-09-15

### Improvements

- **A cleaner, more consistent look** — Every icon across BorgDock now comes from one polished set, from the settings gear in the title bar to the buttons in PR details, palettes, and the SQL window. Everything feels sharper and matches wherever you look. ![Consistent icons across the main window](whats-new/2.3.1/lucide-icons.png)

### Bug Fixes

- Opening the tray flyout for the first time no longer shows a loading screen when your pull requests are already loaded. If data is still on its way, you now see a tidy skeleton of the panel instead.
- The review wait-time badge on PR cards in "Needs your review" no longer overlaps the review status pill.

## 2.3.0 — 2026-09-09

### New Features

- **Review a PR from start to finish** — Read the full description, then move through the changes one file at a time, with tests at the end. Add comments beside the code and keep your drafts and progress when you step away. Compact navigation buttons stay in place as you scroll. ![Guided Quick Review with inline comments](whats-new/2.3.0/guided-review.png)
- **See the proof in the conversation** — Skim PR comments and screenshots without leaving Quick Review. Filter by the PR author or other commenters, then open any screenshot at full size when you need a closer look. ![Screenshot comments in Quick Review](whats-new/2.3.0/review-comments.png)

### Improvements

- **Find your way through changed files** — PR details now group files into collapsible sections with readable names and tests last. When a PR cannot merge yet, the Review button opens Quick Review for that PR. ![Grouped file navigation in PR details](whats-new/2.3.0/pr-files.png)

## 2.2.1 — 2026-09-08

### Bug Fixes

- Fixed the T3 checkout popup overlapping the app, including long worktree lists and narrow windows.
- Reduced premature checkout failures on slower Git fetches and improved error diagnostics.

## 2.2.0 — 2026-09-03

### New Features

- **Open any pull request in a fresh T3 thread** — Start a PR-linked T3 conversation from the detail window, PR list, or flyout. BorgDock uses the worktree that already has the branch, or opens the checkout picker first when you need one, then carries over your T3 model and permission defaults. ![Open a pull request in T3](whats-new/2.2.0/open-pr-in-t3.png)

### Improvements

- **Make the worktree palette yours** — Resize the palette and keep that size between sessions, star worktrees on this PC or a remote Mac, and switch to favorites-only when the full list gets busy. ![Resizable worktree palette with favorites](whats-new/2.2.0/worktree-palette-favorites.png)

## 2.1.1 — 2026-09-03

### Improvements

- Worktrees hosted on a remote Mac can now appear alongside local worktrees in the palette. Configure the SSH-backed repository in Settings to see its worktrees with clear host labels and view-only controls.

### Bug Fixes

- T3 pairing now accepts either the complete pairing link or its raw token and creates direct T3 sessions successfully. If T3 rejects a pairing request, BorgDock now shows the HTTP error instead of the misleading "error decoding response body" message.

## 2.1.0 — 2026-09-02

### New Features

- **Choose the right coding agent for every PR** — Set T3 Code, Claude Code, or Codex as your default, keep a terminal fallback, and pair BorgDock with T3 so Fix, Resolve, and Monitor open in the correct worktree. Linked T3 sessions show their live status on PR cards, while summaries use your existing Claude or Codex login with no separate API key. ![Agent provider settings](whats-new/2.1.0/agent-providers.png)
- **Use a different GitHub account per repository** — Assign or automatically detect the authenticated GitHub account that can access each repository. Personal and enterprise repositories can now update together without switching the active `gh` account. ![Repository account selection](whats-new/2.1.0/repository-accounts.png)

### Improvements

- **A Focus queue that explains itself** — Focus now tells you how many pull requests it selected, how many are failing, waiting on you, or stale, and why the remaining pull requests stayed out. Team review requests, unanswered feedback, and updates made since your review now rank correctly. ![Focus queue summary](whats-new/2.1.0/focus-queue.png)
- Cached pull requests appear before GitHub authentication and background cache work completes, making warm starts substantially faster.
- Repository polling now runs in parallel, transfers less data, slows down while BorgDock is hidden, and keeps the last known state when one repository fails.
- Worktree discovery uses a shared cache instead of repeatedly running expensive Git commands for every view.
- Markdown, changelog content, and secondary windows load only when needed, reducing startup work and the main JavaScript bundle.
- The old Claude-only Agent Overview and its local telemetry configuration have been retired. PR-linked T3 sessions now put agent status beside the work they belong to.

### Bug Fixes

- File, Git, cache, settings, SQL, and authentication operations no longer block the desktop UI thread. Window operations also use bounded waits, preventing a stalled WebView from freezing BorgDock indefinitely.
- The main window no longer shrinks to setup-wizard dimensions during normal startup. Saved geometry is restored safely across mixed-DPI displays, and Start minimized to tray works again.
- Packaged builds use Tauri's faster IPC route instead of falling back to `postMessage` for every command.
- The SQL editor keeps its proper CodeMirror layout under the packaged app's content security policy.
- An expired Azure DevOps session now asks you to sign in again instead of repeatedly reporting JSON parsing errors.
- PR details remain stable with settings saved by older BorgDock versions, summary controls no longer contain invalid nested buttons, and keyboard focus is visible on compact PR rows.

## 2.0.0 — 2026-06-09

### New Features

- **Agent Overview** — Keep tabs on every Claude Code session you have running, across every repo and worktree, from one live dashboard. Each session is a card that tells you whether it's working, running a tool, just finished, idle, or waiting on you — what it's doing right now ("Editing AgentCard.tsx", "Running npm test") and how much of its context window it has burned through. No more alt-tabbing through a dozen terminals to find the one that needs a nudge. Open it from the tray, press `Ctrl+Win+Shift+A`, or have it pop up automatically when BorgDock starts. ![Agent Overview dashboard](whats-new/2.0.0/agent-overview.png)
- **Never miss an agent that's waiting on you** — When a session finishes its turn and sits idle waiting for your answer, it floats to the top in a dedicated alert rail, and the title bar carries an age that turns amber after 3 minutes and red after 10. If you've stepped away, BorgDock sends you a desktop notification — "Claude needs your input" — with a one-click button that raises the actual terminal running that session. ![Sessions waiting on you](whats-new/2.0.0/agent-overview-awaiting.png)
- **Peek at what an agent changed — the Inspector** — Click any session and an Inspector opens showing exactly what that agent touched this turn: the files it edited, wrote, or read, each with a +/− diffstat and an expandable inline diff, plus its last question and your last reply in full. One click to focus the terminal pane, snooze the card for 5 minutes, or mark it seen — and the whole thing is keyboard-drivable. ![Session Inspector with file diffs](whats-new/2.0.0/agent-overview-inspector.png)
- **Turn agent telemetry on with one checkbox** — Flip "Enable telemetry collection" in Settings → Agent Overview and BorgDock wires the small OpenTelemetry block into your `~/.claude/settings.json` (backing up the original first) so Claude Code streams events to BorgDock over loopback — nothing ever leaves your machine. A live health row shows whether the endpoint is up and how long ago the last event arrived; switch it off and BorgDock removes only the keys it added. ![One-click telemetry setup](whats-new/2.0.0/agent-telemetry-setup.png)
- **Group your agents the way you think about them** — Group sessions by repo, status, worktree, or context use — so you can spot which agents are about to run out of room — or sort by most-recent activity. The layout tightens as the sessions pile up, quiet ones drop into a collapsed Idle rail, and anything untouched for 24 hours tucks itself away behind an "archived" link so the view stays focused on what's live. ![Grouped agent dashboard](whats-new/2.0.0/agent-overview-grouping.png)
- **A Focus tab that tells you what to look at next** — The new Focus tab leads with "N pull requests need your attention," ranked by readiness, CI state, and review signals, plus a one-click Start Quick Review to blast through your queue. Each PR is a clean ranked row — its position, a score ring, why it surfaced, and a live status — and when nothing needs you, you get calm instead of noise. ![Focus tab](whats-new/2.0.0/main-window-focus.png)
- **Work Items, now a real 3-pane workspace** — Triage Azure DevOps work the way you triage PRs, right in the main window: your favourite and personal queries on the left, the matching items in the middle, and the full work item on the right. Click the title to rename it, click any chip to change state, priority, assignee, or iteration, and your edits save themselves a moment later with a quiet "Saved" (and a Retry button if a save ever fails) — no Save button to hunt for, no modal. ![Work Items 3-pane workspace](whats-new/2.0.0/main-window-workitems.png)
- **A dense, filterable Work Item palette** — Press `Ctrl+F9` and the palette is a proper power-user surface: type naturally — `@koen`, `state:active`, `type:bug`, `iter:R5` — and each operator turns into a live chip while the list narrows instantly. One-click filter chips and group-by buttons slice a long query in a second, and every row is packed with at-a-glance signal: priority bars, a type glyph, comment count, a coloured state pill, and the assignee's avatar. ![Work Item palette](whats-new/2.0.0/workitem-palette.png)
- **Every PR action, one click away** — A sticky action bar pinned just under the header keeps Merge, Open in Browser, Copy Branch, Checkout, Mark Draft/Ready, Bypass Merge, and Close PR available from any tab — no more scrolling back to the Overview to act on a PR. A persistent checks strip sits right above the tabs and shows, at a glance, whether your builds are still running, failing, or all green, with a tap to jump straight to the Checks tab. ![Sticky PR action bar and checks strip](whats-new/2.0.0/pr-detail.png)
- **One Discussion timeline for every PR** — Reviews, plain comments, and code-anchored conversations now live together in a single chronological Discussion tab, replacing the old separate Reviews and Comments tabs. Filter chips narrow to just reviews, just comments, or just on-code threads; each code thread shows the exact `file:line` snippet it's attached to; and you can resolve or unresolve a thread right from the card. ![Unified Discussion tab](whats-new/2.0.0/pr-discussion.png)
- **Review without leaving the PR** — A single composer lets you leave a plain comment or submit a full review as Approve, Comment, or Request changes, and it opens both from the Discussion tab and right inside the Files diff toolbar — so you can react to the exact code you're looking at. No more bouncing out to the browser just to drop an approval. ![Inline review composer](whats-new/2.0.0/pr-composer.png)
- **Code threads, right in the diff** — Review conversations now appear inline beneath the exact diff line they comment on in the Files tab. Jump to a thread from the Discussion timeline and the Files tab scrolls to the file, highlights the line, and expands the thread for you — read the full reply chain, resolve, or reply without losing your place. ![Code thread anchored in the diff](whats-new/2.0.0/pr-inline-thread.png)
- **A finished PR finally reads as done** — When a PR is merged or closed, the window celebrates it in place: a card at the top of the Overview with the branch arrow and how long ago it happened, a Merged or Closed pill in the header, and the open-only Merge / Bypass / Draft buttons quietly disappear. No more staring at a Merge button on a PR that already shipped. ![In-panel merged state](whats-new/2.0.0/pr-merged.png)
- **Settings has its own window now** — Your settings open in a roomy, resizable window with a navigation rail grouped into Data sources, Application, AI, and System, a breadcrumb across the top that always tells you where you are, and far more room to actually read and change things. It remembers the last section you had open, and links from elsewhere in the app jump you straight to the right place. ![Dedicated Settings window](whats-new/2.0.0/settings-window.png)
- **Search every setting** — Stop hunting through sections for one toggle. Press `Ctrl+K`, type what you're after, and BorgDock searches across every field by label, hint, and keywords. Pick a result and it takes you straight to that section, scrolls the exact field into view, and gives it a brief highlight pulse so you can't miss it. ![Settings search](whats-new/2.0.0/settings-search.png)
- **Maintenance & diagnostics, all in one place** — A new Maintenance section gathers the housekeeping: clear the cache (it shows you how much space it's using), prune worktrees whose PRs already merged, replay the welcome wizard, or reset everything to defaults. When something feels off, run a one-click self-test that checks your GitHub auth, Azure CLI, and cache and shows a pass/fail breakdown, copy a diagnostics blob, or jump straight to the log folder. ![Maintenance and self-test](whats-new/2.0.0/settings-maintenance.png)
- **Add repos by scanning a folder** — Adding repos no longer means typing `owner/name` by hand. Point BorgDock at a parent folder and it walks the directory tree to discover every git repo, reads each origin remote to figure out owner/name automatically, and shows you a checklist of what it found with the repos you already track filtered out — tick the new ones and add them all at once. ![Scan a folder for repos](whats-new/2.0.0/settings-repo-scan.png)
- **Notifications you can act on** — Every BorgDock alert now arrives as one polished toast near the tray, with a coloured severity stripe and icon, a clear title and body, and one-tap action buttons — Open PR, Fix with Claude, Merge, Start review. Click the card to jump to the PR, hover to pause the auto-hide so a card never vanishes while you're reading, and dismiss any single card with the X. Up to three stack at once. ![Interactive notification toasts](whats-new/2.0.0/notify-toasts.png)
- **Merge celebrations** — When one of your PRs lands, BorgDock celebrates with you: a gold "Merged" toast with a shimmer sweep, a pulsing glow, and a little rocket — plus an optional tada sound you can toggle under Settings → Notifications. An easy, satisfying signal that your work just shipped. ![Merge celebration toast](whats-new/2.0.0/notify-merge-celebration.png)
- **Copy a file path straight into your Claude prompt** — Hover or select any row in the file palette and a copy button puts that file's repo-relative path on your clipboard; prefer the keyboard? `Ctrl+C` does the same, with a green "Copied relative path" in the status bar. Right-click any row for Open in new window, Open containing folder, and Copy relative path. ![Copy path from the file palette](whats-new/2.0.0/file-palette.png)

### Improvements

- **A real, resizable window — the docked sidebar is gone** — BorgDock no longer clamps itself to the edge of your screen and slides away the moment you click elsewhere. It's a normal window you can drag anywhere, resize, minimize, and maximize, and it remembers its size and position between launches. Summon it from anywhere with `Ctrl+Win+Shift+G` — one key shows it, focuses it, or hides it — and closing the window tucks it to the tray so polling keeps running in the background. ![The main BorgDock window](whats-new/2.0.0/main-window-prs.png)
- **Lighter, faster GitHub polling — and you can watch the budget** — Each polling cycle used to fan out roughly twenty-two REST requests per repo; now it's a single GraphQL call that pulls every open PR, its check rollup, the latest reviews, and the counts all at once. Settings → GitHub shows your REST and GraphQL quotas as separate live gauges (GitHub tracks them as independent pools) that shift green → amber → red, so you can tell at a glance whether your poll interval is sustainable. ![GitHub rate-limit gauges](whats-new/2.0.0/settings-rate-limit.png)
- **SQL: instant results, even for huge queries** — The results grid is now virtualized, so a query that returns ten thousand rows opens, scrolls, and responds to clicks just as snappily as one that returns ten. The old hard 30-second query cap is gone too, so your slow reports and heavy aggregations finally get the time they need. ![Virtualized SQL results](whats-new/2.0.0/sql-results.png)
- **SQL: honest row counts for writes** — Run an `UPDATE`, `INSERT`, `DELETE`, `MERGE`, or DDL statement (or select part of your query and hit `Ctrl+Enter`) and BorgDock now tells you plainly how many rows it affected — a green "42 affected" pill and "42 rows affected · 18 ms" — instead of the confusing empty grid you used to get. ![Rows-affected in the SQL window](whats-new/2.0.0/sql-rows-affected.png)
- **A clearer SQL connection editor** — Each saved connection shows its server, database, and auth mode at a glance with a status pill, and the Add/Edit dialog lets you test the connection right there before saving, with a clear Connected or error result. Windows and SQL Server auth switch the form for you, and you can show or hide the password while typing. ![SQL connection editor](whats-new/2.0.0/settings-sql-connection.png)
- **Recent releases in Settings → Updates** — The Updates section now shows your three most recent releases inline — each with its version, a one-line summary, and date — and clearly marks the one you currently have installed, alongside a live current-version badge and quick links to the release notes and the GitHub releases page. ![Recent releases in Updates](whats-new/2.0.0/settings-updates.png)
- **Single-click to preview, double-click to open** — Browsing the file palette is calmer now: a single click selects a row and shows its contents (or diff) right in the preview pane instead of spawning a separate window, and a double-click opens the dedicated viewer when you want one. Long files scroll properly in the preview pane, too. Reach the palette any time with `Ctrl+F8`. ![Inline file preview](whats-new/2.0.0/file-palette-preview.png)

### Bug Fixes

- Pop-out windows (PR detail, work item, SQL, Agent Overview, Settings) now stay hidden until their content has painted — no more split-second flash of a blank, wrongly-sized window — and reopen at the exact size and position you left them, on the right monitor even on a multi-display, high-DPI setup.
- Refreshed BorgDock app icon — a sharper purple-gradient pulse-waveform mark across the taskbar, Alt+Tab switcher, and tray.
- The system tray now opens the main window on left-click (it used to toggle the flyout, which surprised people), and the right-click menu gained a direct Agent Overview entry.
- Smarter palette and SQL hotkeys (`Ctrl+F7`/`F8`/`F9`/`F10`): one press hides a focused palette, raises a buried one to the front without wiping what you typed, or opens it fresh — and they open faster because the window is no longer rebuilt each time.
- Markdown links inside a PR (description, comments, reviews) now open in your OS browser instead of hijacking the in-app webview.
- Cancelled CI checks are treated as non-blocking and shown with their own count instead of dragging a PR's status red, and the Checks tab pins an "In progress" group at the top so running checks are easy to spot.
- GitHub's still-computing "unknown" mergeable state is no longer treated as a conflict, so PRs stop briefly flashing a false merge-conflict indicator right after an update.
- Adaptive polling and the low-rate-limit warning now watch both your REST and GraphQL quotas, so BorgDock backs off if either pool runs low.
- Notifications no longer appear twice (a StrictMode double-listener race), and the flyout reliably closes when it loses focus, including when it's hidden externally.
- The Run-at-startup toggle now actually registers and unregisters BorgDock with the OS, and a Test notification button in Settings fires a real toast so you can confirm notifications work.
- Theme is respected consistently across every window — including Agent Overview — and follows your OS preference live when it changes.
- The toggle-switch knob is visible again in its on-state and properly centred, and long session labels, titles, and branch names truncate cleanly so cards never overflow.

## 1.2.0 — 2026-04-30

### New Features

- Inline diff in the file palette — Selecting a changed file now renders the diff right inside the palette window. Toggle vs HEAD / vs main, switch between Unified and Split views (Ctrl+/), step through hunks with Prev / Next, copy the patch, or pop the diff out into a real file viewer window if you want to keep reading while you keep navigating.
- Find in file — Press Ctrl+F inside the palette's preview pane to open a find strip. The match counter shows your position, Enter / Shift+Enter step through matches, Esc closes the strip without closing the palette. Matches highlight inline alongside syntax colors.
- Scope chips in palette search — A chip strip above the search input lets you flip between All / Changes / Filename / Content / Symbol. The chip is the source of truth for what you see — clicking Changes hides results, clicking Filename / Content / Symbol hides the Changes section. Typing `>` or `@` still works as a keyboard shortcut to flip the chip.
- Worktree change-count badges — Each worktree row in the Roots column shows how many uncommitted files it has so you can spot which trees have work in progress at a glance. Counts refresh on window focus and when you switch active root.
- Status bar at the bottom of the palette — Shows the active root, indexed file count, current change count, and total +/- across visible groups. Keyboard hints (↑↓, Enter, Tab, Ctrl+/, Esc) live on the right so the shortcuts are always one glance away.
- SQL editor with schema autocomplete — The query editor is now CodeMirror-based with proper syntax highlighting, schema-aware autocomplete (table names, column names, even joining tables in your FROM clause), and Tab / Shift-Tab navigation through the completion popup. Schema is cached locally so suggestions appear instantly the next time you open the window.
- SQL snippets rail — Save the active query as a named snippet, load it back, star favorites, rename, duplicate, and delete. The rail is collapsible and resizable; snippets persist across sessions.
- Merge celebrations — When a PR you're tracking lands — whether you merged it from BorgDock, your teammate merged it on GitHub, or it merged through the flyout — you get a celebration animation with a satisfying tada sound. Toggle the sound under Settings → Notifications.
- Worktree-aware diff overlay — The worktree palette now has a Worktrees / Changes tab strip; the Changes tab opens an inline diff overlay against HEAD or the merge base, so you can review what's about to ship without leaving the palette.
- Streamlined PR cards — PR cards now hover-reveal their action bar instead of cluttering the row with always-visible buttons. The flyout uses a "smart primary" action that adapts to context: Merge when the PR is ready, Review when you're being asked, etc.
- PR detail redesign — The PR detail window adopted the streamlined design: header now hoists author, branch, dates, and review score into a single panel; the review composer moved to the Files tab next to the diff so you can comment as you read.
- Refresh button in the flyout — Manual refresh with a spinning icon while the fetch is in flight.
- Add and remove custom palette roots without leaving the window — `+` button in the toolbar opens the directory picker, dashed "Add directory…" button at the end of the Custom dirs section, `×` on a row removes that root.
- Cross-window notification toasts — Pop-out windows now surface their toasts in the main sidebar instead of swallowing them, so notifications you trigger from a detail or work-item window still show up where you're watching.

### Improvements

- File palette window default size is now 1280×760 and user-resizable.
- Per-file +N / −N stats in the Changes section, with totals in the section header.
- vs HEAD / vs main / Both tri-toggle in the Changes section replaces the older paired collapse buttons.
- Sidebar docks flush to the screen edge — The window shadow that used to leave a one-pixel gap is gone; the dock edge is the screen edge.
- Sidebar opens on your primary monitor — Used to attach to whichever monitor was last active; now it goes where you expect.
- Auto-detect merge method on GitHub — If your repo only allows squash, BorgDock no longer fails with a 405; it picks the available method instead.
- SQL window has a brand icon, syntax highlighting in the editor, a "New query" affordance, and shows the Ctrl+F10 keyboard shortcut in the title bar.
- Run-selection works correctly in the SQL editor — Select a portion of your query and Ctrl+Enter executes just that part. (Polished and now robust.)
- Worktree palette polish — Folder and editor actions actually work; visuals match the streamlined design.
- Per-PR refresh after action — Merging, closing, marking draft, or submitting a review now refreshes that one PR immediately instead of waiting for the next polling cycle.
- Faster cold-cache palette feel — File-index cache landing is groundwork for further polish (a persistent SQLite cache for the file index is designed and ready to ship).
- Settings: new "Play merge celebration sound" toggle under Notifications.

### Bug Fixes

- SQL autocomplete now actually fires column suggestions from the table named in your FROM clause — the source was wired up but the override registration was incorrect, so completions always fell back to keyword-only.
- SQL identifier quoting respects MSSQL bracket form (`[name]`) instead of using ANSI double-quotes that SQL Server rejects.
- SQL editor typing lag eliminated — The schema autocomplete source was triggering a cascade of expensive recomputations on every keystroke.
- Schema cache write failures no longer poison the fetch path — A failed `cache_save_sql_schema` used to bubble up and abort the whole schema refresh.
- File palette Add Directory dialog now opens — The palette window's capability file was missing a grant for the dialog plugin, so the "Add" button silently did nothing.
- File palette: cancellation closure threaded through search instead of the prior global flag, eliminating a race when switching roots mid-search.
- File palette: drive-letter paths normalize case-insensitively on Windows so two roots that differ only by `C:` vs `c:` aren't double-listed.
- Theme accessibility — `--color-text-muted` darkened to pass WCAG 2.1 AA contrast.
- Polling resilience — GitHub polling now waits for app init to complete before firing its first request, avoiding a noisy "not ready" error in logs on slow startups.
- Wizard: Access Token method-picker subtitle disambiguated so the choice is clear during onboarding.
- Onboarding store guards against missing Tauri runtime so the persisted-state hook doesn't throw in dev / test contexts.
- File viewer: classes renamed from `fv-*` to `bd-fv-*` to match the rest of the codebase's namespace.
- File viewer's split layout remembers your choice across sessions and opens at a balanced 50/50 split.
- Flyout cancellation guard on init — A blur during palette-open used to cause a stale-state warning; the cancelled-flag pattern now matches the rest of the windows.
- Work-item detail invoke effect cancellation guard — Same fix applied to the work-item detail window.
- ClaudeReview count badge styled as a Pill instead of a non-existent Chip.
- PR action bar restored — The "Resolve Conflicts" button is always visible when relevant; comment counts render correctly; layout no longer collapses on narrow widths.
- Flyout's hover-revealed Fix / Monitor row actions restored after a regression in the streamlined redesign.
- PRCard keyboard activation works on the review-pill, closed, and worktree branches; tests now cover those.
- FeatureBadge dismissal works again, and the focus-count badge has tests covering the dismiss flow.

## 1.1.0 — 2026-04-23

### New Features

- Tray-first workflow — BorgDock now stays out of your way by default. The sidebar no longer auto-opens on launch; the tray icon is your constant presence. Use `Ctrl+Win+Shift+F` (configurable in Settings) to pop up the tray flyout for a quick glance, or `Ctrl+Win+Shift+G` to summon the full sidebar when you want to dig in. Right-click the tray for Show flyout / Show sidebar / Settings / What's new / Quit.
- In-app notification toasts — Notifications now appear as styled BorgDock toasts near the tray instead of landing in Windows Action Center. Each toast shows title, severity, and inline action buttons (Fix with Claude, Open) so you can react without opening the sidebar. Toasts auto-hide after 7 seconds, pause on hover, and stack up to three when multiple events fire close together.
- First-run setup wizard as a modal — New users see a centered modal wizard on first launch instead of the docked sidebar; subsequent launches go straight into the tray-first experience.
- Changes section in the file palette — Press `Ctrl+F8` and you'll see modified/added/deleted files from the current worktree grouped at the top of the results, before any search query. Jump from palette to diff without context-switching.
- Worktree-aware PR checkout — Checking out a PR now honors the correct git worktree and preloads its baseline for the file viewer, so you see the exact change set instead of raw file contents.
- Deep-linkable file viewer — The file viewer can open with a specific baseline via URL query param, making viewer windows shareable across palette → viewer handoffs.

### Improvements

- BorgDock brand — The product is now BorgDock (renamed from PRDock). Tray icon, settings, logs, and AppData paths all follow the new name.
- Faster file palette startup — File index now persists across sessions in a SQLite-backed cache with in-flight deduplication, so the palette opens instantly on repeat use instead of rescanning your worktrees every time.
- DPI-correct flyout positioning — The flyout now sits cleanly above the taskbar at any display scale. No more slight overlap at 125% / 150% scaling on Windows.
- Tray icon shows a loading state — While BorgDock fetches your PRs on startup, the tray icon gently breathes with a "BorgDock — loading…" tooltip. You can tell at a glance whether data is current.
- Cross-platform tray positioning — On macOS and Linux (GNOME/Ubuntu), the flyout now anchors to the top-right near the menu bar/indicator area. Windows keeps its bottom-right anchor.
- Debounced Azure DevOps settings — Connection fields now debounce as you type, and a new "Open Settings" shortcut jumps directly to the ADO section.
- Polling resilience — When a poll fails, previously-fetched check statuses are preserved instead of being cleared. Your PR list stays informative through transient network hiccups.
- Configurable flyout hotkey — The flyout's global shortcut is now user-configurable alongside the existing sidebar hotkey in Settings → Appearance.
- Marketing site rebuilt — The public site is now a typed Astro + React project with design-system-aligned mockups and mobile-responsive layouts.
- Release pipeline modernized — Releases now run on GitHub-hosted runners with the Tauri updater v2 format, simplifying the updater plugin and removing CI cruft.

### Bug Fixes

- Split view in the file viewer now remembers its choice across sessions and opens at a proper 50/50 layout instead of an unbalanced default.
- File palette search results scroll correctly when long, and favorites are used as the default root when available.
- Corrupt file-palette cache database is auto-quarantined and rebuilt instead of breaking palette load.
- File palette's selected index now correctly offsets when the Changes section is present, so arrow-key navigation lands on the right row.
- Palette focus handoff is driven from the frontend handshake, avoiding a race that could leave palettes out of focus on open.

## 1.0.16 — 2026-04-22

### Bug Fixes

- Syntax highlighting works in installed builds — Tree-sitter grammars were silently failing to load in packaged releases because the app's Content Security Policy blocked WebAssembly compilation. The CSP now allows `wasm-unsafe-eval` so diffs, the file palette preview, and the file viewer all render with proper syntax colors again.

## 1.0.15 — 2026-04-22

### New Features

- **File palette (Ctrl+F8)** — A new palette for finding files across your git worktrees and custom roots. Three search modes: filename search by default, `> foo` for content search (ripgrep-backed regex), and `@bar` to jump to a function/class/symbol via Tree-sitter. Arrow keys navigate; a live preview pane renders the file with syntax highlighting; F12 inside the preview jumps to the symbol's implementation; Enter pops out a dedicated viewer window. Favorites, collapsible roots, and remembered layout preferences round it out. ![File palette](whats-new/1.0.15/file-palette.png)
- Panic log for post-mortem crash diagnostics — Unexpected crashes now write a synchronously-flushed stack trace to `%APPDATA%\BorgDock\logs\borgdock-panic.log`, so you can share the file if BorgDock ever disappears on you.

### Improvements

- **Run only the highlighted SQL** — Select a portion of your query and hit Run (or Ctrl+Enter) to execute just that part. Perfect for multi-statement scripts or trimming a WHERE clause to check the broader result. ![Run selected SQL](whats-new/1.0.15/sql-run-selection.png)
- SQL window has a taskbar entry and shows up in Alt-Tab — The SQL runner is now a real first-class window instead of a pop-out that vanishes from window switchers.
- **Confirm before Bypass Merge** — The PR detail window now asks for confirmation before bypassing required checks on a merge, so a stray click can't silently override branch protection. ![Bypass merge confirm dialog](whats-new/1.0.15/bypass-merge-confirm.png)
- Smarter row selection in SQL results — Click a selected row a second time to deselect it, or click anywhere outside the results to clear all row selections.
- Stronger syntax highlighting — Tree-sitter runtime upgraded to 0.26, and every grammar (TypeScript, Rust, C#, SQL, YAML, TOML, JSON, and more) is now compiled from source, fixing cases where files silently fell back to plain text.

### Bug Fixes

- SQL queries on spatial columns no longer crash BorgDock — Querying tables with `geography`, `geometry`, or `hierarchyid` columns (common in certain views) used to abort the whole app because Tiberius panics on unsupported SQL Server types. BorgDock now catches the panic and returns a friendly error suggesting you avoid `SELECT *`.
- File palette previews UTF-16 SQL Server scripts as text — `.sql` files saved from SSMS are UTF-16 encoded. The preview pane now decodes them correctly instead of treating them as binary.

## 1.0.14 — 2026-04-20

### New Features

- **Azure CLI authentication for Azure DevOps** — Connect to Azure DevOps using your existing `az login` session instead of minting and rotating Personal Access Tokens. Settings → Azure DevOps has a new auth-method toggle that defaults to Azure CLI when `az` is installed on your machine; BorgDock fetches a fresh bearer token on demand and transparently refreshes it when it expires. If you already have a PAT configured it keeps working unchanged — the PAT flow is still available for anyone without `az` installed. ![Azure CLI auth in settings](whats-new/1.0.14/azure-cli-auth.png)

## 1.0.13 — 2026-04-16

### Bug Fixes

- **Worktree palette is styled again** — The Ctrl+F7 worktree palette shipped as unstyled raw HTML in v1.0.11 and v1.0.12: plain black text on white, no rows, no icons, no layout. Root cause was that the palette's stylesheet was stored as a React `<style>{...}</style>` child with a large inline string, and React 19 silently drops those in production builds. Moved the styles into a real `.css` file so Vite links them via `<link rel="stylesheet">`, which WebView2 always honors.
- **Theme respects your saved preference across all pop-out windows** — Pop-out windows (command palette, worktree palette, SQL, PR detail, work item detail, badge, flyout, What's new) were clobbering the user's saved `Light` / `Dark` preference on mount by re-reading the system preference and re-applying it — so if you picked Light on a dark-mode machine, every new window opened dark anyway. Removed the override; the HTML-level theme bootstrap (which already respects `localStorage`) is now the single source of truth for initial theme.

### Improvements

- **No more WebView2 right-click menu** — The default browser context menu (Inspect, Reload, Copy image address, …) no longer appears anywhere in BorgDock. Components that render their own context menus still work.

## 1.0.12 — 2026-04-15

### Bug Fixes

- **Auto-updates actually check the latest release** — Every BorgDock version since v1.0.8 silently failed to detect new releases. The updater asked GitHub for the full releases list and took the first entry with a `latest.json` asset, but GitHub's listing endpoint doesn't reliably sort by newest-first — duplicate tags and republished releases can bump an older version to the top. As a result the updater kept fetching an outdated `latest.json`, saw a version ≤ the installed one, and reported "You're on the latest version" forever. Switched to GitHub's canonical `/releases/latest` endpoint, which returns the single release GitHub marks as newest — plus added logging so the actual `current` vs `latest` versions are visible in `borgdock.log` for future debugging. ![Auto-update fix](whats-new/1.0.12/auto-update-fix.png)

## 1.0.11 — 2026-04-15

### New Features

- **"What's new?" window** — BorgDock now ships a dedicated release notes window that auto-opens the first time you launch a version with user-facing changes. It groups highlights by kind (New / Improved / Fixed), shows all missed releases in a collapsible accordion, and remembers what you've already seen. Reachable any time from the tray menu and Settings → Updates → "View release notes". ![What's new window hero](whats-new/1.0.11/whats-new-window.png)
- **Close PRs from the detail panel** — Stop hopping to the browser for dead PRs. The PR detail window now has a Close PR button that closes the pull request and auto-refreshes the list so you don't have to re-poll. ![Close PR button](whats-new/1.0.11/close-pr.png)
- **Inline Fix-with-Claude on failing checks** — Failing check rows in the PR detail window now have a Fix with Claude button right there. One click spins up a worktree, generates a prompt from the check log, and launches Claude Code — no more scrolling up to the global button. ![Inline Fix with Claude](whats-new/1.0.11/fix-with-claude.png)
- **Tray flyout** — Left-click the system tray icon to pop up a rich flyout panel above the taskbar with your PR list, per-PR status, inline Fix and Monitor actions, and a direct path to expand the sidebar. No more opening the main window just to see what's happening. ![Tray flyout popping up above the system tray](whats-new/1.0.11/tray-flyout.png)
- **Floating badge is back** — The ambient floating badge is back, now as an optional companion to the tray flyout. Enable it in Settings → Appearance and pick from five styles (Glass Capsule, Minimal Notch, Floating Island, Liquid Morph, Spectral Bar). Drag it anywhere on your screen, click to expand the sidebar, expand it inline to see your full PR list. ![Floating badge glass capsule](whats-new/1.0.11/floating-badge.png)
- SQLite PR cache with startup hydration — fresh launches now load your last-seen PR list instantly from a local cache while the real data fetches in the background.
- Tactile button system — every button has pointer-cursor and press-feedback states so clickable vs non-clickable is unmistakable.
- Azure DevOps HTTP proxy via Rust — ADO calls route through a Rust reqwest proxy so CORS no longer blocks attachments, avatars, or signed queries.

### Improvements

- Keyboard shortcuts toggle their windows — Ctrl+F7 (worktrees), Ctrl+F9 (command palette), and Ctrl+F10 (SQL) now open on first press and close on the second press.
- Every pop-out window (PR detail, work item detail, What's New, SQL, worktree palette) now uses the same custom draggable title bar with matching minimize / maximize / close controls — the native OS title bar has been retired from every pop-out.
- Tray tooltip surfaces live open / failing / pending PR counts on hover.
- Sidebar position clamps to monitor bounds so it never drifts off-screen on multi-monitor setups.
- GitHub check runs are paginated (>100 checks per ref are now visible) and API errors surface the actual error body instead of a generic "request failed".
- Virtualized CI log viewer — large Playwright / CI logs no longer lock up the app when scrolled.
- Debounced badge / flyout updates and memoized PR card selectors cut background CPU usage significantly.
- Tray icon renders from a single shared brand waveform constant so every state stays pixel-identical.

### Bug Fixes

- **Credentials survive reboots** — GitHub, Azure DevOps, Claude API, and SQL passwords now live in the native OS keyring (Windows Credential Manager / macOS Keychain / libsecret) instead of in-memory only. No more re-authenticating after every restart. ![Credentials in Credential Manager](whats-new/1.0.11/credentials-keyring.png)
- PR detail pop-out no longer hangs on creation or produces a blank white window on Windows.
- Settings flyout no longer deadlocks on the worktree-prune dialog ("Maximum update depth exceeded" loop).
- Notifications fire even when the sidebar is auto-hidden.
- SQL queries now hydrate their password from the keychain before executing — fixes the "password is null" cold-start error.
- External links in review comments and PR descriptions open via the system browser and HTML in markdown renders correctly instead of showing as raw source.
- Floating badge window no longer clips when expanding upward.
- Settings writes are atomic with backup fallback on crash mid-save.
- Resolved 45+ pre-existing strict-mode type errors, lint warnings, and flaky tests so `npm run build` and `npm run lint` exit cleanly.

## 1.0.10 — 2026-04-01

### New Features

- **Actionable OS notifications** — Toast notifications now include **Merge**, **Approve changes**, and **Bypass Merge** buttons so you can act on PRs directly from the notification without opening the app.
- **Click notifications to open PR details** — Clicking any OS toast notification now opens the PR detail window for that pull request.

### Improvements

- **SQL runner shows all result sets** — Running multiple SQL statements now displays all result sets as labeled, stacked sections instead of only the first one. Selection and copy work across all result sets.

## 1.0.3 — 2026-03-10

### Improvements

- **Notifications now appear at the top-right of your screen** — The notification bubble has moved from the bottom-right to the top-right corner, making it much harder to miss. It's also larger and bolder, with a colored severity accent strip, bigger icons, and a stronger shadow for maximum visibility.

## 1.0.2 — 2026-03-10

### Bug Fixes

- **Notification windows are no longer transparent** — Floating notifications and badge toasts now have a solid background instead of being see-through, so they're readable regardless of what's behind them.

## 1.0.1 — 2026-03-10

### Improvements

- **Theme-aware tray icon** — The system tray icon now automatically switches between light and dark variants to match your current theme, so it always looks right on your taskbar.
- **Full brand icon set** — Added a complete set of BorgDock icons (brand, dark, light, favicon, and transparent mark) in SVG and PNG at multiple sizes for a polished identity across all contexts.

## 1.0.0 — 2026-03-10

### New Features

- **Multi-signal merge readiness indicators** — PR cards now display multiple signal indicators (CI status, reviews, conflicts, draft state) at a glance, replacing the old single-score ring with a richer, more informative view.
- **Squash & merge from the sidebar** — Merge PRs directly from BorgDock with one click. The PR list auto-refreshes after the merge completes.
- **Toggle draft / ready for review** — Switch a PR between draft and ready-for-review without leaving your desktop.
- **In-app notification bubbles** — Notifications now appear as polished in-app bubbles with smooth fade-and-slide animations, replacing the old OS toast popups.
- **Expandable floating badge** — The floating badge can now expand to show your full PR list, so you can check statuses without opening the sidebar. It also supports upward expansion for bottom-of-screen placement.
- **Manual refresh button** — A refresh button in the sidebar title bar lets you trigger an immediate data update anytime.

### Improvements

- **Polished animations throughout** — Sidebar slide-in, PR card expand, dialog entrances, badge fade, tab switching, and status dot pulse all have smooth, consistent motion powered by a centralized animation system.
- **Better status color contrast** — The yellow/orange status color has been tuned for better visibility next to red indicators.
- **Customizable indicator style** — Choose between different indicator display styles in Settings, with live preview as you switch.
- **Crisp SVG readiness icons** — Merge readiness icons now use sharp SVG paths with animated spinners for in-progress states.
- **Badge showcase mode** — Launch with `--showcase` to preview all floating badge variants side by side.

### Bug Fixes

- Fixed floating badge drifting out of position when expanding upward.
- Fixed Markdown pipe tables not rendering correctly in review comments.
- Fixed merge using the wrong strategy — now correctly uses squash merge to match repository settings.
- Removed a redundant "CHECKS" section that appeared in expanded PR cards.

## 0.0.9 — 2026-03-09

### New Features

- **Customizable floating badge styles** — Choose from 5 different floating badge designs (minimal, detailed, dot, icon-only, and compact) to match your desktop aesthetic.

### Improvements

- **Markdown tables in review comments** — AI review comments containing tables now render as proper formatted tables instead of raw Markdown syntax.
- **Sortable review comments** — Review comments can now be sorted by severity, file, or line number, making it easier to triage code review feedback.

## 0.0.8 — 2026-03-09

### New Features

- **Resizable PR detail window** — The PR detail panel now defaults to 800px wide and can be resized up to 1200px, giving you more room to review code changes, checks, and comments.

### Improvements

- **Wider sidebar by default** — The sidebar now starts at 800px wide (up from 420px) and can be expanded up to 1200px via the settings slider, so you can see more PR detail at a glance.
- **Faster "Fix with Claude" launch** — Worktree setup, file fetching, and log fetching now run in parallel, cutting the wait time before Claude Code opens.
- **Better worktree handling** — Existing worktrees are reused instead of failing, and the branch is always pulled to latest before launching Claude.

### Bug Fixes

- **"Fix with Claude" now works** — Fixed two invalid CLI flags (`--cwd` and `--prompt-file`) that prevented Claude Code from launching. The button now correctly opens a new terminal tab with Claude ready to fix your CI failures.
- **Auto-update now detects new versions** — Update checks were silently failing because the GitHub token wasn't being passed to the update checker. Private repo releases are now properly authenticated.
- **No more detached HEAD in worktrees** — Worktrees are now created with a proper local tracking branch instead of a detached HEAD state.

## 0.0.7 — 2026-03-09

### New Features

- **Monitor PR with Claude** — Launch a Claude Code session that watches your PR's CI pipeline, automatically fixes any failures, commits, pushes, and keeps checking until all checks pass. No more babysitting flaky builds.
- **Closed PRs filter tab** — A dedicated "Closed" filter lets you browse recently closed and merged PRs without cluttering your active PR list.
- **Playwright test failure parsing** — CI logs from Playwright test runs are now parsed and displayed with individual test names, browser info, error context, and a summary of passed/failed/flaky counts.

### Improvements

- **Smarter PR list ordering** — Your PRs always appear at the top, open PRs sort above drafts, and closed PRs are grouped at the bottom with a clear separator. At a glance, you can tell what's yours and what needs attention.
- **Visual "my PR" indicator** — Your own PRs now have an accent-colored left border so they stand out immediately in the list.
- **Redesigned PR detail window** — The detail view has been refreshed with improved layout and better AI review classification.
- **Copy for Claude auto-loads details** — The "Copy for Claude" button now automatically loads check details before copying, so you always get the full error context.

### Bug Fixes

- **Setup wizard no longer reappears after updates** — Previously, the first-run wizard would show again after Velopack auto-updates. This is now fixed.

## 0.0.6 — 2026-03-09

### Bug Fixes

- **Auto-updates now work correctly** — Fixed an issue where the update checker was pointing to the wrong GitHub repository, preventing automatic updates from being detected and installed.

## 0.0.5 — 2026-03-09

### New Features

- **Customizable global hotkey** — You can now record and assign your own keyboard shortcut to toggle the sidebar, right from the Settings panel.
- **Chromeless setup wizard** — The first-run setup experience now uses a sleek, borderless window that feels native to the app.

### Improvements

- **Releases are now auto-published** — Tags pushed to GitHub automatically build, package, and publish a full release with generated changelogs. No more manual uploads.

## 0.0.3 — 2026-03-09

### Improvements

- **Quick-action shortcut buttons on PR cards** — Checkout, open in browser, and other common actions are now just one click away directly on each PR card.
- **Reliable release pipeline** — The release workflow now runs on a self-hosted Windows runner with Velopack packaging, producing proper delta updates and Setup.exe installers.

### Bug Fixes

- Fixed an issue where fetching remote branches could fail silently during checkout.
- Fixed a false "you're on the latest version" message that appeared even when updates were available.

## 0.0.2 — 2026-03-09

### New Features

- **GitHub PR sidebar** — A docked desktop sidebar that monitors your GitHub pull requests in real time, with automatic polling and grouped-by-repo display.
- **Live CI/CD status** — See check suites and individual check runs directly on each PR card, with color-coded pass/fail indicators.
- **Failure log analysis** — When a CI check fails, BorgDock parses the logs and surfaces the relevant error so you can diagnose issues without leaving your desktop.
- **Claude Code integration** — Launch Claude Code fix sessions in isolated git worktrees directly from failed checks, with generated prompts and process tracking.
- **Claude review panel** — View AI-generated code review comments grouped by severity, rendered with full Markdown support.
- **Floating badge** — A minimal, always-visible status pill shows your PR health at a glance even when the sidebar is hidden.
- **Desktop notifications** — Get toast notifications when PR statuses change, checks complete, or reviews come in.
- **Settings flyout** — Configure repos, themes, polling intervals, notifications, and more from an in-app settings panel.
- **Setup wizard** — A guided first-run experience walks you through GitHub authentication and repository selection.
- **Light and dark themes** — Switch between carefully designed light and dark color palettes.
- **Auto-hide sidebar** — The sidebar smoothly animates out of view when not in focus, reclaiming your screen real estate.
- **Keyboard navigation** — Navigate between PR cards with keyboard shortcuts for a mouse-free workflow.
- **Worktree management** — Browse, inspect, and prune git worktrees created by Claude Code sessions.
- **Recently closed PRs** — Merged and closed PRs stay visible briefly so you don't lose track of recent activity.
- **Merge conflict indicators** — PRs with merge conflicts are clearly flagged so you know what needs attention.
- **Retry and rate limiting** — Automatic retry with exponential backoff, plus a live display of your GitHub API rate limit usage.
- **Atomic settings** — Settings are saved atomically with backup recovery, so a crash mid-save won't corrupt your config.
- **SQLite PR cache** — Previously fetched PRs load instantly on startup from a local cache while fresh data is fetched in the background.
- **Rich Markdown rendering** — Full AST-based Markdown rendering for review comments, with syntax highlighting and proper formatting.
- **PR detail view** — Drill into any PR to see commits, changed files, comments, and review threads.
- **Auto-start on login** — Optionally launch BorgDock when you sign in to Windows.
- **Auto-update** — Built-in update checking and installation powered by Velopack, with delta updates for fast upgrades.
