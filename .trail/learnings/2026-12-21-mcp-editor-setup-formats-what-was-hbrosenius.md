---
title: "MCP editor setup formats: what was verified and what moved"
author: HBrosenius
date: 2026-12-21
branch: k6-pr7-list-kinds-and-setup
cost: { minutes: 261, tokens: 1091564 }
id: l-224f146d
scope: repo
status: active
src: agent
touches:
  - docs/k6-cli-mcp-plan.md
  - packages/cli/README.md
  - packages/cli/src/args.ts
  - packages/cli/src/cli.ts
  - packages/cli/src/mcp-tools.ts
  - packages/cli/src/mcp.test.ts
  - packages/cli/src/mcp.ts
  - packages/cli/src/review-files.ts
  - packages/cli/src/run.ts
  - scripts/check-cli-pack.mjs
---

## Decided
The README documents Claude Code, Claude Desktop and VS Code only. Each was checked against its current official page on 21 December 2026 (URLs in docs/k6-cli-mcp-plan.md, 6.4). `list_kinds` is built from the review-core kind registry, with one top-level extension list because kind is detected from text.

## Tried and ruled out
Cursor and Windsurf: their documented URLs now redirect (cursor.com/docs/context/mcp to an unrelated host, windsurf docs to docs.devin.ai with a different config path), so no format could be confirmed and neither is in the README. Do not re-add them from memory.

## Watch out
VS Code docs mark `.vscode/mcp.json` with `servers` as deprecated and prefer `.mcp.json` with `mcpServers`; re-check before the release.
