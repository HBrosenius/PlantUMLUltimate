# PlantUML Ultimate

PlantUML Ultimate is a local-first, browser-based editor for creating and maintaining PlantUML WBS, Kanban, Gantt, Activity, Sequence, Use Case, Class, Component, Mindmap, State, and C4 diagrams. It combines a source-code editor with a directly interactive diagram while keeping the PlantUML text as the single source of truth.

The application runs entirely in the browser. Diagram rendering, editing, workspace recovery, and exports do not require a PlantUML server.

Try the hosted application at [plantuml.brosenius.se](https://plantuml.brosenius.se).

## Highlights

- Diagram-type chooser for WBS, Kanban, Gantt, Activity, Sequence, Use Case, Class, Component, Mindmap, State, and C4 documents
- CodeMirror editor with diagram-specific syntax highlighting, diagnostics, quick fixes, and context-aware completion
- Semantic reference highlighting, navigation, and document-wide rename actions
- Conservative semantic review for every diagram kind, with grouped acceptance and local patch/report export
- Official PlantUML rendering through the browser-local `@plantuml/core` engine
- Code, split, and diagram-only views
- Multiple open documents with reorderable tabs and independent per-document settings
- Single-file `.pumlu` documents containing multiple diagrams, history, settings, and links
- Linked WBS and Gantt diagrams with two-way task creation and shared work details
- Searchable diagram outline, version history, and document change review
- Delivery Scenario Lab for comparing possible Gantt schedules
- Jira Cloud import, change review, and optional publishing for Gantt schedules
- Visual task and milestone editing with immediate drag feedback
- Dependency creation and editing directly on the diagram
- Task, dependency, and divider notes
- Resource assignments, capacities, workload analysis, and visible over-allocation warnings
- Project titles, calendars, closed days, date exceptions, scale controls, and today highlighting
- Unified undo and redo for code and visual operations
- Native file access where supported, with upload/download fallbacks
- AI-assisted edits with your own provider key: proposals are checked and reviewed before anything is applied (see [AI-assisted edits](#ai-assisted-edits))
- Open, save and propose changes on GitHub and GitLab as pull or merge requests (see [GitHub and GitLab](#github-and-gitlab))
- Shareable read-only snapshots: a single HTML file with the rendered diagrams (see [Snapshots](#snapshots))
- A command line tool and CI templates that review PlantUML changes on pull and merge requests (see [Diagram review in pull requests](#diagram-review-in-pull-requests))
- Private-link live collaboration with concurrent editing, presence, and reconnect synchronization
- SVG and PNG export
- Automatic local workspace recovery and portable workspace backups
- Installable desktop and mobile app with offline startup after the first visit
- Keyboard-accessible menus, dialogs, diagram objects, and commands
- Automated validation and a production offline smoke test before deployment, with full Chromium, Firefox, and WebKit coverage in CI
- Light, dark, and system themes

## Requirements

- Node.js 22 or newer
- npm 11.17.0, as pinned by the root `packageManager` field
- A current version of Chromium, Firefox, or Safari

No Java installation or external PlantUML server is required.

## Install and run

Clone the repository, then install the dependencies:

```sh
npm install
```

This repository uses npm workspaces and `package-lock.json`; npm is the supported package manager.

Start the development server:

```sh
npm run dev
```

Open the URL printed by Vite, normally [http://localhost:5173](http://localhost:5173).

Create a production build with:

```sh
npm run build
```

The static production files are written to `apps/web/dist`.

## Install and use offline

Open the hosted application in a browser that supports app installation. When the browser offers installation, an **Install app** button appears in the status bar. The installed app opens in its own window and continues to store documents locally in the same browser profile.

After the first successful visit, the editor shell and local PlantUML renderer are cached for offline startup. The status bar reports when the browser is offline; edits, history, and workspace recovery continue to use local storage. Reconnect before opening uncached external links or downloading browser updates.

On desktop browsers that support PWA file handling, the installed app registers for portable `.pumlu` documents and legacy `.puml`/`.plantuml` sources. Portable documents carry their retained history and settings; legacy sources are imported and the first Save asks for a `.pumlu` destination. It also registers for Mermaid `.mmd`/`.mermaid` files, which are converted into a new PlantUML document with a report of what was left out; the Mermaid file itself is never written. You can also drop one such file anywhere on the main window, including the start screen. A file that cannot be converted opens nothing, and a message says why. An app installed before these file types were added may only offer them after the browser has refreshed its manifest.

While a handled file remains open, Studio checks it again when the window regains focus and periodically while visible. External edits reload automatically when the tab is clean. If the tab also has local edits, Studio performs a three-way merge from the last synchronized contents. Independent edits combine automatically; overlapping sections offer local or external choices and an editable merged-source preview. Reloading or merging first creates a recoverable Version History checkpoint.

When a new deployed version has finished downloading, the status bar shows **Update available**. Selecting it activates the new version and reloads the editor while preserving the locally saved workspace.

## Live collaboration

Select **Collaborate** in the toolbar, enter your name, and choose **Create private room**. The room owner receives two independent links: an **Editor link** for people who may change the document and a **Viewer link** for people who should only follow live changes. A recipient opens a link, confirms their name, and joins with the permission carried by that link. Source changes from editors merge in real time. Colored selections and name-tagged cursors show where other participants are working, while the room panel lists everyone connected and identifies viewers and editors.

After a participant pauses typing, Studio creates an automatic Version History checkpoint attributed to that person. Selecting the checkpoint shows who made it and uses the normal source or rendered comparison to show exactly what changed. A `Collaboration started` checkpoint preserves the source from before the shared session as the comparison baseline.

Each link contains a separate 256-bit capability stored in the URL fragment, so it is not sent to the static site host or included in normal referrer data. The collaboration Worker validates the capability for every connection and rejects document updates from viewer connections before they reach the shared Yjs state. Treat editor links as private editing credentials. The room creator can select **Revoke link and create new** to permanently invalidate both old links, disconnect every participant, and continue the current document with fresh editor and viewer links.

If the connection drops, edits continue in the browser and synchronize through Yjs after reconnection. Each browser also retains its normal local workspace recovery copy. For a multi-diagram Document, the room shares every diagram’s current source, settings, names, and links. Participants navigate independently; the room panel shows which diagram each person is viewing. Editors can add, rename, and delete diagrams, while viewers can browse without changing the Document. Retained version history stays local and is not shared. Standalone diagrams continue to use single-diagram rooms. Leaving the room stops the live session.

The hosted collaboration service runs as the Cloudflare Worker in `apps/collaboration-worker`. Each room is a Durable Object with SQLite-backed Yjs state and hibernating WebSockets. To run it locally:

```sh
npx wrangler dev --config apps/collaboration-worker/wrangler.jsonc --var ALLOWED_ORIGINS:http://localhost:5173
```

Production allows only `https://plantuml.brosenius.se`, so local runs pass the dev server's origin with `--var`.

Set `VITE_COLLABORATION_URL` when the web app should use an endpoint other than `https://collaboration.plantuml.brosenius.se`. The built page's Content Security Policy only lets it connect to a fixed list of hosts; that origin is added automatically, and a self-hosted GitLab or other servers are added with `PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC` at build time (see [Release and recovery](docs/release-and-recovery.md#hosts-the-page-may-connect-to-connect-src)). The production Worker deploy workflow requires the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets. Its allowed browser origins are configured through `ALLOWED_ORIGINS` in `apps/collaboration-worker/wrangler.jsonc`.

## Getting started

Creating a document opens a diagram-type chooser. The toolbar, Add menu, settings, editor assistance, preview, and visual inspectors adapt to the chosen diagram type.

Enter or paste a complete PlantUML Gantt document in the code editor:

```plantuml
@startgantt
title Release roadmap

Project starts 2026-09-01
saturday are closed
sunday are closed
today is colored in #AAF

-- Delivery --
[Design] on {Alice:50%} starts 2026-09-01 and lasts 5 days
[Build] on {Bob:100%} starts at [Design]'s end and lasts 8 days
[Release] happens at [Build]'s end

note bottom
Production handover
end note

@endgantt
```

The preview updates automatically. Invalid or incomplete source is reported without silently replacing the last successful preview.

## Sequence diagrams

Sequence documents support the common PlantUML object and interaction families through both source editing and diagram-specific screens:

- Participants: `participant`, `actor`, `boundary`, `control`, `entity`, `database`, `collections`, and `queue`, including aliases, stereotypes, stereotype spots, colors, order, creation, and participant boxes
- Messages: solid, dotted, open-head, cross-head, circle-ended, incoming, outgoing, found, and lost arrows, including color/style modifiers, anchors, activation shortcuts, and return messages
- Structures: `alt`, `opt`, `loop`, `par`, `break`, `critical`, and `group` fragments with branches and colors
- Annotations and flow: `note`, `hnote`, `rnote`, multiline references, activations, deactivation, destruction, separators, delays, spacing, duration arrows, page breaks, and autonumber controls
- Presentation: titles, headers, footers, Teoz layout, message alignment and wrapping, participant/box padding, and Sequence-specific colors

The Add menu creates participants, messages, fragments, activations, notes, references, participant boxes, and timeline controls. Clicking supported diagram objects opens their inspector; participants and messages can also be reordered or reconnected by dragging. The code editor remains the authoritative escape hatch for valid PlantUML syntax that does not need a dedicated visual control.

## Use Case, Class, Component, Activity, WBS, Kanban, Mindmap, State, and C4 diagrams

The other diagram editors provide the same source-first workflow with diagram-specific creation tools and inspectors:

- **Use Case** supports actors, use cases, packages, notes, relationships, endpoint reconnection, reordering, general diagram settings, and AI-assisted edits (right-click an actor or use case, or use Ask AI to change this… in its inspector) that are reviewed per change before they are applied.
- **Class** supports classes and related entity kinds (abstract and static classes, interfaces, enums, annotations, entities, structs, records, exceptions, protocols, data classes, metaclasses and stereotypes), `{field}` and `{method}` members, entity-relationship diagrams with mandatory `*` attributes, separators and crow's-foot relationships, packages, notes, relationships, structured fields and methods, member parameters, type completion, general diagram settings, and AI-assisted edits (right-click a class or use Ask AI to change this… in its inspector) that are reviewed per change before they are applied.
- **Component** supports software components, interfaces, databases, queues, clouds, nodes, artifacts, files, folders, rectangles, packages, notes, relationships, general diagram settings, and AI-assisted edits (right-click a component or container, or use Ask AI to change this… in its inspector) that are reviewed per change before they are applied.
- **Activity** supports actions, partitions, notes, control structures, terminals, arrows, visual reordering, connection workflows, and AI-assisted edits (right-click an action or partition, or use Ask AI to change this… in its inspector) that are reviewed per change before they are applied.
- **WBS** supports node creation, structured branch editing, subtree movement, relationships, colors, and keyboard or pointer reordering.
- **Kanban** boards are written between `@startkanban` and `@endkanban`, with the lines of a WBS: `* Title` (a plain `*` for no title), `**` lines are columns and `***` lines are cards. The app draws them as a board with a lane for each column, its card count and limit, and the cards inside it, in the preview, exports and reports alike; this is done only when drawing (your file keeps no style), colours `<<blocked>>`, `<<high>>` and `<<done>>` cards, and warns when a column such as `** Doing (max 3)` holds more cards than its limit. You work with a board on the picture: add, edit, drag and delete cards and columns with mouse, touch or keyboard, and use **Copy with board look** to take it to other tools: PlantUML doesn't know `@startkanban`, so the copy is an `@startwbs` diagram with the colours and boxes, which they draw as a tree without lanes. With the AI assistant on, you can ask it to change a card, a column or the whole board, or to draft a new board; the proposal is reviewed in board words before anything is applied. A board written the old way, as `@startwbs` with `<<kanban>>`, opens as a WBS with an offer to turn it into a board. A change review (Version history, pull request descriptions, the CLI) describes a board's changes in board words, such as `Card "Build the page" moved from Doing to Done` or `Converted to a Kanban board`, and Version history marks the changed cards and columns on the board. A Mermaid `kanban` chart can be imported like other Mermaid diagrams: it becomes a board with the person, ticket and priority written on each card. Example boards for other tools, with their contents as JSON, are in `packages/diagram-kanban/fixtures/`.
- **Mindmap** supports adding, renaming, deleting, moving and reordering nodes, side changes, bulk actions, and copy, paste and duplicate for selected nodes.
- **State** supports states, transitions, composite states, regions and history, with selection, inspectors, canvas gestures and Stage.
- **C4** supports the Context, Container, Component, Dynamic and Deployment starters with the bundled C4-PlantUML library, plus ribbon, dialogs, a properties panel and canvas editing for elements and relationships. See [Includes and C4](docs/includes-c4-plan.md) and [C4 editing](docs/c4-editing-plan.md).

Supported objects can be selected directly in the preview. Visual edits generate minimal PlantUML source changes and participate in the same undo history as code edits.

## AI-assisted edits

Select part of any diagram (Sequence, Gantt, C4, State, Mindmap, WBS, Kanban, Class, Use Case, Activity, or Component), describe the change in plain words, and the assistant proposes PlantUML source. The feature is off until you turn it on in Settings and choose a provider (Anthropic, OpenAI, or xAI); you bring your own API key, which is entered in Settings and kept on your device. The app shows what will be sent before anything leaves the browser. A new diagram can also be drafted from a description, from pasted or loaded text (code, an OpenAPI description or SQL, up to 100 KB), or from one image (a photo of a whiteboard, a screenshot or an exported diagram) that you choose, paste or drop. The image is scaled down and re-encoded in the browser, which removes metadata such as where a photo was taken, and it is not saved. The whole picture is sent, including anything visible in it, so look at it first. The chosen model must accept images. Without a key, you can copy the same prompt into your own assistant and paste the reply back; you attach the image there yourself.

A proposal is parsed, checked and rendered first, then shown in the semantic review, where you accept it group by group. Nothing is applied automatically, and an accepted proposal is one undo step. See the [AI edits plan](docs/ai-edits-plan.md).

## GitHub and GitLab

Open a PlantUML file from a GitHub or GitLab repository, edit it, and propose the change as a pull request or merge request, or propose a new file. Upstream changes are merged before proposing. GitLab works with gitlab.com and self-managed servers. A self-managed server works only in a build that lists its host in `PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC`. Create a personal access token on the provider, limited to the repositories you need, and paste it in Settings; you can keep it for the session only or remember it on this device. The token is not written to documents, backups, snapshots, or collaboration state. See [GitHub integration](docs/git-integration-plan.md) and [GitLab integration](docs/gitlab-integration-plan.md). The GitLab client has been tested against mocked HTTP only.

**Open a whole repository.** File → Open → **Repository from GitHub…** or **Repository from GitLab…** (also in the command palette) takes a repository, a branch and an optional folder, and shows its PlantUML files as a tree in a Repository panel. Only the file list is read on opening; a file is read when you choose it and opens as a normal tab. Changed files are marked, stay changed when their tab is closed and survive a reload; **Discard change** undoes one, and **Refresh** moves to the newest commit without dropping any. Propose each changed file from its tab: one pull or merge request for several files is planned ([repository workspace plan](docs/repository-workspace-plan.md)). The browser keeps only changed files, never the whole repository or the token.

## Snapshots

**Export → Snapshot (HTML)** writes one self-contained, read-only HTML file with the rendered diagrams of a diagram or a whole document, including Gantt task details on hover. Including the PlantUML source is opt-in. See [Snapshots](docs/snapshots-plan.md).

## App links

**File → Export → Copy app link** (also in the command palette) copies a link that contains the whole diagram: its kind, name and source, compressed into the part of the address after `#`, which browsers do not send to a server. Opening it shows the diagram read-only, with its source; nothing is stored until **Edit a copy**. The link is not encrypted, so anybody who has it can read the source, also when the diagram came from a password-protected document (the app asks first). Files the diagram includes from a document, project or repository are not in the link. Some chat and email apps cut long links: above 8,000 characters the app warns, and above 32,000 it does not copy; send a snapshot instead. The format is `<app address>#diagram=1.<base64url of raw deflate of {"kind","name","source"}>`.

## Diagram review in pull requests

The `plantuml-ultimate` command line tool in `packages/cli` checks and reviews PlantUML files in a Git repository without the browser:

- `check` reports syntax and diagram problems in files.
- `review --base <ref>` summarizes what changed in meaning between two Git revisions.
- `report --base <ref> --out <file>` renders every changed diagram before and after into one offline HTML report (needs Playwright's Chromium).

A repository can add `.plantuml-ultimate.json` with team rules (for example a required title or a size limit) and a `.plantuml-ultimate-ignore` file. This repository runs the review on each pull request through `.github/workflows/diagram-review.yml`, and `templates/gitlab/diagram-review.gitlab-ci.yml` is a GitLab CI template (tested against mocked HTTP only). Comments and reports carry "Open in PlantUML Ultimate" links that open the changed file in the app. The CLI is private and built from this repository; see its [README](packages/cli/README.md).

## Documents and linked diagrams

Choose **File → New → Document** to create a document containing multiple diagrams. The Document navigator lets you add or import diagrams, rename them, and manage links between diagram items, including nodes in different WBS diagrams. **Save document** writes the diagrams, their settings and retained history, and their links to one portable `.pumlu` file. Reopen it through **File → Open → Diagram** or **File → Open → Document**. The navigator can review changes since the last save, show links and WBS–Gantt issues, and export a review report. See [Single-file documents](docs/single-file-projects.md).

### Turn a WBS into a Gantt chart

Open a WBS diagram and choose **Create Gantt chart from WBS** in its toolbar. For a standalone WBS, enter a document name and start date; Studio creates a document containing the WBS and a linked Gantt chart. If the WBS is already in a document, choose only the start date and the Gantt chart is added to that document. The Gantt chart starts on the chosen date and closes Saturdays and Sundays. Every WBS node gets a Gantt entry in the same order and hierarchy: parents become groups, and child tasks depend on their parent task finishing. New tasks have a five-day duration; you can then set dates, durations, and assignments in Gantt. Parent task dates are scheduled independently of their children.

Names and supported work details, identifiers, and dependencies carry across. Dependencies that cannot be mapped or would create a cycle are reported for review. Changes to shared task details and hierarchy appear in both views, while Gantt dates remain schedule information. A small link icon marks linked items; hover a linked WBS node to see its Gantt dates, duration, completion, and people. Use the item inspector, context menu, or Document navigator to open its counterpart.

After adding nodes to a linked WBS, choose **Add missing WBS tasks to Gantt**. After adding tasks to the Gantt chart, choose **Add missing Gantt tasks to WBS**. These actions reuse existing links so repeated runs do not duplicate tasks. Deleting a linked item asks whether to keep its counterpart or delete both.

The Document navigator's **WBS–Gantt coverage** section counts unlinked nodes and tasks, including work in document diagrams that are not open as tabs. Open an item, link it to existing work in the other diagram, or add just that item. Adding a WBS child also adds any missing ancestors needed to keep its hierarchy.

Use the view buttons in the toolbar to switch between:

- `1 · code` — editor only; the heavy renderer is unloaded
- `2 · split` — source and diagram together
- `3 · diagram` — diagram only

## Application menus

### File

- **New → Diagram / Document** creates a diagram tab or a multi-diagram document.
- **Open → Diagram / Document** opens a portable `.pumlu` file or imports PlantUML source; document import also supports legacy folder and ZIP documents.
- **Save → Save diagram / Save document** writes the active diagram or the entire document. **Save As** chooses a new `.pumlu` destination or downloads one, depending on browser support.
- **Version history…** compares, restores, and exports saved checkpoints.
- **Delivery Scenario Lab…** explores possible Gantt schedule changes before applying them.
- **Jira…** connects a Gantt diagram to Jira Cloud for reviewed import and optional publishing.
- **Backup workspace…** downloads a JSON backup containing every open document and shared workspace settings.
- **Restore workspace…** replaces the current open workspace with a previously created backup.
- **Export → SVG / PNG** exports the latest successful diagram render.
- **Export → Copy app link** copies a link that opens the diagram read-only in the app (see [App links](#app-links)).

### Add

The menu adapts to the active diagram type. For example, Gantt documents offer tasks, milestones, and dividers; Sequence documents offer participants, messages, fragments, and timeline structures; and the remaining editors expose their supported objects, relationships, notes, and containers.

The command palette, opened with `Cmd/Ctrl + Shift + P`, also exposes file, editing, view, document, resource, and export commands.

## Working with tasks

Click anywhere on a task box to select it and open the Task Inspector. From there you can edit:

- Name
- Start date
- End date or duration
- Color
- Completion percentage
- Assigned people and allocation percentages
- Task note and note position

The arrow buttons between End and Duration convert one representation into the other using the project calendar. For example, an end date can be converted to the corresponding working-day duration.

On the diagram:

- Drag a dated task horizontally to change its date.
- Drag a task vertically to reorder its source statements.
- Drag the right resize handle to change its duration.
- Hold Shift while moving or resizing to snap by weeks where applicable.
- Hover a task to see resolved dates, duration, completion, people, and dependency navigation.

Relative tasks display their calculated start dates from the dependency chain. Visual edits are converted into minimal source changes and recorded in the same undo history as code edits.

## Milestones

Milestones can use either a fixed date or a relative date:

```plantuml
[Code freeze] happens 2026-09-18
[Production release] happens at [Build]'s end
```

Click a milestone to open the Milestone Inspector. Milestones can be renamed, recolored, annotated, and reordered. Fixed milestones can also be moved horizontally. Relative milestones remain anchored to their dependency and cannot be moved horizontally until converted to a fixed date.

## Dependencies

Select a task to reveal its connection handle, then drag the handle to another task. The destination anchor is highlighted when it is a valid drop target.

Click a dependency line or arrowhead to inspect it. The Dependency Inspector supports relation, offset, color, line style, and notes. Arrow-note leader lines attach to the actual rendered dependency path, including routed and curved arrows.

Example dependency syntax:

```plantuml
[Testing] starts at [Build]'s end
[Sign-off] happens at [Testing]'s end
```

## Dividers and notes

Dividers organize large diagrams and can be reordered by dragging:

```plantuml
-- Backend --
[API] lasts 5 days

-- Frontend --
[Web client] lasts 6 days
```

Tasks and dependency arrows can have shorthand or block notes:

```plantuml
[Build] lasts 5 days
note right: Confirm the deployment window

[Test] starts at [Build]'s end
note bottom
Run the full regression suite
end note
```

Studio lays out task and dependency notes separately to avoid overlap.

## People, allocation, and workload

Assign one or more people in the Task Inspector. Each assignment has a name and allocation percentage; allocation defaults to 100%. Existing names in the active document are offered as completions.

Equivalent source syntax:

```plantuml
[Implementation] on {Alice:50%} {Bob:100%} lasts 10 days
```

Open **Resources** to:

- Review daily or weekly workload
- Set each person's capacity
- Rename people throughout the document
- Filter the diagram by person
- Open tasks contributing to a workload peak

People and capacity settings are isolated per document tab. If allocation exceeds capacity, a prominent warning appears beneath the main diagram. It shows the person, peak allocation, configured capacity, affected days, and conflicting tasks. Use **Review workload** in the warning to open the detailed workload screen.

## Project and calendar settings

Open **Project** to edit:

- Diagram title
- Project start date
- Daily, weekly, or monthly scale and zoom
- Closed weekdays, ordered Monday through Sunday
- Closed or reopened date ranges
- Today-line visibility and color
- Footbox visibility

These settings remain ordinary PlantUML source, for example:

```plantuml
title Delivery plan
Project starts 2026-09-01
printscale weekly zoom 2
saturday are closed
sunday are closed
2026-09-21 to 2026-09-23 are closed
2026-09-22 is opened
today is colored in LightBlue
hide footbox
```

Moving and resizing tasks respects configured closed weekdays and date exceptions.

## Editor assistance

The editor provides:

- Diagram-aware syntax coloring that respects complete identifiers rather than highlighting keywords inside names
- Context-aware completion for supported PlantUML diagram statements
- Completion of existing task names when starting a new task statement with `[`
- Completion of people, colors, dependency targets, Sequence participants, and Class member types already present in the document
- Semantic highlighting of every reference to the symbol under the cursor
- **Find references**, previous/next reference navigation, and document-wide **Rename** from the editor or diagram context menu
- Diagnostics for malformed or unsupported statements
- Persistent quick-fix controls for repairable source problems
- A preserved-syntax panel for valid PlantUML lines that Studio does not yet edit visually
- A **Copy code** button for copying the full current source

PlantUML syntax that is not understood by the visual Gantt adapter is preserved whenever possible. It may still be rendered by PlantUML even if no visual editing control is available.

Semantic reference and rename support currently covers Gantt tasks and people, Sequence participants, Use Case actors, use cases and packages, Class entities and packages, Activity actions and partitions, and WBS nodes. Renames are syntax-aware and update declarations and references without replacing unrelated text.

Open **Diagram outline** from the command palette to search or filter diagram elements and jump to their source or rendered position. **File → Version history** stores checkpoints and compares source or rendered diagrams. For every diagram kind, semantic review groups related changes so they can be inspected and accepted together; comparisons can also be exported as a patch or report. See [Semantic review](docs/semantic-review.md).

## Delivery Scenario Lab and Jira

For a Gantt diagram, **Plan → What-if scenario…** lets you adjust a candidate schedule and compare it with the current one. It shows task and dependency changes, milestone movement, critical-path effects, and resource conflicts. Apply a reviewed source patch when the scenario is ready.

Named scenarios, assumption notes, captured base plans, and resource capacities are included when you save the diagram or its containing document as a `.pumlu` file. Saving, updating, or deleting a scenario marks the document as unsaved; save the document to write those changes to its file. Reopened scenarios still detect changes to the current plan and offer reconciliation before applying. Existing browser-local scenarios for recovered diagrams are migrated into their documents automatically.

Use **File → Jira** to connect a Gantt diagram to a Jira Cloud site, import issues selected by JQL, and review mapped fields and conflicts before updating the diagram. Later changes can be compared with Jira and, if you choose, published back. Jira authorization uses the integration service; ordinary local diagram editing does not require a Jira connection.

## Tabs, persistence, and document safety

Each open diagram has its own tab. Tabs can be reordered by dragging and provide context-menu actions for duplicate, close, and close other tabs. In a document, tabs share one `.pumlu` save destination.

The workspace is saved locally in IndexedDB, with local-storage fallback when IndexedDB is unavailable. Recovery includes open documents, source, filenames, dirty state, view mode, split position, zoom, cursor position, and theme.

Important behavior:

- Unsaved tabs show a dirty indicator.
- Closing a dirty tab asks for confirmation.
- Leaving or refreshing the page with dirty tabs triggers the browser's unsaved-change warning.
- File-system handles last only for the current browser session.
- Workspace recovery is convenient local persistence, not a replacement for saving files or downloading backups.

See [Persistence and files](docs/persistence-and-files.md) for implementation details.

## Keyboard shortcuts

| Shortcut                     | Action                               |
| ---------------------------- | ------------------------------------ |
| `Cmd/Ctrl + N`               | New document                         |
| `Cmd/Ctrl + O`               | Open document                        |
| `Cmd/Ctrl + S`               | Save active document                 |
| `Cmd/Ctrl + W`               | Close active tab                     |
| `Cmd/Ctrl + Z`               | Undo                                 |
| `Shift + Cmd/Ctrl + Z`       | Redo                                 |
| `Cmd/Ctrl + 1`               | Code view                            |
| `Cmd/Ctrl + 2`               | Split view                           |
| `Cmd/Ctrl + 3`               | Diagram view                         |
| `Cmd/Ctrl + Shift + P`       | Command palette                      |
| `Up / Down`                  | Move focus between diagram tasks     |
| `Arrows / Home / End`        | Move between diagram elements        |
| `Enter / Space`              | Select the focused task or milestone |
| `Alt + Left / Right`         | Move the focused item one day        |
| `Alt + Shift + Left / Right` | Resize the focused task one day      |
| `Ctrl + Up / Down`           | Reorder the focused item             |
| `?`                          | Open Help when not typing            |
| `Escape`                     | Close the active menu or dialog      |

In every kind except Gantt, a rendered diagram is one `Tab` stop: the arrow keys, `Home` and `End` move between its elements without selecting them, and `Enter` or `Space` selects (Mindmap arrows follow its tree). On a Kanban board, `Alt` with an arrow moves the focused card or column, `F2` renames it, `Delete` removes it, `Alt + Enter` or `Insert` adds a card, `Alt + N` adds a card anywhere, and `Escape` cancels a drag. Menus and modal dialogs support keyboard focus management. Diagram task and dependency hit targets are exposed as semantic controls for keyboard and assistive-technology users.

## Rendering and privacy

The official PlantUML engine runs in a hidden browser iframe and communicates with the application through `postMessage`. Rendering requests are serialized, stale results are ignored, and the renderer automatically restarts once after a startup failure.

Source is not sent to an external rendering service. The renderer is unloaded in code-only view to reduce resource usage.

See [Architecture](docs/architecture.md) and [Rendering](docs/rendering.md) for more detail. To add a diagram kind, see [How to add a diagram kind](docs/adding-a-diagram-kind.md).

## Browser behavior

The committed Playwright suite defines Chromium, Firefox, and WebKit projects. All three browser engines are CI quality gates: they run on every pull request before it can be merged, and so before GitHub Pages deployment. A small number of browser-specific pointer, focus, and clipboard assertions are omitted where Playwright automation differs from the corresponding browser's interactive behavior.

The File System Access API is currently available only in some browsers. When it is unavailable:

- Open uses a standard file picker.
- Save As writes or downloads a `.pumlu` portable document. Export → Source creates a plaintext `.puml` file.
- Save may download a new file instead of updating an existing file in place.

Core editing, local rendering, tabs, backups, and exports remain available.

## Development commands

```sh
# Start the Vite development server
npm run dev

# Format source files
npm run format

# Check formatting without changing files
npm run format:check

# Run ESLint
npm run lint

# Run unit tests
npm test

# Run TypeScript project checks
npm run typecheck

# Create a production build
npm run build

# Run the full Chromium, Firefox, and WebKit browser suite
npm run test:e2e

# Run only Chromium browser tests
npm run test:e2e:chromium

# Run only Firefox browser tests
npm run test:e2e:firefox

# Run only WebKit browser tests
npm run test:e2e:webkit

# Run Chromium against the real local collaboration Worker and Durable Object
npm run test:e2e:collaboration

# Run benchmarks
npm run bench
```

`npm run validate` runs linting, formatting checks, unit tests, type checking, and the production build. On pull requests, CI runs that validation alongside the complete Chromium, Firefox, and WebKit suites, plus a real local Worker/Durable Object collaboration security test, and uploads Playwright traces and screenshots when a browser test fails. A nightly run and manual runs do the same on their branch and also measure coverage. A merge to `main` repeats only the validation before deploying to GitHub Pages, because branch protection requires the pull request to be up to date, so the merged code is the tested code.

See [Release verification and recovery](docs/release-and-recovery.md) for production smoke checks, client/Worker rollout ordering, deployed-version identification, and rollback procedures.

Install Playwright's browser runtimes before the first end-to-end run if necessary:

```sh
npx playwright install chromium firefox webkit
```

## Repository structure

```text
apps/web/                    React application and browser integration
packages/diagram-gantt/      Gantt parser, model, and source transformations
packages/diagram-sequence/   Sequence parser, model, and source transformations
packages/diagram-usecase/    Use Case parser, model, and source transformations
packages/diagram-class/      Class parser, model, and source transformations
packages/diagram-activity/   Activity parser, model, and source transformations
packages/diagram-tree/       Shared marker-tree parser and subtree operations (used by WBS)
packages/diagram-wbs/        WBS parser, model, and source transformations
packages/diagram-kanban/     Kanban board view of a WBS: columns, cards, limits, board edits and example boards
packages/diagram-mindmap/    Mindmap parser, model, and source transformations
packages/diagram-state/      State parser, model, and source transformations
packages/diagram-c4/         C4 parser, model, and source transformations
packages/mermaid-import/     Deterministic Mermaid to PlantUML conversion (sequence, class, state, Gantt, flowchart, mindmap, Kanban); no Mermaid dependency
packages/review-core/        Semantic review and checks shared by the app and the CLI
packages/cli/                plantuml-ultimate command line review (private)
packages/editor-core/        Framework-independent command and history logic
packages/language-core/      Diagram adapter contracts
packages/language-plantuml/  PlantUML detection and adapter registry
tests/e2e/                   Cross-browser Playwright tests
docs/                        Architecture decisions and implementation notes
benchmarks/                  Large-document performance benchmarks
examples/                    Example PlantUML documents
```

## Design principle

PlantUML source remains authoritative within each diagram. The parser, diagnostics, completions, renderer, inspectors, and diagram interactions consume that source, and visual operations generate source edits. Native `.pumlu` files package source with retained history, settings, and, for projects, multiple diagrams and their links. Use **Export → Source** for a plain PlantUML file that other compatible tools can open.

## Current scope

The visual interaction layer supports PlantUML WBS, Gantt, Activity, Sequence, Use Case, Class, Component, Mindmap, State, and C4 diagrams. Each implementation targets its commonly used structural, annotation, layout, and style families; it does not claim a dedicated screen for every obscure PlantUML grammar combination. Valid source remains editable and renderable even when a construct has no specialized visual control.

Large renderer assets are expected in the production build because PlantUML and Graphviz run locally in the browser.

## License

See [LICENSE](LICENSE).
