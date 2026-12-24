# Changelog

All notable changes to PlantUML Ultimate are documented in this file.

## [Unreleased]

### Added

- **Kanban boards**, a diagram type of their own, written between `@startkanban` and `@endkanban`: `* Title`, `**` columns and `***` cards, with column limits, and cards and columns that are added, edited and dragged on the picture. PlantUML does not know `@startkanban`; **Copy with board look** gives an `@startwbs` diagram that other tools draw. A board written during development as `@startwbs` with `<<kanban>>` opens as a WBS with a fix that turns it into a board.
- **The Class editor reads `entity`, `struct`, `record`, `exception`, `protocol`, `dataclass`, `metaclass`, `stereotype` and `static class`**, and `{field}` and `{method}` in front of a member.
- **Entity-relationship files open in the Class editor** instead of as generic PlantUML. A mandatory `*` and separators are kept, and editing a relationship keeps its crow's-foot ends.

### Fixed

- A long line on one Kanban card, WBS node or Mindmap node (from about 750 characters) no longer stops the whole diagram from drawing. Your file is not changed. Mindmap lines that start with `+` or `-` still have this limit.
- Renaming or restyling a Class object rewrites only the changed parts of its declaration, so comments, blank lines, `extends` and a `+` prefix stay.
- Editing a relationship keeps its authored arrow ends and the spelling of undeclared endpoints.
- A relationship from a class called `interface` or `node` is no longer read as a declaration, and `<<stereotype>>` without a colour is no longer read as a generic type.

## [1.2.0] - 2026-12-14

### Added

