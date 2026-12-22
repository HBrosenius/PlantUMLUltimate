# K6: publish the CLI and add an MCP server — plan

Status: plan, 20 December 2026. Design only; no code is changed by this document. Audit item:
[K6](improvement-audit-2026-12-19.md#k6-agent-and-ci-bridge-publish-the-cli-add-an-mcp-server). The earlier plan for the CLI is
[B6](diagram-review-ci-plan.md); the owner decision it left open ("publishing is gated on R4", `packages/cli/package.json:5`) is
settled below.

Claims about today's code carry `file:line`. Anything marked _(inferred)_ was not read from code or measured.

## 1. Owner decisions (20 December 2026)

1. **Publish the CLI to npm, publicly, under the repository's MIT licence** (`LICENSE:1-3`, "PlantUML Studio contributors"). The owner
   accepts the support commitment.
2. **The npm name is `plantuml-studio`** (unscoped; free when checked). It runs as `npx plantuml-studio`.
3. **First release scope: `check` + `review` + an MCP mode.** `fix` and `render` come later (section 9).

What changes in the package because of 2:

| Field     | Today                                       | After                                                                            |
| --------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| `name`    | `@plantuml-ultimate/cli` (`package.json:2`) | `plantuml-studio`                                                                |
| `bin`     | `plantuml-ultimate` (`package.json:7-9`)    | `plantuml-studio` (primary) and `plantuml-ultimate` as an alias to the same file |
| `license` | absent (null) (`package.json:1-40`)         | `MIT`                                                                            |
| `private` | `true` (`package.json:3`)                   | removed                                                                          |
| `version` | `0.1.0` (`package.json:4`)                  | `0.2.0` for the first release (see 3.4)                                          |

**Alias decision (recommended): keep `plantuml-ultimate` as a second bin entry.** Nothing was ever published, but the name is in
`.github/workflows/diagram-review.yml:3,70`, the CLI README, `scripts/diagram-review-*.mjs` and the tests, and one extra line in `bin`
costs nothing. Drop it in a later minor release once the workflow uses the new name. The marker `<!-- plantuml-ultimate:review -->`
(`src/format.ts:17`) and the config file names `.plantuml-ultimate.json` and `.plantuml-ultimate-ignore` (`src/rules.ts`, `src/ignore.ts`,
inferred from `CONFIG_FILE_NAME` at `src/run.ts:7` and the usage text at `src/args.ts:79`) **stay as they are**: renaming them would break
every existing comment and team config for no user benefit. The app is branded "PlantUML Studio" (root `package.json:2`), so the user-facing
name now matches; the old name survives only in file names. Error prefixes (`plantuml-ultimate: ...`, `src/run.ts:60-75`) change to the new name.

## 2. Today's CLI

Package `packages/cli`, private, version 0.1.0, ESM (`package.json:2-6`). 3,725 lines in `src/` including tests (`wc -l`).

**Commands** (`src/args.ts:24-45` types, `src/args.ts:47-83` usage text, dispatch `src/run.ts:21-58`):

| Command  | Input                                                                                                          | Output                                                                 | Exit                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `check`  | optional files or directories; default: every PlantUML file in the working tree (`src/check.ts:56-73`)         | `text`, `json` or `markdown` on stdout (`src/format.ts:19`)            | 0 clean, 1 errors (or warnings with `--strict`) (`src/run.ts:30`) |
| `review` | `--base <ref>`, optional `--head <ref>` (default: working tree) (`src/args.ts:246-253`, `src/review.ts:91-98`) | same three formats (`src/format.ts:24`)                                | same (`src/run.ts:58`)                                            |
| `report` | `--base`, `--head`, `--out file.html` (`src/args.ts:214-228`)                                                  | one HTML file with rendered before/after pictures (`src/run.ts:32-48`) | 0 even if pictures fail (`src/run.ts:48`)                         |

Other facts:

- Exit 2 is usage error, invalid `.plantuml-ultimate.json`, Git error, or unexpected error (`src/run.ts:17`, `src/run.ts:59-75`).
- Before PR 4 it had to run inside a Git working tree, or it exited 2 (`src/run.ts:25-26`). **Before PR 4 there was no stdin input and no path-outside-Git input.** Files named on the command line must be inside the repository (CLI README, `check` section).
- Refs are validated (no leading `-`, a character whitelist, 200 chars) and passed to Git without a shell (`src/args.ts:86-100`, `src/git.ts:72`). Head can be a commit or the working tree (`src/git.ts:106`).
- JSON output has `version: 1` and is additive-only (`src/model.ts:3-4`); shapes are `CheckResult` (`src/model.ts:62-75`) and `ReviewResult` (`src/model.ts:76-100`). A `Finding` has `file`, optional `line` and `column`, `severity` (`error|warning|note`), `code`, `message` (`src/model.ts:9-18`).
- Finding codes seen in the checks: `missing-end`, `unmatched-end`, `remote-include`, `check-failed`, `project-manifest-invalid`, `project-document-missing` (`src/checks.ts:109-244`), plus parser codes and the team-rule codes (`src/rules.ts`).
- Limits: 1 MiB per file (`src/model.ts:130`), 200 reviewed files (`src/model.ts:136`).
- Syntax coverage: a file whose kind is unknown is reported "not checked" (`src/model.ts:20`). Sequence and C4 diagnostics were first missing from the CLI (learning `2026-12-04-b6-r2-cli-review-head-defaults-henrik.md`, "Tried and ruled out") and have since moved into `packages/diagram-sequence/src/diagnostics.ts` and `packages/diagram-c4/src/diagnostics.ts`; the CLI uses them (`src/checks.ts:43,50`).
- Network and writes: `check` and `review` fetch nothing and write nothing; includes are never followed (CLI README intro; the learning above). Only `report` writes a file and needs Playwright's Chromium.

**Workspace packages it bundles** (`package.json:15-28`): `diagram-activity`, `-c4`, `-class`, `-gantt`, `-mindmap`, `-sequence`, `-state`,
`-usecase`, `-wbs`, `language-core`, `project-model`, `review-core`. They export TypeScript source, which plain Node cannot run (`bin/plantuml-ultimate.mjs:2-3`).
The only third-party import in the CLI and those packages' sources is `playwright-core`, used by `report` (grep of `from "..."` imports across `packages/*/src`).
_(inferred: transitive dependencies of the diagram packages were not walked; the first build in PR 1 shows them.)_

**How `bin/` is built.** `scripts/build.mjs:10-20` runs esbuild: entry `src/cli.ts`, output `dist/cli.mjs`, bundled, `platform: node`, `target: node20`, ESM,
external `playwright-core`. Then `scripts/build.mjs:22-26` runs a Vite build of `apps/web/vite.headless.config.ts` into `dist/render` (the headless renderer for `report`, built from the
web app's modules). `bin/plantuml-ultimate.mjs:7-13` is a 13-line launcher that imports `dist/cli.mjs`, or prints "not built" and exits 2. `dist` is git-ignored (`.gitignore:2`).
`src/cli.ts:5-9` calls `run()` and sets `process.exitCode`.

**CI today.** `.github/workflows/diagram-review.yml:48` builds the CLI and `:70-80` runs `review` as `markdown` and `json`; `:116-134` runs `report` (best effort, Chromium).
`scripts/diagram-review-comment.mjs` posts the comment. `ci.yml` has no CLI-specific job; the CLI is built inside root `npm run build` (root `package.json:10`) and its tests run in the unit suite.
`release.yml:3-6` is tag-triggered (`v*`), runs `npm run validate`, and checks the tag against the root version (`release.yml:27-29`), but has no `npm publish` and no registry step (`grep "npm publish\|registry"` over workflows: none).

## 3. Publishable package

### 3.1 `package.json` after the change

```jsonc
{
  "name": "plantuml-studio",
  "version": "0.2.0",
  "description": "Check and review PlantUML diagrams in a Git repository, from the command line, CI or an AI coding agent (MCP).",
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/HBrosenius/PlantUMLUltimate.git",
    "directory": "packages/cli",
  },
  "homepage": "https://plantuml.brosenius.se/",
  "bugs": { "url": "https://github.com/HBrosenius/PlantUMLUltimate/issues" },
  "type": "module",
  "bin": { "plantuml-studio": "bin/plantuml-studio.mjs", "plantuml-ultimate": "bin/plantuml-studio.mjs" },
  "exports": { "./package.json": "./package.json" },
  "files": ["bin", "dist/cli.mjs", "README.md", "LICENSE"],
  "engines": { "node": ">=22" },
  "publishConfig": { "access": "public", "provenance": true },
  "dependencies": {}, // first release: only what is not bundled (see 3.2)
  "devDependencies": {}, // the 12 workspace packages, esbuild, vite, playwright-core move here
}
```

- **`exports`:** the CLI is a program, not a library. Only `./package.json` is exported, so nobody imports internals and the bundle can change freely. A programmatic API is out of scope _(open question 6)_.
- **`files`:** `dist/render` (the `report` harness) and the `playwright-core` peer are left out of the first release, because `report` is not in it. The repository README for `report` keeps working from a checkout. `LICENSE` must be copied or symlinked into `packages/cli` by the build, since npm packs from the package directory _(inferred: npm includes `LICENSE` only from the package directory)_.
- **`engines`:** `>=22` (owner decision, section 10): Node 20 reached end of life in April 2026. PR 1 moves `target: node20` (`scripts/build.mjs:16`) to `node22` and updates the README ("Node 20 or newer"). CI builds on Node 22 (`release.yml:26`), and the smoke test (section 7) runs on 22.
- **`repository`:** the actual GitHub URL is read from `git remote` in PR 1 (not stated in this doc because it was not checked). `directory` is required for provenance to link a monorepo package.
- **Bin file:** rename `bin/plantuml-ultimate.mjs` to `bin/plantuml-studio.mjs`. Keep its "not built" guard only for repository runs; a packed tarball always has `dist`. The `mcp` subcommand (section 6) is handled inside `run()`.
- Workspace packages become `devDependencies` because esbuild inlines them (`scripts/build.mjs:12-13`). A published package that depends on `"*"` workspace packages that are not on npm would not install, so this is mandatory, not tidiness.

### 3.2 Bundled versus runtime dependencies

| Item                                  | Decision                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 12 workspace packages                 | **Bundled** into `dist/cli.mjs` (already done, `scripts/build.mjs:12-13`).                                      |
| `@modelcontextprotocol/sdk` (+ `zod`) | **Not used.** Measured in PR 6: bundling it makes `dist/cli.mjs` 2.27 MB. The MCP server is hand-written (6.3). |
| `playwright-core`                     | Not in release 1. Today an optional peer (`package.json:34-39`); keep external when `report` ships.             |
| `esbuild`, `vite`                     | devDependencies only; never in the tarball.                                                                     |

**Install size (measured in PR 1, `npm pack --dry-run --json` in `packages/cli`, 20 December 2026).** Packed (tarball) 134,000 bytes (about 131 KB), unpacked 557,360 bytes (about 544 KB), 5 files:

| File                      |   Bytes |
| ------------------------- | ------: |
| `dist/cli.mjs`            | 524,446 |
| `README.md`               |  29,577 |
| `package.json`            |   1,657 |
| `LICENSE`                 |   1,086 |
| `bin/plantuml-studio.mjs` |     594 |

`dist/cli.mjs` has no import other than `node:` built-ins and no `@plantuml-studio` reference, so the 12 workspace packages are inlined and moved to `devDependencies` in PR 1. The CI limit (3.3) is about 1.5x the unpacked figure (about 840 KB) before the MCP server of PR 6 (which added about 48 KB; see 6.3).
The user-visible cost is one tarball and no `node_modules` tree when everything is bundled, which makes `npx plantuml-studio` start fast.

### 3.3 Dry-run check in CI

A new job (or step in `ci.yml`'s `validate`) after `npm run build`:

```sh
cd packages/cli
npm pack --dry-run --json > "$RUNNER_TEMP/pack.json"
node ../../scripts/check-cli-pack.mjs "$RUNNER_TEMP/pack.json"
```

`scripts/check-cli-pack.mjs` (new, small) fails when: the file list is not exactly `bin/*`, `dist/cli.mjs`, `README.md`, `LICENSE`, `package.json`; any `src`, `*.test.*`, `.map` or `dist/render` file is present; `unpackedSize` exceeds the limit; `name`, `license`, `engines.node`, `repository.directory` or `bin` are missing; or `dependencies` contains `@plantuml-studio/*` or `workspace:`-style or `*` ranges. It follows the pattern of the existing `check:bundle-size` (root `package.json:38`, inferred as the model for a size gate).

### 3.4 Versioning and release

- **Version:** own semver, independent of the app (root `package.json:5` is 1.2.0, tags are `v*` for the app, `release.yml:3-6`). CLI tags use a prefix: **`cli-v0.2.0`**, so app tags do not trigger an npm publish. First public release `0.2.0` (0.x signals the MCP tool schema and the JSON output may still change; JSON output has its own `version: 1` field, `src/model.ts:4`). Go to `1.0.0` when the JSON and MCP schemas have survived one release without a breaking change.
- **Workflow `.github/workflows/publish-cli.yml`** (PR 6), trigger `push: tags: ["cli-v*"]`:
  1. checkout, Node 22, `npm ci`, `npm run validate`;
  2. verify `cli-v<version>` equals `packages/cli/package.json` version (the same check as `release.yml:27-29`);
  3. `npm run build -w plantuml-studio`, run the pack check (3.3) and the smoke test (section 7);
  4. `npm publish --provenance --access public` in `packages/cli`, with `permissions: { contents: read, id-token: write }` and `NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}`, inside a GitHub **environment** named `npm-publish` with a required reviewer (the owner), so a stray tag cannot publish alone.
- **Provenance:** `--provenance` needs `id-token: write` (the repo already uses it in `ci.yml:124`, `deploy-pages.yml:40`) and a public repository. It links each version to the commit and workflow run on the npm page. No signing keys to manage.
- **Never from an agent or local machine.** No step in the PR sequence runs `npm publish`; only the tagged workflow does, after the owner approves the environment.

### 3.5 Steps the owner does by hand

The same steps with the pre-release checks, in order: [releasing-cli.md](releasing-cli.md).

1. Check `plantuml-studio` is still free on npm immediately before the first publish (`npm view plantuml-studio` returns 404), and register it: the first publish creates it. If it has been taken, stop and choose another name.
2. Create an npm account/2FA for publishing if there is none, and create a **granular automation token** limited to publishing the single package `plantuml-studio` (for the very first publish the package does not exist yet, so use a short-lived token scoped to "all packages" for version 0.2.0, then replace it with a package-scoped one and revoke the first). Prefer npm **trusted publishing** (OIDC) after the first release, which removes the token entirely _(inferred from npm's documented feature; verify at that time)_.
3. Add the token as the repository (or environment) secret `NPM_TOKEN`. Never paste it into chat or a file.
4. Create the GitHub environment `npm-publish` with the owner as required reviewer.
5. Merge the PR sequence through PR 9, then create and push the tag: `git tag cli-v0.2.0 && git push origin cli-v0.2.0`, and approve the environment prompt.
6. After publishing: `npx plantuml-studio@0.2.0 --help` in an empty directory; check the npm page shows the provenance badge and MIT licence.
7. Decide, when asked, about listing the MCP server in directories (section 6.4); each directory is the owner's account.

## 4. `check` command

Today (section 2) it already takes files, directories or nothing, in a Git repository. Changes for the published version:

- **Inputs:** files, directories, and globs (`**/*.puml`) expanded by Node (`fs.glob` exists in Node 22, not 20, so use a tiny matcher or `git ls-files` pathspecs _(open question 4)_). **stdin:** `check -` (or `--stdin --stdin-name diagram.puml`) reads one document from stdin. It needs no Git repository, so the "not inside a Git working tree" error (`src/run.ts:25-26`) must be skipped for stdin and for explicit files outside a repository (a new "no-repo" source beside `workingTreeSource`, `src/source.ts:34`). Without this, an agent checking a scratch file in `/tmp` gets exit 2.
- **Output formats:** keep `text`, `json`, `markdown` (`src/args.ts:85`). Add **`sarif`** (SARIF 2.1.0) so GitHub code scanning and many editors show the findings inline: `ruleId` = `code`, `level` = severity (`note` maps to `note`), `region.startLine/startColumn` from `line/column` (`src/model.ts:9-18`). It is a small pure function over the existing `Finding[]`. Recommended yes, in its own PR (open question 1).
- **Exit codes:** unchanged: 0, 1, 2 (`src/run.ts:17`). Document that "file kind unknown" is a note and never an exit 1.
- **`--format json` stays `version: 1`**; stdin adds no field change, since `file` becomes the `--stdin-name` value.

## 5. `review` command

Today: `--base <ref>` required, `--head <ref>` optional, default the working tree (`src/args.ts:246-253`; learning `2026-12-04-b6-r2...`).

- **Two-file mode:** `review --base-file old.puml --head-file new.puml` for agents that hold two versions (before/after an edit) and for repositories outside Git. Implement as a `TreeSource` pair (`src/source.ts:9-16`, interface used by the Git sources at `:34` and `:70`) holding one path each, so `runReview` and the formatters are reused. The two files may be given as paths or `-` for stdin on one of them _(open question)_.
- **Refs:** unchanged (validated, resolved with `rev-parse --verify`, `src/git.ts:72`). Add the CI convenience `--base auto`? No: CI scripts compute the merge base themselves (`diagram-review.yml:50-70`); keep one way.
- **Output:** `text`, `json`, `markdown` as today; the markdown carries the comment marker used by the comment scripts (`src/format.ts:17`), so it stays byte-compatible. SARIF for review is **not** proposed: review groups are changes, not defects; only the check findings of changed files (`ReviewResult.findings`, `src/model.ts`) could be emitted and the benefit is low.
- **Exit codes:** unchanged (0 / 1 / 2). Note for agents: a semantic change that is only "unclassified, review the lines" is exit 0 (`docs/diagram-review-r0-spike.md:64` describes this fallback).

## 6. MCP mode

### 6.1 Transport and shape

`plantuml-studio mcp` starts an MCP server over **stdio** (JSON-RPC on stdin/stdout). Hard rule: **nothing else may write to stdout** in this mode; the current `run()` writes results through `io.stdout` (`src/run.ts:11-14`, `src/cli.ts:6-8`), so the mcp entry builds its own `Io` that never touches stdout and logs to stderr only. No network, no files written, no Git needed for the content-based tools. Streamable HTTP is out of scope.

### 6.2 Tools

All tools are read-only (`readOnlyHint: true`), take PlantUML **text** (agents have the text in context and often an unsaved file) and optionally paths, and return structured JSON plus a short text summary.

**`check`**

- Input: `{ source?: string, name?: string, paths?: string[], strict?: boolean }`. Exactly one of `source` (one document; `name` defaults to `diagram.puml`) or `paths` (files or directories, relative to the server's working directory, which must be inside the workspace root; no path may escape it, reusing `isSafeRelativePath`, `src/source.ts:17`).
- Output: the existing `CheckResult` (`src/model.ts:62-75`): `{ version, ok, files[], findings[{file,line,column,severity,code,message}], summary }`.

**`review`**

- Input: `{ before: string, after: string, name?: string }` or `{ base: string, head?: string }` (Git refs, as the CLI). Same one-of rule.
- Output: the existing `ReviewResult` (`src/model.ts:76-100`): files with review groups, `findings`, `summary`.

**`list_kinds`** (small, cheap to add)

- Input: none. Output: `{ kinds: [{ kind, label, syntaxChecks: boolean, semanticReview: boolean }] }` from `KIND_LABEL` (`src/model.ts:103`) and `REVIEWED_KINDS` (`src/model.ts:122`). Lets an agent know before it writes a Gantt versus a State diagram what is checked.

**`explain_diagnostic`**

- Input: `{ code: string }`. Output: `{ code, severity, meaning, fix }` from a static table keyed by the `code` values in 2. Recommended **later** (needs a reviewed text table of about 30 codes and a test that every emitted code has an entry); not in the first MCP PR.

Not in release 1: `fix`, `render` (section 9). Tool names are stable API once published; they are lower-snake-case verbs.

### 6.3 SDK dependency and size

**Decided in PR 6, by measurement (21 December 2026): no SDK; a hand-written JSON-RPC loop** (`src/mcp.ts`, `src/mcp-tools.ts`).
`@modelcontextprotocol/sdk` 1.32.3 and `zod` 4.6.7 were added as devDependencies, with only `server/mcp.js` and `server/stdio.js` imported, and
bundled by the existing esbuild build (esbuild resolved everything without errors):

| Variant                                        | `dist/cli.mjs` (bytes) | Tarball unpacked (bytes) | Tarball packed (bytes) |
| ---------------------------------------------- | ---------------------: | -----------------------: | ---------------------: |
| Before MCP (PR 4, for reference)               |                530,659 |                  564,061 |                      - |
| With the SDK (unminified, as the build does)   |              2,274,324 |                2,310,586 |                423,606 |
| With the SDK, minified (not shipped, measured) |              1,142,489 |                        - |                      - |
| **Hand-written server (shipped)**              |            **578,856** |              **616,993** |                146,850 |

The SDK variant is 3.3 times the 700,000 limit, and even minified it would be over it, so it fails the rule above. The hand-written server adds about
48 KB to the bundle (it includes PR 5's two-file review) and leaves the unpacked size at 616,993, 88% of the limit; the limit stays 700,000 and
nothing is added at runtime (`dependencies` stays empty). It speaks newline-delimited JSON-RPC 2.0: `initialize` (negotiates
2025-06-18, 2025-03-26 or 2024-11-05), `ping`, `tools/list`, `tools/call`, notifications ignored, `-32700` parse error, `-32600` invalid
request, `-32601` unknown method, `-32602` unknown tool or invalid arguments (checked against each tool's JSON Schema, no extra keys), `-32603` for a
bug; a tool that fails returns `isError: true`. Batches are not supported (removed from the 2025-06-18 spec). Cost of dropping the SDK: no
Streamable HTTP, no resources/prompts, and protocol upgrades are ours to follow; this is accepted for a stdio, tools-only server.

Original text of this section, kept for the record:

`@modelcontextprotocol/sdk` (official TypeScript SDK) with `zod` for input schemas. It is not in the repository today (`grep` of `package.json` files: none) _(inferred: version and bundled size to be measured in PR 4)_. To limit weight, import only `server/mcp.js` and `server/stdio.js`, and bundle with esbuild's tree shaking. If the bundle exceeds the limit set in 3.3, fall back to a hand-written minimal JSON-RPC loop (initialize, tools/list, tools/call is about 150 lines) rather than shipping the full SDK; decide on the measured number.

### 6.4 Registering it

All use the same command, `npx -y plantuml-studio mcp`:

- **Claude Code:** `claude mcp add plantuml-studio -- npx -y plantuml-studio mcp`, or a project `.mcp.json`: `{"mcpServers":{"plantuml-studio":{"command":"npx","args":["-y","plantuml-studio","mcp"]}}}` (checked in, so a team gets it).
- **Cursor:** `.cursor/mcp.json` with the same `mcpServers` object.
- **VS Code (Copilot):** `.vscode/mcp.json` with `{"servers":{"plantuml-studio":{"type":"stdio","command":"npx","args":["-y","plantuml-studio","mcp"]}}}`.
- **Claude Desktop, Windsurf, others:** their `mcpServers` config file with the same block.

**Verified 21 December 2026 (PR 7)** against the current official pages; the README carries only what was verified.

| Client         | Doc read                                                                                                                                                                                       | Result                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code    | https://code.claude.com/docs/en/mcp (docs.claude.com redirects here)                                                                                                                           | `claude mcp add [options] <name> -- <command> [args...]`; options such as `--transport stdio` and `--scope project` go before `--`. Project scope writes `.mcp.json` with top-level `mcpServers`; an entry without `type` is read as stdio. Confirmed as planned (the `--transport stdio` flag was added to the README). Only the first part of the page was read verbatim; the scope table came from a summary. |
| Claude Desktop | https://modelcontextprotocol.io/quickstart/user                                                                                                                                                | `claude_desktop_config.json` (macOS `~/Library/Application Support/Claude/`, Windows `%APPDATA%\Claude\`), `mcpServers` with `command` and `args`, no `type`. Confirmed.                                                                                                                                                                                                                                         |
| VS Code        | https://code.visualstudio.com/docs/copilot/customization/mcp-servers and https://code.visualstudio.com/docs/agents/reference/mcp-configuration                                                 | `.vscode/mcp.json` with `servers` and `"type": "stdio"` is still documented, but the reference now calls it the deprecated Local harness format (removal stated as February 2027) and points new Copilot setups at `.mcp.json` / `mcpServers`. The README shows the `servers` format with that caveat. **Changed from the plan.**                                                                                |
| Cursor         | https://cursor.com/docs/context/mcp and https://docs.cursor.com/context/model-context-protocol both answer 308 to unrelated pages (`docs.grok.com/...`, `cursor.com/docs`) on 21 December 2026 | **Not verified; left out of the README.** The planned `.cursor/mcp.json` with `mcpServers` is unconfirmed.                                                                                                                                                                                                                                                                                                       |
| Windsurf       | https://docs.windsurf.com/windsurf/cascade/mcp redirects to https://docs.devin.ai/desktop/cascade/mcp, which lists `.devin/mcp_config.json` and gives no stdio example                         | **Not verified; left out of the README.** The planned `mcp_config.json` path is not the one the current docs name.                                                                                                                                                                                                                                                                                               |

No page read states a Windows `cmd /c` requirement for `npx`. Directory listings (the official MCP registry, Smithery, and similar) are an owner step after release (3.5, step 7).

## 7. Tests and CI

Added to `npm run validate` (root `package.json:38`):

- **Unit tests** (vitest, already used in `packages/cli`, `package.json:13`): stdin and glob inputs, two-file review, the SARIF shape against a snapshot and a schema check, the mcp tool handlers called as functions (input validation, path escape rejected, stdout untouched).
- **MCP protocol test:** spawn `node dist/cli.mjs mcp`, speak JSON-RPC over stdio (initialize, tools/list, tools/call `check`), assert the response and that every stdout line is valid JSON-RPC. Uses the SDK's client in devDependencies if bundling made that cheap, otherwise raw JSON lines.
- **Pack check** (3.3), as a `validate` step after `build`.
- **Smoke test of the tarball**, `scripts/smoke-cli-pack.mjs`, run after the build in `ci.yml` (Linux, Node 22; plus Node 20 and a Windows job in the release workflow only, to save CI minutes):
  1. `npm pack` in `packages/cli` into a temp dir;
  2. `mkdir` a second temp dir outside the repository, `npm init -y`, `git init`;
  3. write a good `.puml` and a bad one (unclosed `@startuml`);
  4. `npm install <tarball>` (no registry access needed for the package itself; proves no unpublished workspace dependency leaked);
  5. `npx plantuml-studio check` expects exit 1 and a `missing-end` finding in `--format json`; the good file alone expects exit 0;
  6. `npx plantuml-studio mcp` handshake as in the protocol test;
  7. `npx plantuml-ultimate --help` expects exit 0 (the alias).
     Realpath caution from past work: temp dirs on macOS resolve through `/private`, so compare with `realpathSync(tmpdir())` (learning `2026-12-19-cli-tests-on-macos-tmpdir-realpath`).

The existing `diagram-review.yml` keeps using the in-repo build until PR 6 is released, then may switch to `npx plantuml-studio@<pinned>` (later, optional).

## 8. PR sequence

Each PR is independently mergeable and none publishes.

1. **Rename and publishable manifest.** New name, `plantuml-studio` bin plus `plantuml-ultimate` alias, `license`, `repository`, `engines`, `files`, `exports`; workspace packages to devDependencies; `LICENSE` copied at build; usage and error prefixes updated; workflow and README references updated; `private` stays `true` until PR 9. Records install size.
2. **Pack check.** `scripts/check-cli-pack.mjs` plus the `npm pack --dry-run` step in CI.
3. **Tarball smoke test.** `scripts/smoke-cli-pack.mjs` in CI (`check` only at this stage).
4. **`check` inputs and no-repo mode.** stdin, globs, running outside a Git repository. **Done (21 December 2026).** `check -` with
   `--stdin-name` (default `<stdin>`, 1 MiB cap; a terminal on stdin is exit 2, no auto-detection of piped input),
   globs through `fs.promises.glob`, and `check` without a repository for named files, directories, globs and `-`
   (`src/inputs.ts`, `directorySource` in `src/source.ts`). `check` with no inputs outside Git is still exit 2, now with a
   message that names the alternatives. Measured: `dist/cli.mjs` 530,659 bytes; tarball unpacked 564,061 bytes
   (limit 700,000). `fs.promises.glob` on Node 22.23.2 (the only 22.x available here): present, no `ExperimentalWarning`,
   handles `**`, `[ab]`, absolute patterns and names with spaces. **Not measured:** 22.0 to 22.16, which were not
   installable offline; Node's documentation lists `glob` as experimental in early 22.x, so there the function exists
   and may print one `ExperimentalWarning` to stderr (stdout and exit codes are not affected). `engines` stays `>=22`;
   if the API is missing the CLI exits 2 with "glob patterns need Node 22 or newer" (`expandGlob`). The tarball smoke
   test now runs without `git init` and adds one glob and one stdin invocation.
5. **`review` two-file mode.** _Done (PR 5)._ `review --base-file <before> --head-file <after>`, files only (`-` exits 2 with a message), works outside Git. One `TreeSource`-free path: `src/review-files.ts` reads the two files with `directorySource`, reuses `compare` and `checkSource`, and builds the same `ReviewResult` (base `{ ref: <before path> }`, head `{ type: "ref", ref: <after path> }`; different names show as a rename, so no JSON shape change). Different diagram kinds exit 2 (Git mode keeps listing them as "not reviewed"). Ignore rules, team rules and open-link options do not apply. Text, JSON and Markdown output reuse the existing formatters; Git-mode output is untouched. The tarball smoke test runs one two-file review.
6. **MCP server, `check` and `review` tools** (`plantuml-studio mcp`), protocol test, SDK size decision. **Done (21 December 2026).**
   Hand-written server, no SDK (6.3: the SDK made the bundle 2.27 MB against the 700,000 limit). `dist/cli.mjs` 578,856 bytes,
   tarball unpacked 616,993 (packed 146,850). Tools take `source`/`paths` (`check`) and `before`+`after` or `base`/`head` (`review`), plus
   `strict`, per 6.2; `check` runs through the CLI's own `run()` (so rules, ignore files and the file limits match) and `review` of two
   texts through `reviewTexts` in `src/review-files.ts`. `paths` are confined to the working directory (symlinks followed, globs and `-`
   refused). Tool failures are `isError` results; wrong arguments are `-32602`. Tests: in-memory protocol tests and a spawned-process test in
   `src/mcp.test.ts` (it bundles `src/cli.ts` with esbuild into a temp directory, so it needs no prior build); the tarball smoke test does
   an initialize, tools/list and tools/call round trip. Editor configuration snippets are PR 7; the README has the command and a tool table.
7. **`list_kinds` tool**, README setup for editors, and the agent-instructions snippet. **Done (21 December 2026).**
   `list_kinds` (`src/mcp-kinds.ts`) returns `{ extensions, kinds: [{ id, label, markers, syntaxChecks, semanticReview }] }` built from the
   registry (`DIAGRAM_KIND_ORDER`, `kindCliLabel`, `kindTagMarkers`, `capabilities.kindDiagnostics` and `semanticReview`), not a new list.
   `extensions` is one top-level list because the kind is detected from the text, not the extension; `markers` is the `@start`/`@end` pair.
   (Section 6.2 named `KIND_LABEL`/`REVIEWED_KINDS`; the registry holds the same data plus the markers.) Tests: tools/list, a call that
   matches the registry, `syntaxChecks` against `checkSource` on each kind's sample, a call with an argument is `-32602`, the spawned
   process; the tarball smoke test calls it. README: Claude Code, Claude Desktop and VS Code setup and an `AGENTS.md` / `CLAUDE.md`
   snippet; Cursor and Windsurf are left out because their docs could not be verified (6.4). Measured: `dist/cli.mjs` 578,934 bytes;
   tarball unpacked 619,618 (limit 700,000).
8. **SARIF output for `check`.** **Done (21 December 2026).** `check --format sarif` (`src/sarif.ts`, a pure function over `CheckResult`; `review` does not take it,
   `--format sarif` there is exit 2). One run, driver `plantuml-studio` with the package version (`Io.version`, from `cli.ts`) and the repository URL; `ruleId` = code, `level` = severity,
   `physicalLocation` with a repository-relative (cwd-relative outside Git) forward-slash path, percent-encoded per segment, and 1-based `startLine`/`startColumn` (no end: findings carry none).
   Standard input under the default `<stdin>` name has no location; `--stdin-name` gives one. `partialFingerprints` (`plantumlStudioFinding/v1`) hash code, file, message and the order among identical
   ones, not the line. Exit codes and the other formats are unchanged. **Rules:** there is no registry of diagnostic codes (the parsers build them as string literals; Sequence and C4 derive theirs from
   the message), so `rules` lists the codes present in the run, sorted, with a description made from the code ("unterminated-note" becomes "Unterminated note"); a fixed catalogue would need a registry in
   each parser package, which is a separate change. **Validation:** a structural test of the fields the output uses (`src/sarif.test.ts`); the full SARIF JSON schema was not vendored (it needs the network to
   fetch and is about 3,000 lines for one output). README has the GitHub Actions example (`github/codeql-action/upload-sarif@v4`, input `sarif_file`, checked against the action's `action.yml`;
   `if: always()` because `check` exits 1 on errors). The tarball smoke test runs one SARIF check. Measured: `dist/cli.mjs` 582,142 bytes (was 578,934); tarball unpacked 624,858 (limit 700,000), packed 149,976.
9. **Publish workflow** `publish-cli.yml` (tag `cli-v*`, environment `npm-publish`), set `private` to false, and the owner-steps README (`docs/releasing-cli.md` or a section here). Merging this does not publish; the owner tag does. **Done (22 December 2026).**
   `.github/workflows/publish-cli.yml` (actions pinned as in `ci.yml`; `permissions: contents read, id-token write`; steps: checkout, Node 22 with the npm registry, `npm ci`,
   tag-equals-version check, build, CLI tests, `scripts/check-cli-pack.mjs`, `scripts/smoke-cli-tarball.mjs`, `npm publish --provenance --access public -w packages/cli`
   with `NODE_AUTH_TOKEN` from `secrets.NPM_TOKEN`; the header comment says how to switch to trusted publishing). `packages/cli/package.json` is `0.2.0`, not private.
   Owner steps: [releasing-cli.md](releasing-cli.md). Validated with `@action-validator/cli` (it reports nothing and exits 0 on this file, and errors on a broken copy).
   **Owner decision (22 December 2026): `report` is not in 0.2.0.** The package excludes `dist/render`; `report` run from the installed package (no render harness) exits 2 with a message
   that names `npm ci && npm run build -w plantuml-studio` (`REPORT_NEEDS_BUILD_MESSAGE`, `src/run.ts`), checked before any Git or file work. From the repository build it works as before.
   Tests: `src/report-unavailable.test.ts` (both paths) and a step in the tarball smoke test. README says so. Nothing was published and no tag was created.
10. **`explain_diagnostic` tool** (after release; can ship as 0.3.0).

PRs 2 and 3 can run in parallel with 4 and 5. The release is cut after 9 (0.2.0 = PRs 1 to 9, with 8 optional).

## 9. Later steps (not in the first release)

- **`fix`** needs: the repair functions that live in `apps/web` moved into a workspace package, with no CodeMirror or DOM types (K6 text, audit line 357; the same move was the reason Sequence and C4 editor diagnostics are absent, learning `2026-12-04-b6-r2...`); an agreed rule that `fix` never writes by default (`--write` opt-in; the MCP tool returns a patch, not a file change); tests for each repair run on the CLI side; and a JSON/MCP output shape (`{ patches: [{ file, range, replacement, code }] }`).
- **`render`** needs: proof that `@plantuml/core` output in Node matches the browser's, which is unverified today (audit line 429 lists it as an open risk). Concretely: a parity test that renders the 20 or so starter examples in Node and in Chromium and diffs the SVG after normalising ids; the Node WASM/asset loading checked under `npx` (no `node_modules` layout assumptions); the packed size measured, since core is large; a decision on the existing `report` command, whose Playwright dependency it could remove (`package.json:34-39`, `scripts/build.mjs:22-26`). Until then `report` stays repository-only.

## 10. Risks and open questions

Risks:

- **Support commitment** (accepted by the owner): issues, schema stability, Node versions. Mitigation: 0.x, a stable `version` field in JSON (`src/model.ts:4`), a short SUPPORT note in the README.
- **Name or alias squatting:** `plantuml-studio` is free today only; the owner step 1 repeats the check. A typo-squat guard is not planned.
- **MCP tool schema is API.** A rename after release breaks agent configs; hence the small first tool set.
- **Prompt injection through diagram text.** Findings and review groups echo document text to the agent. The CLI already sanitises display text for Markdown (`sanitizeDisplayText` from `review-core`, imported at `src/format.ts:1`); the MCP output goes through the same sanitiser, and tool descriptions say the output is data. _(inferred: the exact set of sanitised fields in JSON output was not audited.)_
- **Path access.** MCP `paths` input is confined to the working directory using the existing relative-path guard (`src/source.ts:17`); symlink escapes are realpath-checked as `report --out` is (`src/report/output.ts`, learning `2026-12-19-cli-tests-on-macos...`).
- **Supply chain.** Few runtime dependencies (ideally none after bundling) and provenance reduce this; `npm audit` on the bundled SDK in the validate job.

Owner decisions on the open questions (20 December 2026):

1. **SARIF:** include, in its own PR (PR 8), for GitHub code scanning.
2. **Signing:** npm provenance only. No separate tarball signatures.
3. **Node floor:** `>=22`. Node 20 reached end of life in April 2026. The smoke test runs on 22.
4. **Globs:** use Node 22's built-in `fs.glob`, with no dependency. PR 4 checked it on 22.23.2 only (see section 8, item 4); Node 22.0.0 was checked on 22 December 2026 and works, with an `ExperimentalWarning` on stderr.
5. **Windows:** best effort, said so in the README, until a Windows smoke job is green.
6. **Programmatic API:** none in the first release. `exports` stays empty.
7. **Repository URL:** `https://github.com/HBrosenius/PlantUMLUltimate` (filled in section 3).
8. **MCP directory listings:** the owner chooses and submits them from their own accounts, after the release.
9. **Trusted publishing:** the first publish uses the `NPM_TOKEN`, because trusted publishing is configured on an existing package. Switch to trusted publishing and revoke the token right after 0.2.0.
10. **Two-file review:** files only, no stdin, in the first release.
