---
title: "Shared diagrams travel inside the link, and the Git code loads only when used"
author: Henrik
date: 2026-12-22
branch: applink-pr
id: l-86925501
scope: repo
status: active
src: agent
---

## Decided
A shared diagram travels in the part of the address after `#`, packed with raw deflate, and opens in a read-only viewer. Nothing is stored until the reader chooses "Edit a copy", so following a link can never change or fill someone's workspace.

The Git clients had to leave the main bundle first: four approved features together would have passed the limit, and the clients are only needed when a repository is used.

## Tried and ruled out
Waiting for the lazy chunk before writing to the clipboard: WebKit only allows a clipboard write that starts inside the click, so the write starts at once and is handed a promise.
Raising the bundle limit: it exists to keep the first visit fast.

## Watch out
Anything in the main bundle that imports a dialog using a Git client statically pulls both clients back in. One such import (the review-link dialog) was hidden in `App`.
A link is not encryption. A password-protected document must keep asking before it is linked.

In the code: `apps/web/src/features/app-link/`, `features/git/git-clients.ts` (on demand) versus `git-hosts.ts` (main bundle), `render/capped-inflate.ts`.
