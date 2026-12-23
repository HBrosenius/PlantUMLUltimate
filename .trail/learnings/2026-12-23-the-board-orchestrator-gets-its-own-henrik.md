---
title: The board orchestrator gets its own repository and shares only the board format with the diagram app
author: Henrik
date: 2026-12-23
branch: board-orchestrator-plan
cost: { minutes: 1, tokens: 7171 }
id: l-64bfa58b
scope: repo
status: active
src: agent
touches:
  - docs/kanban-diagram-plan.md
---

## Decided
The orchestrator will live in a new repository, because it works on any Git repository, needs short checks of its own, and a program that starts agents, merges and deploys should be kept apart from the web app. The app keeps the Kanban view, live reload and the format description. Format changes are made in the app's repository first.

In the code: docs/plan.md in the private plantuml-board repository, section 5.

## Tried and ruled out
- A package inside this repository: shares the parser directly, but every change waits for this repository's long CI and releases get mixed.

## Watch out
The runner copies the card reading and moving code, so both repositories must test the same sample boards. In the code: the parts needed from packages/diagram-tree and packages/diagram-wbs import only types from language-core.
