# Security audit — 15 December 2026

Reviewed revision `e3896236` (main, after release 1.2.0). Read-only audit: no application
changes. Previous audits: [2026-10-07](audits/2026-10-07-legacy-audit.md),
[2026-10-26](audits/2026-10-26-app-review/README.md).

Since the 26 October review the app gained the `plantuml-ultimate` CLI (check, review,
offline HTML report), pull/merge request review in GitHub Actions and a GitLab CI
template, "Open in PlantUML Ultimate" links, AI edits for every diagram kind, bundled icon
includes (Kubernetes, Font Awesome, Material), GitHub/GitLab file access and a production
service worker. This audit covers those, the two Cloudflare Workers, the web app's
rendering boundary and the supply chain.

**No High-severity issue was found.** No XSS, cross-room authorization bypass, credential
exfiltration or SSRF was demonstrated. The most important findings are a token exposure in
the GitLab CI template, a quadratic regex that can hang the editor, and a CPU/storage cost
an editor can force on a collaboration room.

**Fix status (16 December 2026):** every finding is fixed on `main`. S1 and S2 were fixed in
this report's own PR (#285); the rest in PRs #286–#293, all merged on 16 December 2026. The
Fix column in the summary and the **Status** line under each finding name the PR and its
merge commit, and [Fix status and merge history](#fix-status-and-merge-history) at the end
lists the merges and what to check before deploying.

## Summary

| ID  | Severity | Area            | Finding                                                                         | Evidence                    | Fix                               |
| --- | -------- | --------------- | ------------------------------------------------------------------------------- | --------------------------- | --------------------------------- |
| S1  | Medium   | GitLab template | Anyone who can push a branch can read the note-posting token                    | Config/code reading         | Fixed, #285 (`c242b842`)          |
| S2  | Medium   | Web rendering   | `!include` regex is quadratic: one line can hang the tab on every reload        | Measured                    | Fixed, #285 (`c242b842`)          |
| S3  | Medium   | Collaboration   | One editor can make every update rebuild and rewrite the whole room             | Code reading, no load test  | Fixed, #286 (`6173621a`)          |
| S4  | Medium   | CI/CD           | Cloudflare deploy token is visible to `npm ci` and test steps                   | Config reading              | Fixed, #286 (`6173621a`)          |
| S5  | Low      | Web / AI keys   | `connect-src https:` lets any injected script send remembered keys anywhere     | Config reading              | Fixed, #287 (`c3ee77dd`)          |
| S6  | Low      | Review comments | Diagram labels can `@mention` users and teams in the bot comment                | Code reading                | Fixed, #287 (`c3ee77dd`)          |
| S7  | Low      | CLI output      | Bidi overrides and C1 controls are not cleaned from paths and labels            | Code reading                | Fixed, #288 (`b9052c29`)          |
| S8  | Low      | Web rendering   | Dark-stage recolour rewrites sanitised SVG with regexes and skips re-sanitising | Code reading, not exploited | Fixed, #288 (`b9052c29`)          |
| S9  | Low      | CI/CD           | Pages build job holds `pages: write` and `id-token: write`                      | Config reading              | Fixed, #289 (`4530839c`)          |
| S10 | Low      | Dependencies    | `css-what` 8.0.0 (moderate advisories) ships in the render worker               | `npm audit`                 | Fixed, #289 (`4530839c`)          |
| S11 | Low      | AI edits        | Diagram text can close the prompt's code fence (prompt injection)               | Code reading                | Fixed, #290 (`0ef894fa`)          |
| S12 | Low      | Collaboration   | Traffic-budget overrun is reported as "access denied" and never retried         | Code reading                | Fixed, #290 (`0ef894fa`)          |
| S13 | Low      | Collaboration   | Handshake failures (revoked, forbidden, full) still look like an outage         | Code reading (Oct item 3)   | Fixed, #291 (`5e49702e`)          |
| S14 | Low      | Jira Worker     | `/oauth/start` writes a D1 row per unauthenticated GET, no rate limit           | Code reading                | Fixed, #291 (`5e49702e`)          |
| S15 | Low      | Jira Worker     | OAuth reconnect leaves the previous session's tokens in D1                      | Code reading                | Fixed, #292 (`d0dd6d58`)          |
| S16 | Low      | Jira Worker     | Concurrent token refreshes may end the session                                  | Unverified                  | Fixed, #292 (`d0dd6d58`)          |
| S17 | Info     | Various         | Hardening notes (see end)                                                       |                             | Fixed, #293 (`34a05085`) and #289 |

## Medium

### S1 — GitLab template exposes the note-posting token to every branch pusher

`templates/gitlab/diagram-review.gitlab-ci.yml:23-27` tells users to create
`PLANTUML_ULTIMATE_GITLAB_TOKEN` as a project access token with role Developer and scope
`api`, masked but **not** protected. A merge request pipeline takes its CI configuration
from the source branch, so a project member can push a branch whose `.gitlab-ci.yml`
replaces the review job with one that sends `$PLANTUML_ULTIMATE_GITLAB_TOKEN` to an
outside host. Masking only hides values in logs. The fork check in
`scripts/diagram-review-gitlab-note.mjs:194` is inside the job being replaced.

The attacker gets a long-lived `api` token for the project that outlives their own
membership and acts as the bot. The SECURITY section (line 41-43) also says the job "does
not run any code from the merge request", which is wrong for this threat.

**Status:** fixed in #285 (merged as `c242b842`) in the template header and the CLI README: they now say every branch pusher can read the token, recommend the Reporter role and a short expiry, and offer `PLANTUML_ULTIMATE_POST_NOTE: "false"` as the no-token option.

**Fix:** document plainly that every branch pusher can read the token; recommend the
lowest role that can post MR notes and a short expiry; or post the note from a pipeline the
merge request cannot change (protected branch, scheduled or downstream pipeline). Correct
the SECURITY text.

### S2 — `!include` directive regex is quadratic (editor ReDoS)

`apps/web/src/render/includes.ts:145`:

```ts
const INCLUDE_DIRECTIVE = /^(\s*)!\s*(include(?:_once|_many|url|sub|def)?)\b\s*(.*?)\s*$/i;
```

The lazy `(.*?)` followed by `\s*$` backtracks over every run of whitespace. It runs on
every line in `expandIncludes` on the main thread whenever the source may contain
includes (`render/plantuml-source.ts:40`, from `use-renderer.ts`). Measured in Node with
`"!include x" + " ".repeat(n) + "y"`:

| n      | time   |
| ------ | ------ |
| 20,000 | 153 ms |
| 40,000 | 585 ms |
| 80,000 | 2.2 s  |

At the editor's size limit this projects to over a minute. A document carrying such a
line (from an open link, a collaboration room, an import or a shared repository) hangs the
tab, and workspace restore hangs it again on reload.

**Status:** fixed in #285 (merged as `c242b842`): the target is now captured greedily (`\b(.*)$`) and trimmed in code; `includes.test.ts` checks a 200,000-space line finishes in under a second.

**Fix:** `/^(\s*)!\s*(include\w*)\b[ \t]*(.*)$/i` and `.trim()` the target, or cap line
length before matching. Add a timing regression test, like the Gantt arrow-chain one.

### S3 — One editor can monopolise a collaboration room

**Status:** fixed in #286 (merged as `6173621a`). Accepted updates are applied to the live document and validated there, appended to a `room_updates` table, and compacted into the snapshot every 100 updates or 256 KB, near the size limit, and when the last socket closes. Measured on a 1.2 MB room: 5.0 → 2.2 ms per update, 108 MB → only the update bytes written for 90 updates. Rolling the Worker back after deploy would lose edits made since the last compaction.

`apps/collaboration-worker/src/index.ts:375-385`: every binary update creates a new
`Y.Doc`, re-applies the full room state, applies the update, validates the whole document,
encodes it, and `persist()`s up to 1.9 MB to SQLite. The per-socket budget allows 600
messages per 10 s (`:349`). An editor sending tiny valid updates at that rate costs work
proportional to room size on a single-threaded Durable Object, stalling peers and
multiplying storage writes. Reasoned from code; no load test was run.

**Fix:** validate the update against the live document (or a cheap structural check)
instead of rebuilding a copy every time; debounce `persist()` (for example 1–2 s, plus on
close/alarm); make the byte budget scale with room size.

### S4 — Cloudflare deploy token is visible to install and test steps

**Status:** fixed in #286 (merged as `6173621a`). The Cloudflare secrets are only in the `env:` of the `wrangler` steps; a separate step reports whether they are set.

`.github/workflows/deploy-collaboration.yml:22-24` and `deploy-integration.yml:23-25` set
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in job-level `env:`. The same job then
runs `npm ci`, unit tests, Playwright install and e2e tests before `wrangler deploy`. A
compromised dependency (install script or test-time code) can read and exfiltrate the
token and redeploy the Workers or change D1. These workflows run only on push to `main`
or manual dispatch, so fork PRs cannot trigger this.

**Fix:** move both secrets to the `env:` of the deploy step only (the "report missing
credentials" check can use a step output or `secrets` context in `if:`). Consider
splitting test and deploy into separate jobs.

## Low

### S5 — Broad `connect-src` turns any script injection into key theft

**Status:** fixed in #287 (merged as `c3ee77dd`). Built pages allow only the known hosts in `connect-src`; deployers add others with `PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC` (strictly validated). The app explains a blocked host instead of a network error.

`apps/web/index.html:9` sets `connect-src 'self' https: wss:`. Remembered AI keys are
stored in plain text in IndexedDB (`features/ai-edits/ai-settings.ts:170`), as are
remembered GitHub/GitLab tokens. Any future script injection could read them and send them
to any host. The sanitiser boundary currently holds, so this is defence in depth.

**Fix:** narrow `connect-src` to known hosts (`api.anthropic.com`, `api.openai.com`,
`api.x.ai`, `api.github.com`, the two Worker origins, `wss:` for the collaboration
Worker). Custom GitLab hosts and custom collaboration servers need a story first (for
example an explicit user-added allowlist), so verify before tightening.

### S6 — Diagram labels can `@mention` people in review comments

**Status:** fixed in #287 (merged as `c3ee77dd`). `escapeMarkdown` puts U+2060 after `@` (not in email addresses), GitLab `%` and `$` references.

`packages/review-core/src/review-markdown.ts:16-23` (`escapeMarkdown`) escapes HTML and
Markdown punctuation but not `@` (nor GitLab's `%`/`$` reference sigils). Group titles
embed diagram labels verbatim (for example `tree-review.ts:596-625`, `usecase-review.ts`)
and are posted by `packages/cli/src/format.ts`. A PR adding `participant "@org/security-team"`
notifies that team on every push, under the bot's name. Limited to same-repo PRs and
same-project MRs.

**Fix:** neutralise `@` (for example insert U+2060 after it) or put labels in code spans.

### S7 — Bidi and C1 control characters reach CLI output

**Status:** fixed in #288 (merged as `b9052c29`). One `sanitizeDisplayText` rule for terminal, report and comment Markdown: controls become U+FFFD, bidi/invisible characters a visible `<U+XXXX>`.

`packages/cli/src/format.ts:36-43` and `packages/cli/src/report/build.ts:74-81` replace
only code points below 32 and 127. U+202A–U+202E and U+2066–U+2069 can make a path look
like a different file in the PR comment, report or terminal (Trojan Source). U+0080–U+009F
includes the 8-bit CSI, which some terminals interpret in `--format text`.

**Fix:** also replace U+0080–U+009F, U+200E/U+200F, U+202A–U+202E and U+2066–U+2069.

### S8 — Dark-stage recolour edits sanitised SVG with regexes

**Status:** fixed in #288 (merged as `b9052c29`). Recolouring only edits tags and `<style>` blocks, and the result is sanitised again (about 90 ms on a 610 KB SVG in Chromium).

`App.tsx:2409-2415` passes sanitised SVG through `recolorSvgForStage`
(`render/stage-recolor.ts:27-28, 200-209`), which rewrites markup with a regex whose
`[^;"}]+` capture is not tag-aware. The result goes straight into `innerHTML` /
`dangerouslySetInnerHTML` in the per-kind previews (Class, Sequence, Mindmap, WBS,
Activity, State, C4, Use Case) without a second sanitise; only `DiagramPreview`
re-sanitises. No exploit was found (deletion cannot add `<`), but the invariant
"only sanitised markup reaches a sink" is broken.

**Fix:** recolour on the parsed DOM fragment, or call `sanitizeSvg` after recolouring.

### S9 — Pages build job has deploy and OIDC permissions

**Status:** fixed in #289 (merged as `4530839c`). Only the `deploy` job has `pages: write` and `id-token: write`; checkouts use `persist-credentials: false`.

`.github/workflows/deploy-pages.yml:7-10` grants `pages: write` and `id-token: write`
workflow-wide; the `build` job (which runs `npm ci` and `npm run build`) inherits them.

**Fix:** set `permissions: contents: read` on `build` and grant `pages`/`id-token` only on
`deploy`.

### S10 — `css-what` 8.0.0 advisories

**Status:** fixed in #289 (merged as `4530839c`). `npm audit fix` moved css-what to 8.1.0; `npm audit` reports 0 vulnerabilities.

`npm audit`: 1 moderate, nothing higher. `css-what@8.0.0`
(GHSA-4x64-245j-54h4, GHSA-2xp8-p559-r942) comes in through `linkedom` → `css-select`, and
`linkedom` is imported by `apps/web/src/render/canonical.worker.ts`. Likely impact is at
most a render-worker crash. **Fix:** `npm audit fix` or an `overrides` entry for
`css-what >=8.1.0`. Note: one local `node_modules` had a stale DOMPurify 3.4.17 while the
lockfile pins 3.5.0; CI installs from the lockfile, so this affects only that checkout.

### S11 — Prompt fence can be closed by diagram text

**Status:** fixed in #290 (merged as `0ef894fa`). The document is fenced with more backticks than any run inside it, previous problems get their own fenced block, and the review warns about links a proposal adds.

`features/ai-edits/prompt.ts:198-209` wraps the source in a ` ```plantuml ` fence. A
line with three backticks ends it early, making injected text (from a collaborator or a
pulled file) look like instructions. The worst case is a proposal with unwanted edits or
`[[https://…]]` links, which the user still has to review and apply; `!include` changes
are rejected (`proposal-checks.ts`). **Fix:** use a fence longer than any backtick run in
the source, or XML-style tags; highlight new URLs in the review panel.

### S12 — Rate limiting looks like a revoked link

**Status:** fixed in #290 (merged as `0ef894fa`). The budget overrun closes with 4008; the client keeps edits and reconnects with backoff.

The Worker closes with 1008 both for an exhausted traffic budget (`index.ts:350`) and for a
viewer sending an update (`:371`). The client maps 1008 to a permanent `access-denied` and
stops retrying. A fast legitimate editor (a large paste) is told their link is invalid.
**Fix:** a dedicated 4xxx "rate limited" code with backoff.

### S13 — Handshake failures still look like an outage (October item 3, partly fixed)

**Status:** fixed in #291 (merged as `5e49702e`). Refused upgrades close with 4001 (revoked/expired), 4003 (bad credential) or 4029 (room full) instead of an HTTP error.

Post-connect close codes 4001/1008/1009/1007 now stop retries. Failures during the
WebSocket handshake (410 revoked/expired, 403 bad credential, 429 room full) reach the
browser as 1006, so the client retries six times over about a minute, then shows a generic
"unavailable". **Fix:** accept the socket and close with an explicit code, or add a small
HTTP status probe before connecting.

### S14 — `/oauth/start` can be spammed

**Status:** fixed in #291 (merged as `5e49702e`). `OAUTH_START_LIMITER` allows 10 starts per IP per minute, and each start deletes expired states first.

`apps/integration-worker/src/index.ts:151-162` inserts an `oauth_states` row for every
unauthenticated GET with no rate limit or Origin check; cleanup is opportunistic.
**Fix:** a rate-limit binding like the existing limiters, or keep the state in a signed
cookie.

### S15 — OAuth reconnect leaves the old session in D1

**Status:** fixed in #292 (merged as `d0dd6d58`). The callback deletes the browser's previous session; idle sessions expire after 30 days. Atlassian documents no 3LO token revocation endpoint, so Disconnect only deletes the row.

The OAuth callback (`index.ts:240-258`) stores a new session and sets a new cookie but
does not delete the session the browser previously had (the API-token path does, around
`:445-449`). Encrypted refresh tokens stay valid for up to 90 days; Disconnect does not
revoke the token at Atlassian either. **Fix:** delete the previous session hash in the
callback; consider a shorter idle expiry.

### S16 — Concurrent token refresh (unverified)

**Status:** fixed in #292 (merged as `d0dd6d58`). Refreshed tokens are stored with a compare-and-swap, and a failed refresh re-reads the row before deleting it.

`sessionFor` / `refreshTokens` (`index.ts:271-333`) are not serialised. If Atlassian
rotates refresh tokens without a reuse window, the second of two simultaneous refreshes
gets `invalid_grant` and deletes the session, showing as a random forced reconnect.
**Fix:** re-read the row after a failed refresh before deleting it.

## S17 — Info and hardening notes

**Status:** fixed in #293 (merged as `34a05085`): frame guard, trust checkbox for other
collaboration services, comment script from the base commit, decoded report SVG check,
narrower service-worker cache, versioned token encryption bound to the session, Worker
request logs off, and a 200-file review cap. `persist-credentials: false` came in #289 (`4530839c`).

- **Clickjacking:** mitigated in production by the Cloudflare response-header rule that
  sends `frame-ancestors 'self'` (`docs/release-and-recovery.md:58-62`). It depends on the
  DNS record staying proxied; consider a small `window.top !== window.self` guard as a
  fallback.
- **Collaboration link to another server:** a link's `server=` fragment can point at any
  endpoint. The dialog shows a warning (`CollaborationDialog.tsx:265-268`) and the user must
  press Join; the user's existing document is not uploaded on join. Consider requiring an
  explicit tick for non-default servers.
- **GitHub comment job** (`.github/workflows/diagram-review.yml:171-187`) runs the PR's own
  copy of `scripts/diagram-review-comment.mjs`; the comment there says nothing from the PR
  runs. No real exposure (forks are skipped, same-repo authors can edit workflows anyway),
  but correct the comment or check out the base ref.
- **`actions/checkout`** keeps the token in `.git/config` in ci/release/deploy jobs; add
  `persist-credentials: false` as `diagram-review.yml` already does.
- **Report SVG second check** (`packages/cli/src/report/svg.ts:197-207`) matches only a
  literal `url(`; CSS escapes or entities pass. DOMPurify and the report CSP
  (`default-src 'none'`) cover it.
- **Service worker** (`apps/web/vite.config.ts:225-229`) caches every same-origin GET by
  pathname. Safe today (no same-origin dynamic GETs); allowlist `/assets/` and known
  static paths before adding any.
- **Token encryption** (`apps/integration-worker/src/crypto.ts:32-50`): AES-GCM with random
  IVs is sound; add `additionalData` = session hash and a key-version prefix for rotation.
- **Worker logs** record the OAuth callback URL with `code` and `state`; both are
  single-use, so the risk is minimal.
- **Review cost:** files are capped at 1 MiB and rendering is bounded, but the number of
  changed files and review-core cost on a 1 MiB diagram were not measured.

## Status of the 26 October findings

| October finding                        | Status                                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1. Owner token lost on refresh         | Fixed for the tab: sessionStorage (`collaboration-owner.ts`), never in share links                        |
| 2. Large-room reconnect loop           | Fixed: equal 1.9 MB limits and state-vector diffs (`collaboration-session.ts:183-211`)                    |
| 3. Permanent failures shown as offline | Partly fixed; handshake failures remain (S13, fix in PR #291)                                             |
| 4. Jira partial publishing             | Fixed: per-issue results with uncertain / not-attempted states                                            |
| 5. No abuse budget or expiry           | Fixed with caveats: creation and request rate limits, 32 sockets, per-socket budgets, 24 h expiry; see S3 |
| 6. Dependency advisories               | Fixed (DOMPurify 3.5.0); one new moderate advisory (S10, fix in PR #289)                                  |

## Verified as sound

- **CLI git calls:** `execFile` with argument arrays, `--end-of-options`, `GIT_*`
  environment stripped, `core.fsmonitor=false`, `--no-ext-diff --no-textconv`; refs
  validated (`packages/cli/src/args.ts:94-100`) and resolved to object ids.
- **CLI paths:** safe relative paths, symlinks refused, `realpath` containment;
  `--out` must be `.html`, inside the repo or cwd, outside `.git`, not a symlink. Includes
  are never read or fetched.
- **`.plantuml-ultimate.json` / ignore file:** 64 KiB cap, key allowlist, `Object.hasOwn`,
  no prototype pollution; glob matcher builds no regex.
- **Offline HTML report and snapshot HTML:** all text escaped; CSP `default-src 'none'`
  (report: no scripts; snapshot: one hashed script); SVG through DOMPurify plus a second
  check; the rendering Chromium blocks every non-local request.
- **Open-in-app links:** https only (http for localhost), validated repo/ref/path, no
  credentials in the link, data in the fragment and removed after reading; content opens as
  a new document, never over the user's work.
- **Web rendering:** DOMPurify 3.5.0 with script, style, foreignObject, iframe, object,
  embed forbidden; `<use>` limited to `#` targets, images to inline raster data; every
  renderer result sanitised before display (except S8). Renderer frame is sandboxed
  (`allow-scripts` only) with `connect-src 'none'`.
- **Includes:** text expansion only from bundled libraries and document/repository/folder
  scopes; `..` above root, encoded traversal, drive letters blocked; `!includeurl`,
  `!import`, `%load_json`, `%getenv` and similar blocked.
- **postMessage:** renderer frame and page check `event.source` and a random channel; the
  Jira OAuth popup checks `event.origin`.
- **Diagram `[[url]]` links:** http, https and mailto only, menu first, `noopener,noreferrer`.
- **Imports:** gzip output capped by streaming, header capped, PBKDF2 iterations bounded,
  `__proto__` keys rejected.
- **AI edits:** off by default, per-provider consent naming the recipient, "What will be
  sent" shows the exact request body, nothing sent before Send; proposals reviewed with
  before/after renders and applied as one undo step; keys kept out of React state, logs
  and error messages; model id constrained by pattern.
- **Collaboration Worker:** roles enforced server-side (viewers cannot send updates, only
  the owner can revoke), constant-time token checks, 256-bit random ids and tokens,
  credentials in `Sec-WebSocket-Protocol` and URL fragments, `no-referrer`, Origin checks,
  updates validated on a copy before acceptance.
- **Jira Worker:** `__Host-` HttpOnly Secure cookies, Origin check on every `/api/*`
  route plus `SameSite=Lax`, allowlisted CORS with `Vary`, single-use OAuth state bound to
  a browser cookie and consumed atomically, allowlisted `return_url`, site URL restricted to
  `https://<x>.atlassian.net` (no SSRF), `redirect: "manual"` and 15 s timeouts, writes
  limited to summary, due date and one verified date field; no secrets in responses or logs.
- **Supply chain:** all third-party actions pinned to SHAs, Playwright container pinned by
  digest, default `contents: read`, no `pull_request_target`, PR data passed through
  `env:`, fork PRs get no secrets or write jobs, no install-time npm scripts, no committed
  secrets in the tree or history.

## Not verified

- Production Cloudflare edge/WAF rules beyond the documented response-header rule.
- A live load test for S3.
- Atlassian's refresh-token reuse window (S16).
- Every localStorage/IndexedDB restore path (no stored SVG/HTML reaching a sink was found).
- Review-core cost on very large diagrams in CI.

## Fix status and merge history

All nine PRs were merged to `main` on 16 December 2026, one at a time (branch protection
requires an up-to-date branch with passing checks), in this order:

| Order | PR   | Findings             | Merge commit |
| ----- | ---- | -------------------- | ------------ |
| 1     | #286 | S3, S4               | `6173621a`   |
| 2     | #287 | S5, S6               | `c3ee77dd`   |
| 3     | #285 | Report, S1, S2       | `c242b842`   |
| 4     | #289 | S9, S10, part of S17 | `4530839c`   |
| 5     | #290 | S11, S12             | `0ef894fa`   |
| 6     | #291 | S13, S14             | `5e49702e`   |
| 7     | #292 | S15, S16             | `d0dd6d58`   |
| 8     | #293 | S17                  | `34a05085`   |
| 9     | #288 | S7, S8               | `b9052c29`   |

- #291 and #293 were stacked on #290 and #292; each was rebased onto `main` after its base
  merged.
- #288 kept both changes to `escapeMarkdown`: `sanitizeDisplayText` runs first, then the
  mention escaping.
- After #291 merged, #292's session tests tripped the new `/oauth/start` per-IP limit; the
  tests now use a different client IP for each OAuth start (no Worker change).
- Before deploying #291, check that rate-limit `namespace_id` 1004 is unique in the
  Cloudflare account.
- After #293, Cloudflare no longer records automatic per-request logs for the Jira Worker.
- After #286, rolling the collaboration Worker back to an older version loses edits made
  since the last compaction.
- CI ran unit tests and the Chromium, Firefox and WebKit e2e suites on every PR. Not
  verified: a real deploy, and real Atlassian or GitLab servers.
