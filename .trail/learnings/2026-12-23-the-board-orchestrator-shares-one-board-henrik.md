---
title: The board orchestrator shares one board file on disk with the app instead of a live connection
author: Henrik
date: 2026-12-23
branch: main
cost: { minutes: 28, tokens: 193047 }
id: l-57bc5f61
scope: repo
status: active
src: agent
---

## Decided
Planned, not built. A local runner takes cards from a Kanban board and drives coding agents. The owner chose that runner and app share the board file on disk, because the published app's security policy blocks connections to programs on the computer. Also chosen: approval per card unless it is labelled auto, a total agent limit plus column limits, vague cards ask and wait, GitHub or other Git repositories with their own settings file, local first with a cloud runner possible later. The Kanban view is separate work.

In the code: docs/plan.md in the private plantuml-board repository; allowed hosts in apps/web/src/connect-sources.ts; the 5-second disk check in apps/web/src/use-document-files.ts.

## Tried and ruled out
- The runner serving its own local copy of the app with a live connection: works in every browser, but is more to build and maintain. Also declined as a planned later step.
- Fully automatic merging for every card: merging to main publishes the live site.
- One total limit only, or column limits only: the owner wanted both, so that a full review column stops new cards.

## Watch out
- A card can carry only one label. In the code: parseWbs reads `<<auto>> <<high>>` as one stereotype, `auto>> <<high`. Status therefore goes in sub-items, which moveWbsSubtree moves with the card.
- The app already reloads a file changed on disk by itself; the conflict dialog appears only when the tab has unsaved edits. What is missing is the other direction: the app cannot save back to a plain PlantUML file, only to its own document format, so cards cannot be moved from the app until that is built. Live view needs Chrome or Edge. In the code: checkExternalFiles, and the save function that falls back to saveDocumentAs when the file is not native, in apps/web/src/use-document-files.ts.
- Deploying is the bottleneck: branches must be up to date with main, a full main CI run took 46 minutes, and a new push to main cancels the run that contains the deployment.
