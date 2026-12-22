# K4: Repository workspace — plan

Status: approved by the owner on 22 December 2026 with the recommendations in [section 8](#8-decisions). W0 is in progress ([results](#10-w0-results)); W1 ([notes](#11-w1-notes)) and W2 ([notes](#12-w2-notes)) are implemented. Source: [improvement audit, K4](improvement-audit-2026-12-19.md#k4-repository-workspace). It builds on [Git integration](git-integration-plan.md) (B4) and [GitLab support](gitlab-integration-plan.md) (G5).

Statements about today's code were read from the code. Limits of GitHub and GitLab come from their documentation or from W0. Anything not verified is marked _(to check)_.

## 1. The problem and the goal

Teams keep many diagrams in one Git repository. The app opens them one file at a time, and "Propose change" makes one pull request per file. Changing a shared participant or an included style in ten files means ten rounds.

**Goal:** open a repository, find the diagrams, change several, review everything together, and propose it as **one commit in one pull or merge request**. All of it in the browser, with the token the person already has, and no server of ours.

**Who it is for:** a developer or architect with 10 to 500 PlantUML files in Git who does not want to clone the repository to fix diagrams.

**Not a goal:** a general Git client or code editor. Only PlantUML files are listed, and the app never pushes to the branch that was opened.

## 2. What exists to build on

| Part                      | Today                                                                                                                                                                                | What is missing                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| **Git hosts**             | One `GitProvider` interface for GitHub and GitLab: repositories, branches, one folder at a time, one file, one-file commit, pull and merge requests (`features/git/git-provider.ts`) | The whole file tree, reading many files, a commit with several files         |
| **Origin of a tab**       | `githubOrigin` on the tab keeps repository, branch, path and overwrite guard; it survives a reload                                                                                   | Nothing ties tabs from the same repository together                          |
| **Propose change**        | New branch, guarded commit, pull request, and follow-up commits to an open one (`git-propose.ts`)                                                                                    | Works on one file                                                            |
| **Upstream changes**      | Three-way merge of one file, with conflicts described by line (`git-upstream.ts`)                                                                                                    | Several files in one pass                                                    |
| **Includes**              | `!include` reads other files from the tab's repository, through the same client (`use-include-environment.ts`)                                                                       | It reads the host's version, not an edit in another tab; read once a session |
| **Rename and references** | Within one diagram (`semantic-symbol-provider.ts`, `SymbolReferencesPanel.tsx`)                                                                                                      | Across files                                                                 |
| **Review**                | Semantic groups for one diagram (`ReviewPanel.tsx`), and a summary per diagram for a multi-diagram document (`project-change-review.ts`)                                             | One review over several repository files                                     |
| **Team rules**            | `.plantuml-ultimate.json` and the ignore file are read by the CLI only (`packages/cli/src/rules.ts`, `ignore.ts`)                                                                    | The app does not know them. Only the CLI's `source.ts` needs Node            |
| **Folder documents**      | A folder with a `project.pumlproject` manifest, at most 200 diagrams                                                                                                                 | A plain folder of `.puml` files without a manifest                           |

**A repository is not a "project".** Our project format has a manifest, element identities, links and version history. A repository has only files. The workspace must not write a manifest or any other file of ours into someone's repository, so it becomes its own small model and does not extend `ProjectManifest`.

## 3. How it works for the user

1. **Open:** File → Open → "Repository from GitHub…" or "from GitLab…". Pick a repository and a branch with the picker that exists. Optionally limit it to a folder.
2. **Navigate:** a side panel lists the PlantUML files as a folder tree with a filter, the diagram type once it is known, and a mark on changed files. Choosing a file opens a normal tab.
3. **Edit:** exactly as today. A changed file is marked "changed" in the panel. "Discard change" goes back to the version from the host.
4. **Search:** text across all files, with results grouped by file.
5. **Review and propose:** "Review changes (3)" lists the changed files with the semantic review of each. Files can be left out. "Propose changes" makes one commit and one pull request.
6. **Continue:** later changes go to the same open pull request, as they do for one file today.

Closing the repository asks first when there are changes that have not been proposed.

## 4. Design

### 4.1 The model

A `RepositoryWorkspace` holds the host, repository, branch, the **commit it was opened at**, an optional folder, and the tree: path, blob ID and size for each PlantUML file. A set of changes sits on top: path, base blob, new text or "deleted".

- **The commit is fixed.** Everything is read at one commit, so files always belong together. "Refresh" moves to the newest commit.
- **Tabs stay the editor.** The text of an open file lives in its tab, and the change set is worked out from tabs plus closed files with changes. There is never a second copy of an open file's text.
- **Closing a changed tab keeps the change** in the workspace. This is new: today, closing a tab ends it.
- New code goes in `features/repository/` and loads on demand. `App.tsx` is at its size limit and the main bundle has about 2 KiB left, so only a menu entry and one hook may be added there.

### 4.2 Reading many files

| Host       | List all files                                                                                             | Read contents                                              | Limits that matter                                                                                                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **GitHub** | `GET git/trees/{commit}?recursive=1`: one request. At most 100,000 entries or 7 MB, then `truncated: true` | GraphQL, many blobs by ID in one query: 100 at a time      | 5,000 points an hour for GraphQL and 5,000 requests for REST; a query has 10 seconds. `isTruncated` must be checked for large files                                                        |
| **GitLab** | `GET repository/tree?recursive=true&pagination=keyset`, 100 a page. It gives no sizes                      | GraphQL `repository.blobs(ref, paths)`: 50 files at a time | On gitlab.com's Free plan 100 API requests a minute. A query has at most 10,000 characters, a complexity of 250 (200 without a token) and 20 MB, so size and path length limit a batch too |

So:

- **Listing is cheap, contents are not.** Opening a repository reads only the tree. Contents are read when a file is opened, or for the whole repository when search, checks or find usages need them, with progress and Cancel.
- **Bulk reading needs GraphQL on both hosts.** One request per file would take at least 3 minutes for 300 files on GitLab's Free plan; in batches of 50 it is 6 requests. If GraphQL is refused, the app falls back to one request per file and says that it is slower.
- Requests run at most 6 at a time, respect `Retry-After`, and stop with a clear message at a rate limit. What is already read stays usable.
- **Contents are cached in memory by blob ID.** The same ID always means the same text, so Refresh reads only what changed. Nothing is cached on disk in the first version ([decision 3](#8-decisions)).
- **Limits:** 1,000 PlantUML files and 20 MB of text for each workspace, and 1 MB for each file, as today. Over that, or when the tree is truncated, the app asks for a folder.

**Speed is not the problem.** On this repository the CLI's `check` parsed 139 diagrams in about one second, of which about 0.3 s was starting Node. Indexing still belongs in small steps so that typing stays smooth.

### 4.3 One commit with several files

**GitHub (REST):** create a tree on top of the base tree, create a commit with it, then create the new branch at that commit. For a follow-up commit, move the branch with `force: false`, which GitHub refuses if somebody else pushed. W0 confirmed both. GraphQL's `createCommitOnBranch` does the same in one call with `expectedHeadOid`; REST comes first because it can create the branch at the finished commit, so there is never an empty branch to clean up.

**GitLab:** one call to the Commits API with several `actions` (create, update, delete, move). Each action carries `last_commit_id`, as the app already sends for one file. GitLab's documentation does not say that one outdated file stops the whole commit _(to check against gitlab.com)_. The tree does not contain `last_commit_id`, so it must be read for each changed file before committing.

**Before every commit** the app compares each changed file's blob on the branch with the one it started from. If something moved, nothing is written, and every affected file goes through the three-way merge that exists. The person sees one list: merged, conflict, or deleted on the host.

This is a new `commitFiles` in `GitProvider`. The one-file path stays as it is until the new one has proven itself.

### 4.4 Rename and find usages: what is safe

This is the hardest part to get right. In PlantUML **nothing connects two files except `!include`**. A participant called `Orders` in two files may be the same system or not, and no parser can tell.

- **Find usages** shows the open diagram's own uses first, then "Same name in other files", marked as a guess, with the diagram type and the line.
- **Rename across files** changes the current diagram and lists the other files with checkboxes. Files connected through `!include` start checked, all others unchecked. Every file then goes through that diagram type's own rename function, never through text replacement, and any file whose result does not parse is left out with a reason.
- **Moving or renaming a file** updates the `!include` lines that point to it. Those links are exact, so this is reliable and useful early.

### 4.5 Includes

Inside a workspace, `!include` must see edited text from the workspace before the host's version, otherwise a changed style file does not show in the diagrams that use it. `IncludeFileScope` already has a `version` for this; folder documents use it. The panel can then show "Included by 12 files", which tells you what a change affects.

### 4.6 Checks with the team's rules

`checks.ts`, `rules.ts` and `ignore.ts` move out of the CLI into a shared package, and the CLI keeps reading files its own way. The app then reads `.plantuml-ultimate.json` from the opened commit and shows findings for the whole repository, with the same codes as in CI. The CLI's tests must pass unchanged, which proves that the move changed nothing.

### 4.7 Storage, privacy and security

- **Unproposed changes must survive a reload.** Open tabs already do. Changes in closed files go into the same recovery record: only changed files, never the whole repository. Browser storage is limited, so a failed save must be visible, as it is today.
- **The token stays where it is.** It is never part of the workspace, recovery or messages. Private repository text stays in memory, except for changed and open files.
- **Everything from a repository is untrusted:** paths with `..` or control characters are refused (`validateProjectPath` is too strict here: it also refuses names that are fine in Git), symbolic links and submodules are not followed, names are shown as plain text, and drawings go through the sanitiser as today.
- **No new hosts.** GitHub's archive download redirects to `codeload.github.com`, which the content security policy blocks and which does not allow requests from our origin, which is one more reason to read blobs instead.
- **Live collaboration** stays per diagram. A shared room never contains the workspace.
- Fine-grained GitHub tokens need no new permissions: Contents and Pull requests, as today _(to check with a real fine-grained token; W0 used a token with full `repo` access)_.

### 4.8 Accessibility and small screens

The file tree follows the tree pattern: one Tab stop, arrow keys, and state in words as well as colour. On a phone the panel opens as a full sheet, like the project navigator.

## 5. Steps

Each step is one pull request that is useful or testable by itself. Sizes are relative: S is a small change, M a normal feature PR, L a large one.

| Step                                    | Contents                                                                                                                                              | Size | Done when                                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------- |
| **W0. Check the platforms**             | Try the points marked _(to check)_ on a test repository on GitHub and gitlab.com. Write down the answers here. No product code                        | S    | Every _(to check)_ has an answer, including GitLab's reply to one outdated file among several              |
| **W1. Provider calls**                  | `listTree`, `readFiles`, `commitFiles` for both hosts, with limits, throttling and cancel. No interface. **Implemented** ([notes](#11-w1-notes))      | M    | Client tests for both hosts: truncated tree, rate limit, outdated file, moved branch, nothing half-written |
| **W2. Open and browse**                 | Open repository, the file panel, opening files as tabs, changed marks, discard, refresh, recovery of changes. **Implemented** ([notes](#12-w2-notes)) | L    | e2e: open, edit two files, close one, reload, both changes are there                                       |
| **W3. Review and propose together**     | One review over all changed files, leave files out, one commit and one request, follow-up commits, merge when the branch moved                        | L    | e2e for both hosts with a fake server: three files, one commit; an outdated file writes nothing            |
| **W4. Includes and moving files**       | Edited files are used by `!include`, "Included by", new, renamed and deleted files, include lines updated                                             | M    | Changing a style file redraws the diagrams that use it                                                     |
| **W5. Search and team rules**           | Text search in all files; checks moved to a shared package and shown for the repository                                                               | M    | The CLI's tests pass unchanged; app and CLI give the same findings for the same commit                     |
| **W6. Usages and rename across files**  | As in 4.4                                                                                                                                             | M    | Guesses are never selected by default; no file is changed by text replacement                              |
| **W7. Local folder without a manifest** | The same workspace on a folder from the computer, saved directly to its files. Only in browsers with folder access                                    | M    | Files changed on disk in the meantime are never overwritten without asking                                 |

**The first useful release is W0 to W3:** browse, edit several, review together, one pull request. W4, W5 and W7 can then be dropped or reordered; W6 needs both W4 (include links) and W5 (reading all files).

```text
W0 ── W1 ── W2 ── W3 ──┬── W4 ──┬── W6
                       ├── W5 ──┘
                       └── W7
```

## 6. Risks

| Risk                                             | How it is handled                                                                                                                                                 |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overwriting a colleague's work**               | Fixed commit, comparison before each commit, no forced updates, only new branches. Tested first, in W1                                                            |
| **Losing unproposed changes**                    | Recovery from W2, a warning on close, and a visible error when storage is full                                                                                    |
| **Rate limits, mainly on gitlab.com Free**       | Read contents only when needed, cache by blob ID, throttle, keep what is read                                                                                     |
| **GitLab has been tested only against mocks**    | W0 tries it for real. If that is not possible, GitHub goes first and GitLab is marked as a preview                                                                |
| **A rename changes something unrelated**         | Section 4.4: guesses are marked, unchecked and reviewed                                                                                                           |
| **The feature grows into a Git client**          | Section 7                                                                                                                                                         |
| **`App.tsx` and the bundle are at their limits** | All code on demand in its own feature folder. Steps W2 and W3 need a few lines in `App.tsx`, so something of the same size must move out in the same pull request |

## 7. Out of scope

- Commits directly to the opened branch, branch management, history browsing, rebasing, and resolving conflicts in files other than PlantUML.
- Approving or commenting on other people's pull requests.
- Mermaid files and Markdown with diagrams inside, although both are reasonable later.
- Several repositories in one workspace, GitHub Enterprise Server, and Bitbucket.
- Live collaboration on a whole repository.
- Links between diagrams (`represents`, `implements`) stored in the repository. That would need a file of ours in it.

## 8. Decisions

The owner accepted all four recommendations on 22 December 2026.

1. **Scope of the first release.** _Recommended: W0 to W3,_ then decide on the rest from use. The alternative is to include search and team rules (W5) from the start.
2. **GitHub and GitLab together, or GitHub first?** _Recommended: together in W1, because the interface is shared,_ on the condition that W0 can test gitlab.com for real. That needs a throwaway project and a token that the owner creates and enters.
3. **Keep file contents on the device between visits?** _Recommended: no._ Reopening then costs new requests, but text from private repositories does not stay on the computer. Changed and open files are the exception.
4. **Rename across files (W6): include it at all?** _Recommended: yes, with guesses unchecked._ The alternative is to offer only find usages, which can't change anything by mistake.

## 9. How we know it works

- Three files changed, reviewed and proposed as one request, without cloning the repository.
- No request of ours ever overwrites a newer version: tested for one outdated file, several, a deleted file, and a branch that moved during the commit.
- A repository with 500 diagrams opens with only the listing requests, and its panel stays responsive.
- The main bundle stays within its budget and `App.tsx` does not grow.

## 10. W0 results

Checked on 22 December 2026. GitHub: this repository for reading, and temporary branches in a private test repository for writing (removed afterwards). GitLab: a public project on gitlab.com, reading only and without a token.

| Question                                | Answer                                                                                                                                                          |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GitHub: list all files**              | One request: 2,953 entries, 0.8 MB, about 1 second, not truncated                                                                                               |
| **GitHub: read many files**             | 213 diagrams (1.1 MB) in one GraphQL query: about 1 second, cost 1 point, every size matched                                                                    |
| **GitHub: several files in one commit** | Works through tree, commit and new branch. CRLF line endings and non-ASCII letters are kept. Adding and deleting fit in the same commit                         |
| **GitHub: branch moved meanwhile**      | Refused with 422 "Update is not a fast forward", and the other commit stays. GraphQL answers with the error type `STALE_DATA`                                   |
| **GitHub: other refusals**              | A branch name that exists: 422 "Reference already exists". Deleting a file that is already gone: 422 `GitRPC::BadObjectState`, which needs a message of its own |
| **GitHub: archive**                     | Redirects to `codeload.github.com`, which only allows another origin. Not usable from the browser                                                               |
| **GitLab: list all files**              | 1,850 entries in 19 pages of 100, about 5 seconds one after the other                                                                                           |
| **GitLab: read many files**             | 50 files in one GraphQL query: 0.4 seconds, blob IDs matched. 100 files were refused because of the complexity limit                                            |
| **GitLab: archive**                     | Allowed from the browser, also for one folder. Not needed now that bulk reading works                                                                           |
| **Calls from the browser**              | REST and GraphQL accept requests from other origins on both hosts, including the preflight for a commit                                                         |
| **GitLab: guard for a file**            | `HEAD repository/files/{path}` returns the blob ID and the last commit ID in headers the browser may read                                                       |

**Still open; both need a token that the owner creates:**

1. GitLab: a commit with several files, and whether one outdated `last_commit_id` stops the whole commit.
2. GitHub: the same calls with a fine-grained token limited to Contents and Pull requests.

## 11. W1 notes

W1 is implemented: `listTree`, `readFiles` and `commitFiles` on `GitProvider`. Types, limits and errors are in `features/git/git-workspace.ts`; the code is loaded on the first call. Tests use in-memory servers, so nothing here has been tried against a real host with a token.

**Results**

- `listTree(owner, repo, ref, { folder, signal })` gives `{ commit, files: [{ path, blob, size? }], truncated, tooMany, skippedUnsafe }`. Paths are from the repository root. GitHub gives sizes, GitLab does not.
- `readFiles(owner, repo, commit, files, { signal, onProgress })` gives `{ commit, files, failures, unread, stopped?, slow }`. `files` and `failures` are keyed by path. A failure is `too-large`, `not-text`, `missing`, `truncated`, `mismatch` or `error`. `stopped` is `rate-limited` (with `resetAt` when known) or `size-limit`.
- `commitFiles(owner, repo, change)` takes `message`, `changes` (create, update, delete, move), `baseBranch`, and either `newBranch` and `fromCommit` or `branch` and `expectedHead`. It gives `{ commit, branch, guards }`, where `guards` has the new `{ blob, version }` of every path, or null for a path that is gone.

**The interface must handle**

- `truncated` and `tooMany`: ask for a folder. `slow`: say that reading is slower. `stopped` and `unread`: keep what was read and offer to continue after `resetAt`.
- `GitFilesChangedError` (every affected path with `changed`, `deleted` or `exists`), `GitBranchMovedError`, `GitBranchExistsError` and `GitRateLimitError`. The first two extend `UpstreamChangedError`. An abort rejects with the signal's reason.
- **Choosing `fromCommit`:** files are compared at that commit. Pass the current head of the base branch, or a newer change there is not noticed until the merge request.
- A `network` error while committing does not say whether the commit was made. Read the branch before trying again.
- A byte order mark is dropped when reading, as when one file is opened, so committing a changed file removes it.

**Limits:** 1,000 files listed, 20 MB of text for each `readFiles` call, 1 MB a file, 100 changes a commit, 6 requests at a time, a rate limit waited out only up to 30 s (twice for a request, reads only), 200 pages of GitLab's tree.

**Decisions**

- A bulk text is kept only when its Git blob ID is the listed one, which proves it is exactly the file. Otherwise it is reported as not text (NUL or U+FFFD) or read again on its own.
- GitLab's tree gives no sizes, so a failed batch is split in half instead of asking for sizes first.
- A file over about 500 kB may come back cut off from GitHub's GraphQL _(to check)_. A truncated or missing text is read again on its own; `truncated` is reported only if that read is not whole either.
- A commit needs the default branch to be readable; it is never guessed.
- A guard matches when either the blob or the host's version matches, so both a tree entry and an opened tab can be used.
- GitLab: a new branch is made by the commit itself (`start_sha`). That `start_sha`, `last_commit_id` with it, the refusal messages and the stored bytes behave as expected is assumed, not tried.

**Headers a browser can read** (checked on 22 December 2026 without a token)

- gitlab.com exposes `X-Gitlab-Blob-Id`, `X-Gitlab-Last-Commit-Id` and `Link`, but not `Retry-After` or `RateLimit-*`. A GitLab 429 without a readable time is therefore waited out for 15 s, then 30 s, then the call stops.
- GitHub exposes `Retry-After` and `X-RateLimit-*`.
- Both accept the preflight for their GraphQL endpoint (`/api/graphql` on gitlab.com, `api.github.com`).

## 12. W2 notes

W2 is implemented in `features/repository/`, loaded when a repository is opened or restored: **Open → Repository from GitHub or GitLab**, the Repository panel, opening files as tabs, changed marks, discard, refresh and recovery. It has been tested against fake hosts only, never a real one with a token.

**Decisions**

- **Membership is the tab's origin.** A tab belongs to the workspace when its Git origin names the same host, repository and branch, however it was opened. Tabs saved as encrypted documents and proposals of new files are left out.
- **What is stored** in the session record (`repository`): the identity, folder and listed commit; for an open changed file its path, base blob and base text; for a closed changed file also its text and Git origin. Not the token, the file list or unchanged files. A workspace backup carries it, and restoring a backup without one keeps the open repository.
- **Changed** means the text differs from the base, ignoring line endings and a byte order mark.
- **Closing** a tab of the open repository asks nothing: an unchanged file can be opened again, and a changed one moves into the workspace, which is said in the status bar.
- **A kept text is never refused:** the record has no size limit for it, it is stored with its diagram kind so that it reopens while its source is incomplete or over 500 kB (the limit applies to files read from the host), and a tab closed before the workspace code has loaded is handed to it when it loads. In that last case the usual "without saving" prompt is still asked, because the text is only in memory until then.
- **Two versions of one file** (a kept text and a different edit in a tab) are listed separately in Changes, and each is opened and discarded on its own.
- **Update** is offered only for a tab known to equal its base. A base that could not be read is tried again on Refresh.
- A typed change that has not rendered yet is rendered before a Ctrl or Cmd shortcut in the editor acts, so that closing with the keyboard keeps it.
- **A full localStorage** is silent while IndexedDB works: the status bar still says the work is saved, and a reload reads IndexedDB.
- A file is read with `getFile` at the listed commit, one request, which also gives GitLab's per-file guard. `readFiles` is not used until W3 or W5 needs many files.
- After a reload the files are listed again at the stored commit; **Refresh** lists the branch. Without a token or a connection the changes are still shown, and closed changed files can be opened.
- **Refresh** drops a change only when the listed blob is exactly the changed text. Otherwise a changed file that also moved on the host is marked, for W3 to merge.
- The panel takes the document navigator's place on the right: the navigator or an inspector goes first, and a **Show repository** button brings the panel back. On a phone it is a full-width sheet that closes when a file is opened.

**Left for later**

- One review and one request for all changed files (W3). Until then each file is proposed from its tab, and a proposed file stays a change until the branch has it.
- `!include` still reads the host's version, not an edit in the workspace (W4).
