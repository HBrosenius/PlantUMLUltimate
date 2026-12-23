# Board orchestrator: plan

Status: proposal, 23 December 2026. Nothing is built. Your answers of the same day are in [section 2](#2-decided); what is left to decide is in [section 12](#12-left-to-decide).

Statements about this repository were read from the code, the workflows or GitHub's settings. Anything not verified is marked _(to check)_ and belongs to step O0.

"This repository" means PlantUMLUltimate, where the plan is written. The orchestrator itself gets a repository of its own.

## 1. The idea

You write tasks as cards in the Backlog column of a Kanban board. A program on your computer, **the runner**, takes the top card, lets a coding agent implement it, tests it, opens a pull request, merges and deploys. The card moves through the columns as this happens, so the board always shows where each task is.

```text
@startwbs
* PlantUMLUltimate <<kanban>>
** Ideas
*** Dark mode for reports
** Backlog
***:Export the outline as CSV
A menu entry next to "Copy outline".
Done when: the file opens in Excel with åäö intact;
*** Fix the typo in the Gantt help <<auto>>
** Implementing (max 2)
*** T-7 Rename columns in the task table
**** Agent working since 14:05
** Testing (max 3)
** Review (max 3)
*** T-6 Remember the zoom level
**** Ready for you: pull request 412, commit 3fa9c21
** Deploying (max 1)
** Done
*** T-5 Shorter start page text
** Blocked
*** T-4 Better search
**** Question: search in titles only, or in the source too?
@endwbs
```

## 2. Decided

| Question                 | Your answer                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| **The board itself**     | Separate work, in the [Kanban plan](kanban-diagram-plan.md). This plan covers only the orchestrator               |
| **Merge and deploy**     | You approve each card. A card labelled `<<auto>>` goes all the way without you                                    |
| **Where it runs**        | On your computer. The agent part sits behind an interface, so a cloud runner can be added                         |
| **Projects**             | Any Git repository, with a settings file in each. This repository is the first                                    |
| **Where the code lives** | A new repository of its own. PlantUMLUltimate gets only what the app needs, see [section 5](#5-design)            |
| **Live view**            | The runner and the app share the board file on disk                                                               |
| **WIP**                  | One total for agents at work, plus optional limits per column. A full Review column stops new cards from starting |
| **Vague cards**          | The agent asks on the card, which moves to Blocked. Other cards continue                                          |

## 3. How a card travels

| Column           | What happens                                                                                                     | Leaves when                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Ideas**        | Nothing. The runner never touches it. A place for unfinished thoughts                                            | You move it to Backlog                                                       |
| **Backlog**      | Waits. The **top card is always next**; order is the only priority                                               | A slot is free and the card has been unchanged for 60 seconds                |
| **Implementing** | The runner gives the card a number and its own branch and worktree. The agent writes code and tests, and commits | The agent reports done, or asks a question                                   |
| **Testing**      | The local test commands run, then the runner pushes, opens a pull request and waits for the required checks      | All are green. A failure goes back to the agent, at most twice               |
| **Review**       | Waits for you, with the pull request on the card                                                                 | **You move it to Deploying.** That is the approval. `<<auto>>` cards skip it |
| **Deploying**    | The runner updates the branch, waits for the checks, merges, and follows the deployment to its final check       | The deployment is verified                                                   |
| **Done**         | The worktree and branch are removed                                                                              | -                                                                            |
| **Blocked**      | Waits for you: a question, repeated test failures, a conflict, a spending limit or a failed deployment           | You answer on the card and move it to Backlog or Implementing                |

**What you can do at any time**

| You do this                               | The runner does this                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------- |
| Reorder the Backlog                       | Follows the new order for the next card. Running work isn't interrupted               |
| Move a running card to Backlog or Ideas   | Stops the agent. The branch is kept, and work resumes there next time                 |
| Move a card from Review to Implementing   | Sends it back to the agent, with your text on the card and your pull request comments |
| Delete a running card                     | Stops the agent and keeps the branch. It never deletes unmerged work                  |
| Move a card somewhere that makes no sense | Puts it back and says why on the card. Example: Backlog straight to Deploying         |

### WIP

- **`maxAgents`** counts agents at work. A card that waits for GitHub's checks uses no agent, so it takes no slot.
- **`(max N)`** in a column heading limits that column. A finished card stays where it is until the next column has room.
- **When Review is full, no new card starts.** Unreviewed work can't pile up.
- Repairs to started cards come before new cards.
- Local test runs have their own limit, 1 at a time. This repository's browser tests use 4 workers each, and [AGENTS.md](../AGENTS.md) warns that more than about 6 cause timeouts.

## 4. Settings

`plantuml-board.json` in the repository root. For this repository:

```json
{
  "version": 1,
  "board": "board.puml",
  "baseBranch": "main",
  "maxAgents": 2,
  "maxLocalTests": 1,
  "agent": { "type": "claude-code", "model": "sonnet", "maxMinutes": 60, "maxBudgetUsd": 10 },
  "repairAttempts": 2,
  "setup": ["npm ci"],
  "test": ["npm run lint", "npm run typecheck", "npm run test:unit"],
  "deploy": { "type": "github-workflow", "workflow": "ci.yml", "job": "pages" },
  "alwaysReview": [".github/**", "plantuml-board.json", "package.json", "apps/*-worker/**"]
}
```

- `deploy` can also be `{ "type": "command", "run": "...", "verify": "..." }`, or `none` for repositories where merging is the end.
- **`alwaysReview`:** an `<<auto>>` card that changes one of these files stops in Review anyway.
- Settings are read from the base branch, never from an agent's branch, so an agent can't loosen its own rules.
- The board file is **not committed**. This repository is public, and every move would be a commit. `init` adds it to `.git/info/exclude`.

## 5. Design

```text
 App in Chrome/Edge  <-->  board.puml  <-->  Runner  -->  Agent (one per card, own worktree)
                                               |  -->  Test commands
                                               |  -->  GitHub: pull request, checks, merge, deployment
                                               +-->  Journal (state, logs)
```

- **A repository of its own,** with the command `plantuml-board`. The tool works on any Git repository, so it shouldn't be tied to a diagram editor. It gets short checks and releases of its own, and a program that starts agents, merges and deploys is kept apart from the web app. It starts as private and can be opened when the safety parts have been tested.

  | Repository           | Contents                                                                                                                                                              |
  | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | **New**              | Runner, agents, tests, merge and deployment, its documentation, and this plan once the repository exists                                                              |
  | **PlantUMLUltimate** | The Kanban view, "Follow changes on disk", the description of the board format with sample boards, and a `plantuml-board.json` as the first project the tool works on |

- **Only the board format is shared.** The code that reads and moves cards is in packages here that aren't published (`diagram-tree` and `diagram-wbs`). The runner gets a copy of the parts it needs, with a note of the commit they came from. From the other packages, those parts use only type definitions. Both repositories test against the same sample boards, so a difference shows up as a failed test. If the copy becomes a burden, the packages can be published instead.
- **Commands:** `init`, `start`, `status`, `pause`, `logs T-7`, and `start --dry-run`, which moves cards with a pretend agent.
- **The runner is ordinary code, not an AI.** Order, limits, merge and deploy follow fixed rules. Only implementing and repairing use a model.
- **The core is a pure function:** board + journal + events in, list of actions out. All rules in section 3 can then be tested without Git, GitHub or an agent.
- **Interfaces:** `AgentRunner` (start, resume, stop, events) and `CodeHost` (pull request, checks, merge, deployment). A cloud runner is a second `AgentRunner`; GitLab is a second `CodeHost`.

### 5.1 The board file

The present WBS code already reads and moves cards correctly. I ran it on a sample board: a multi-line card with a label and a sub-item moved to another column with everything intact. So the runner **doesn't have to wait for the Kanban view**: until that exists, the same file opens in the app as a WBS tree.

Two things follow from how the format works today:

- **A card can have only one label.** `<<auto>> <<high>>` was read as one broken label. The runner therefore never writes labels. Being blocked is shown by the column and priority by the order, so the label is free for `<<auto>>`.
- **Status is a sub-item** (`**** Question: …`), because sub-items move with the card. The runner only changes sub-items it wrote itself. The card number is put first in the title.

### 5.2 Two programs, one file

This is the most delicate part. You and the runner can change the file at the same time.

- The runner reads the file again right before each change, edits only the card concerned, and starts over if the file changed meanwhile.
- The app already checks open files every 5 seconds while visible, and compares the content before saving. Today it answers every outside change with a dialog, which would be unusable here.
- **Change in the app:** a setting per file, "Follow changes on disk". When the tab has no unsaved edits, it reloads silently and keeps selection and zoom. With unsaved edits, the dialog that exists is shown. How a drag gets saved at once is _(to check)_.
- **The journal is the truth about the work, the board is the truth about your wishes.** If a runner move is lost, it is made again. A few milliseconds of overlap can't be ruled out, so nothing irreversible may depend on the file alone; see 5.4.

### 5.3 The agent

One headless Claude Code process per card, started in the card's worktree, using the login you have. The installed version (2.1.331) has the options needed:

- `--permission-mode dontAsk`, `--permission-prompts none` and `--allowedTools`: anything outside the list is refused rather than waiting for an answer.
- `--json-schema`: the agent must end with `done`, `question` or `failed`, plus a summary. A missing or invalid answer means Blocked, never done.
- `--session-id` and `--resume`: after your answer or a test failure, the same conversation continues.
- `--max-budget-usd`, plus a time limit enforced by the runner. The reported cost is an estimate, and after a resume it covers the whole conversation.
- `--strict-mcp-config`: the agent shouldn't get your mail, calendar or home automation _(to check that this also covers connectors from claude.ai)_.

The agent gets the card's text, the repository's own instructions and the rule to ask when the goal is unclear. **It commits but doesn't push.** Pushing, pull requests and merging are done by the runner.

If the usage limit of your subscription is reached, the runner pauses all agents and continues later. It doesn't count as a failed attempt.

### 5.4 Merge and deploy

What GitHub is set up to do today shapes this step:

| Fact                                                                                | Consequence                                                                                           |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A branch must be up to date with `main` before merging                              | After each merge, the other pull requests need an update and a new full check run                     |
| The latest complete CI run on `main` took 46 minutes                                | **Deploying is the bottleneck.** More agents don't deploy faster. Expect hours for a handful of cards |
| A new push to `main` cancels the CI run in progress, which contains the deployment  | One merge at a time. If someone else's merge cancels ours, the runner follows the newer run           |
| The site is published by the `pages` job, followed by a smoke test of the real site | Done means that the smoke test passed, not that the merge did                                         |
| Administrators can bypass the branch rules                                          | The runner never uses that option                                                                     |

- **Approval applies to a commit.** The card shows it, and the merge is made only if the pull request still has it. Merging the newest `main` without conflicts keeps the approval, but the checks run again. If the agent had to change code or solve a conflict, the card returns to Review.
- **`<<auto>>`** needs green local tests, all required checks, no file from `alwaysReview`, and no deleted or skipped tests.
- **A failed deployment** moves the card to Blocked and stops all further merges. The runner suggests a revert but doesn't make one by itself.

### 5.5 Restart and crashes

Each step is written to the journal before and after it is done. At start the runner compares the journal, worktrees, branches and pull requests, and continues from there. It looks for an existing pull request before creating one, and only one runner can run per repository. Stopping an agent must end all of its child processes, which on Windows needs explicit handling.

## 6. Safety

**An agent runs programs on your computer with your rights.** The allowed list reduces the risk but isn't a wall: a permitted `npm test` runs whatever code the agent wrote. Claude Code's sandbox doesn't work directly on Windows, only on macOS, Linux and in WSL2.

- Version 1 runs directly on Windows and is meant for **your own cards in your own repositories**.
- Text from others is never given to an agent as instructions. This repository is public, so only comments from your own account are passed on. Test logs are passed on as data.
- Tokens in environment variables are removed for the agent. Your GitHub login on the computer can still be reached in principle.
- Running the runner in WSL2 with the sandbox is the recommended step before wide use of `<<auto>>`.

## 7. What is needed from the Kanban plan

| Need                                                         | Without it                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------- |
| The format: WBS with `<<kanban>>`, columns, cards, `(max N)` | **Must be settled before O1.** `@startkanban` needs a new parser |
| Step 1, the board look                                       | The runner works, but you see a tree                             |
| Step 2, dragging cards                                       | You move cards by editing the text                               |

One suggestion for that plan: make sub-items editable in the side panel, so that a question can be answered there.

## 8. Steps

| Step                     | Contents                                                                                                                                                             | Size | Done when                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------ |
| **O0. Try the unknowns** | One headless agent in a worktree on Windows: allowed tools, question and resume, stopping it, connectors. App and script writing the same file                       | S    | Each _(to check)_ has an answer in this document                                                                   |
| **O1. Moving cards**     | The new repository with its checks, the copied board code and sample boards, settings, board reading and writing, rules, WIP, journal, `init`, `status`, `--dry-run` | M    | A pretend agent takes 10 cards through the board in the right order, within the limits, also after a forced stop   |
| **O2. Implementing**     | Worktrees, Claude Code agent, questions, time and cost limits, logs                                                                                                  | M    | Two real cards are implemented in parallel, and a vague one asks and continues after the answer                    |
| **O3. Testing**          | Local tests, pull request, waiting for checks, repairs                                                                                                               | M    | A card reaches Review with a green pull request, and a planted test failure is repaired or ends in Blocked         |
| **O4. Deploying**        | Approval, branch update, merge, following the deployment, `<<auto>>`, cleaning up                                                                                    | M    | One approved card and one `<<auto>>` card reach the live site, and a changed commit after approval stops the merge |
| **O5. Live in the app**  | "Follow changes on disk"                                                                                                                                             | S–M  | Cards move in an open tab without a dialog, and no unsaved edit is lost                                            |
| **O6. Later, if wanted** | WSL2 sandbox, a second agent that reviews, cloud runner, GitLab, dependencies between cards                                                                          | -    | Each is a pull request of its own                                                                                  |

**O0 to O3 are the first useful version:** cards become tested pull requests, which you merge yourself. O4 is tried first in a small test repository, not here. O5 is the only step built in PlantUMLUltimate; it needs only the format and can be built in parallel with O2. The trials in O0 need no repository.

## 9. Testing

- The rules: unit tests of the pure core, plus random sequences of moves and events that must never exceed a limit, lose a card or merge without approval.
- Git: real temporary repositories. GitHub and the agent: pretend versions in the automatic tests.
- The shared file: a test where two writers change it many times.
- "Follow changes on disk": Playwright in Chromium. Firefox and WebKit can't keep a connection to a file, so there the option isn't shown.

## 10. Risks

| Risk                                                | How it is handled                                                                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **The board format changes in one repository only** | Shared sample boards are tested in both. The format is described in PlantUMLUltimate, and changes are made there first                                 |
| **Parallel cards change the same files**            | Conflicts appear at the branch update, and the agent solves them, followed by a new review. Start with 2 agents                                        |
| **Good-looking code that does the wrong thing**     | Review is the default. A "Done when" line on the card gives the agent something to test against                                                        |
| **Agents weaken tests to get green**                | Deleted or skipped tests always stop in Review                                                                                                         |
| **High usage**                                      | Limits for time, cost and repairs per card. `status` shows the use                                                                                     |
| **Claude Code changes its options**                 | All use is in one adapter, and `start` checks the version. `--bare` is announced as the future default for `-p`, and it can't use a subscription login |
| **The computer sleeps**                             | Work stops and continues afterwards. Checks and deployments on GitHub go on meanwhile                                                                  |
| **Disk space:** each worktree has its own packages  | At most as many worktrees as started cards. Removed when a card is done                                                                                |

## 11. Not included

Working on others' boards, several repositories on one board, a web interface with logs, splitting large cards into smaller ones, estimates, and links to Jira.

## 12. Left to decide

1. **The Kanban format,** decision 1 in the [Kanban plan](kanban-diagram-plan.md#8-decisions-needed). _Recommended: WBS with `<<kanban>>`._ This and the name below block the start of O1.
2. **GitHub only at first?** _Recommended: yes._ "Any Git repository" then means any with a GitHub remote. GitLab can follow in O6.
3. **Default values:** 2 agents, Sonnet, 60 minutes and 10 USD per card, 2 repairs. _Recommended: start there_ and adjust after ten cards.
4. **The new repository's name.** _Recommended: `plantuml-board`,_ the same as the command. The repository is created when you have chosen.