- **AI-assisted edits for Component diagrams** (#262). All ten diagram kinds now support them.
- **Version history opens on semantic review groups for every diagram kind**, both in the document and in project review (#254). A fresh document shows an empty state instead of a blank list (#265).
- **A second example** for Sequence, Use Case, Class, Component and State, and own thumbnails for the C4, WBS, Activity and Mindmap examples (#264, #270).
- **Toolbar hints** for Activity, Mindmap and WBS, and a readable hint beside an open inspector (#265, #270, #271).
- **File > Save as starter** works on C4 and State diagrams (#274).
- **Phone inspector as a bottom sheet:** on phone widths the inspector takes the lower half of the screen and the selected shape stays visible above it, on every kind except Gantt, which keeps its mobile task list (#282).

### Changed

- Component review is more accurate for the shorthands people type (#261).
- A removed Sequence participant is named in Version history review instead of being "Unclassified" (#274).
- The C4 outline lists each element once (#274).
- One rename policy in review: a name changed in place is reported as a rename on every kind, Probable when only the name ties old and new and Confirmed when a stable alias, id or label does. Probable renames can now be selected and applied in Version history (#279).
- Format source is disabled on Activity diagrams instead of refusing after the dialog opens (#278).
- Wheel zoom eases by time, so it feels the same on slow and fast machines (#263).
- The new-document chooser and the snapshot template load on demand, which trims the startup bundle (#255).
- Internal: one capability table per diagram kind drives per-kind branches, `buildReviewGroups` is split into one reviewer per kind, `App.tsx` shrinks through several extractions, and source files have line budgets (#260, #266, #267, #269, #272, #280).

### Fixed

- A line PlantUML rejects now counts as an issue even when the editor preserves it (#274).
- Class inspector title capitalisation (#265).

### Developer

- AI edit eval tasks for Mindmap, WBS, State, C4, Class, Use Case and Activity (#257).
- The CI job summary lists failed and flaky Playwright tests (#259). Several flaky end-to-end tests now wait for the first diagram fit (#258, #275, #281), and `npm run test:e2e:agent` works on Windows with its own port (#271).
- Documentation and plan updates (#252, #256, #273).

## [1.1.0] - 2026-12-06

### Added

- **New diagram types:** Mindmap (#135-#143, #153), State (#188-#200) and C4 with the bundled C4-PlantUML library (#168-#176). Each has parsing, diagnostics, an outline, visual editing on the canvas and in Stage, editor parity (rename, references, bulk edits) and semantic review in version history. Mindmap also has bulk actions and copy, paste and duplicate for selected nodes.
- **AI-assisted edits:** describe a change to a selected part of a diagram and review the proposal before applying it. Bring your own key for Anthropic, OpenAI or xAI (#146-#151). Supported for every diagram kind: Sequence, Gantt, C4, State (#149, #150, #177, #202), Mindmap (#237), WBS (#243), Class (#247), and Use Case and Activity (#251).
- **GitHub and GitLab:** open files from repositories, propose changes as pull or merge requests, propose new files, and merge upstream changes first (#160-#167). The GitLab client is tested against mocks only.
- **Snapshots:** Export to a read-only HTML file for a diagram or a whole document, with Gantt task details on hover and optional PlantUML source (#155-#159).
- **Diagram review CLI and CI:** the private `plantuml-ultimate` command with `check`, `review` and `report` (#207, #208, #223, #225, #227, #228), team rules in `.plantuml-ultimate.json` (#233), a GitHub workflow that comments on pull requests (#226), a GitLab CI template (#234) and "Open in PlantUML Ultimate" links (#232).
- **Icons and includes:** `!include` support with sprites rendered in diagrams (#168, #169), and bundled icon sets (Font Awesome 5, Material, Devicon, Kubernetes) with completion, an icon picker and credits (#178-#185, #206, #210, #219).
- **Gantt:** tasks can start after several predecessors (#132) and quick fixes for repeated anchors and duplicate starts (#128).
- **Semantic review for every diagram kind:** review groups for Mindmap and WBS (#242), Class (#244), and Use Case and Activity (#248), including title, caption and direction changes in Mindmap and WBS (#246). Version history highlights both ends of a changed relationship (#250).
- **Render diagnostics:** a PlantUML "Syntax Error? line N" that the app's own parsers accept now counts in the status bar and is listed in Issues with the offending line (#239).
- **Gantt starter:** the default starter shows dependencies, people and a milestone (#245).
- **Guide:** examples for State and C4, realistic sprint progress and relative Gantt examples (#241, #246).
- **Interface:** one toolbar row per diagram preview with a More menu (#203), small diagrams open at the Fit zoom (#199), inspectors apply edits as you type (#215), Gantt display options and diagram text moved into Diagram options (#218, #221, #222, #224), and the chooser and Settings categories became tabs (#144, #154, #212).

### Changed

- Faster startup and preview: performance roadmap (#113), a static app-shell outline before the main chunk runs, a precache limited to the app shell, lazy chunks with a bundle-size budget (#197), and a preloaded renderer engine.
- The Gantt critical path report reserves layout space instead of overlaying the diagram (#220).
- The crash-recovery journal is written per document, and undo history is capped by size as well as step count (#204, #205).
- Text files are checked out with LF on every platform (#133).
- Removed the GPL sunlust theme (#187).

### Fixed

- The status bar no longer says "No issues" beside a PlantUML syntax error, and the "+" button stays visible at the end of the tab strip on phones (#239).
- WBS `left to right direction` and similar lines stay flagged, because PlantUML rejects them (#249).
- A feature that fails to render no longer unmounts the editor, and uncaught errors and unhandled rejections show a notice. Renderer failures retry, and a slow superseded render no longer kills the renderer worker (#198).
- Dialogs that ignored Escape, a command palette click that closed what it opened, and menus that opened off-screen (#174).
- Inspector edits made while the editor sync was pending are kept (#214), and only the tab that accepted a service-worker update reloads.
- CRLF line endings survive WBS and Mindmap node edits (#152).
- C4 aliases passed to element-declaring procedures count as declared (#229).
- Dependency updates for security advisories: minimatch (#131, #236), cross-spawn (#209), ws (#211) and dompurify (#236).
- Several flaky end-to-end tests (#125, #130, #213, #216, #217, #230, #235).

## [1.0.0] - 2026-11-13

First stable release. The document format, project files, Jira integration and collaboration protocol are now the baseline for future compatibility.

### Added

- **Portable documents and connected projects:** single-file PlantUML Ultimate documents that embed a whole project, a project navigator with live link status, links between diagrams and between Gantt tasks, linked diagrams opened from task hover cards, project-wide change review with exported reports, and saved what-if scenarios stored inside documents.
- **Semantic change review and version history:** review of diagram changes by meaning rather than text, rendered highlights in zoomable side-by-side comparisons, comparison of imported diagram versions, atomic review of Gantt dependencies, and compound Sequence changes grouped and linked to source.
- **Gantt forecasting and reporting:** progress-aware forecasts with completion visuals, explanations of project finish causes, resource-conflict previews, an editable forecast time zone, a reviewed apply-to-plan workflow, task check-in reports, delivery outlook and progress history, schedule reports with sorting and navigation to tasks, and baseline comparison of dependencies and project finish dates.
- **Delivery Scenario Lab:** interactive what-if planning with Gantt syntax editing and linked zoom and scrolling in the base plan preview.
- **Gantt scheduling and editing:** critical-path analysis with working-day slack, free and total slack on hover, filters for critical tasks, schedule validation with safe conflict repairs, task duplication, multi-select, relationship order repair, native PlantUML themes, and new charts that start from today with the current date highlighted.
- **Syntax repair and Problems workspace:** consolidated diagnostics and fixes with previewed replacements, repairs for keyword typos, missing brackets, quotes, boundaries and block terminators, explanations for manual repairs, and validation against official PlantUML examples.
- **More diagram editing:** visual Component diagrams, WBS node links, icons and multiline labels, WBS-to-Gantt conversion and in-node completion, Use Case connections by dragging between nodes, and PlantUML themes for every diagram kind.
- **Navigation and interface:** a command ribbon replacing the workspace menus, a searchable diagram outline that opens inspectors, Stage (an opt-in canvas-first view), onboarding and settings, a recent-changes menu, starter examples, more export options, zoom up to 1000 percent, and sharing of whole documents in live collaboration.
- **Help and discovery:** training videos and a course index in Help, a crawlable diagram guide, and improved search metadata.
- **Jira:** connections using API tokens, synchronized start and due dates, and live status for Gantt tasks linked to Jira issues, with a status badge on the bar, optional issue keys, a Jira section in the task card, and the same markers in exports (see `docs/jira-linked-tasks.md`).

### Changed

- Multi-diagram projects are called documents in the interface, and legacy import menu actions were removed in favour of single-file projects.
- Diagram zoom is stored in natural-size units, so 100 percent is the diagram's real size.
- File actions are grouped into submenus, with project and diagram opening kept separate.
- Internal: the application, Gantt, Class, Sequence, Activity, Use Case and WBS code was split into feature modules, and the stylesheet into ordered chunks, with no intended behaviour change.

### Improved

- **Performance:** lazy loading of diagram editors, reports, export, help, collaboration and bundled themes, a warm renderer that survives syntax errors and cancellations, renders cancelled when superseded, analysis reused between keystrokes, and faster opening, rendering and navigation of large documents.
- **Recovery:** preserved diagram scroll, selection and keyboard focus through edits, undo, dialogs and renders, recovery of healthy workspace copies when browser storage journals are damaged, and clear explanations of stale previews with consistent render recovery.
- **Exports:** guidance for oversized image exports, memory released after raster exports, and exports blocked unless the render is current.
- **Interaction:** smoother mouse wheel and touchpad zoom and scrolling, clearer editor selection contrast, undo that includes derived edits, and more reliable drags across browsers.
- **Release and delivery:** release gates for recoverable browser flows, faster pull-request validation, source-trusted Pages deployment, and documented verification and recovery.

### Fixed

- Gantt dependency, date, resource, same-row, hitbox, drag and resize problems, including forecast stability, time zones and resource workload.
- Version history and review mislabelling, such as replaced task starts and moved dependent tasks.
- WBS parent resolution that now matches PlantUML's depth-only rule, and unreadable WBS and mind map nodes in several bundled themes.
- Embedded project saves wrongly marked as unsaved, stale quick fixes after creating a document, and link indexes that re-dirtied saved projects.
- Collaboration snapshots echoing stale edits.
- Many Firefox, WebKit and Chromium interaction problems in menus, the startup chooser, toolbars and inspectors.

### Security

- Hardened the Workers, trust boundaries and credential transport, and the Jira session handling used by API-token connections.
- Tightened the page Content Security Policy, removing `data:` scripts, and fixed SVG sanitization boundaries.
- Guarded diagram links, fixed CodeQL alerts, and updated vulnerable dependencies.

## [0.2.0] - 2026-09-07

### Added

- Interactive WBS editing and complete visual editing workflows for Gantt, Sequence, Use Case, Class, Activity, and WBS diagrams.
- Semantic symbol highlighting, reference navigation, document-wide rename actions, diagram actions, and unified diagnostics across diagram types.
- Structured Class member and parameter editing with type reference completion.
- Gantt schedule analysis, start and end dependency anchors, live schedule conversion, and improved task, divider, and dependency interactions.
- Installable offline PWA support, operating-system PlantUML file handling, and update notifications.
- External-file change detection with three-way merging for concurrent local and external edits.
- Private-link live collaboration with editor and viewer roles, presence, attributed version history, link rotation, and persistent Worker-backed rooms.
- Remote-edit highlighting across source and diagrams, including participant attribution on Gantt changes.
- Jira integration for importing issues and blocking dependencies, reviewing synchronization changes, and publishing approved Gantt schedule updates.
- Automated deployment for the Jira integration Worker, including D1 migrations.

### Improved

- Keyboard accessibility, inspector focus behavior, mouse navigation for large diagrams, and cross-browser interactions.
- Immediate color-palette and dependency-inspector updates, with clearer visual color previews.
- Sequence structures, notes, references, and semantic references.
- Class package organization and member type references.
- Parser input bounds, generated-edit validation, renderer security, and collaboration security coverage.
- Production bundle caching, Safari rendering, and Chromium, Firefox, and WebKit CI coverage.
- Project documentation and custom-domain deployment behavior.

### Fixed

- Gantt dependency placement, separator dragging, task resizing, inferred dates, aliases, and resource preservation.
- Jira refresh behavior for dependencies, cleared fields, due-date-only issues, excluded tasks, and synchronization status.
- Selection and inspector stability across supported diagram editors.

## [0.1.0] - 2026-08-26

- Initial release of the local-first PlantUML editor.

[Unreleased]: https://github.com/HBrosenius/PlantUMLUltimate/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/HBrosenius/PlantUMLUltimate/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/HBrosenius/PlantUMLUltimate/compare/v0.2.0...v1.0.0
[0.2.0]: https://github.com/HBrosenius/PlantUMLUltimate/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/HBrosenius/PlantUMLUltimate/releases/tag/v0.1.0
