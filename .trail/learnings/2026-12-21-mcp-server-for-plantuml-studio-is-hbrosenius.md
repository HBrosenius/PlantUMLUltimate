---
title: MCP server for plantuml-studio is hand-written because the official SDK blows the size limit
author: HBrosenius
date: 2026-12-21
branch: k6-pr6-mcp-server
cost: { minutes: 462, tokens: 1849547 }
id: l-e83d97d5
scope: repo
status: active
src: agent
touches:
  - docs/k6-cli-mcp-plan.md
  - packages/cli/README.md
  - packages/cli/src/args.ts
  - packages/cli/src/cli.test.ts
  - packages/cli/src/review-files.ts
  - packages/cli/src/run.ts
  - scripts/smoke-cli-tarball.mjs
  - apps/web/src/App.tsx
  - apps/web/src/app/use-inspector-dismissal.test.tsx
  - apps/web/src/app/use-inspector-dismissal.ts
---

## Decided
The `mcp` command is a small newline-delimited JSON-RPC loop with a tool table, not the official SDK. The `check` tool goes through the CLI's own `run()` with JSON output in memory, so rules, ignore files and file limits cannot drift from the CLI; two-text `review` shares `reviewTexts` with the two-file mode.

## Tried and ruled out
`@modelcontextprotocol/sdk` 1.32.3 with zod, importing only server/mcp.js and server/stdio.js, bundled by the existing esbuild build: dist/cli.mjs 2,274,324 bytes and tarball unpacked 2,310,586 against the 700,000 limit; minified still 1,142,489. The hand-written server: 578,856 and 616,993.

## Watch out
MCP stdout is for protocol lines only; nothing on the mcp path may write to it. The process test bundles src/cli.ts into a temp dir whose parent must hold package.json, because cli.ts reads ../package.json for the server version.
