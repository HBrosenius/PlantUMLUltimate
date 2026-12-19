---
title: "K1: AI first drafts share the provider prompt, and are always reviewed"
author: HBrosenius
date: 2026-12-19
branch: k1-ai-drafts-copy-prompt
cost: { minutes: 90, tokens: 21754 }
id: l-4457a928
scope: repo
status: active
src: agent
touches:
  - apps/web/src/features/ai-edits/prompt.ts
  - apps/web/src/features/ai-edits/AiEditDialog.tsx
  - apps/web/src/NewDocumentDialog.tsx
---

decided: the no-key copy path builds its text with buildProviderRequest (same system prompt and user message a provider gets) in copy-prompt.ts, so the two cannot drift; a pasted reply goes through checkPastedReply, which uses the same checkProposal and the same review/render check as a provider reply (no retry, no network). Create mode is AiEditRequest.mode='create': per-kind syntax rules stay, but the edit-only base rules are swapped for short CREATE_RULES; the chooser's 'Create and draft with AI' creates the blank starter, then requestAiDraft (ai-edit-bridge) opens AiEditDialog with the description as instruction and the whole starter as scope. The result is never applied unreviewed: it lands as the normal whole-diagram review groups, not a special 'Create diagram' group. ruled out: keeping the Settings redirect when no key is set (the dialog now always opens; Send only shows with a key; the old e2e tests that expected the redirect were changed). watch out: App.tsx is at its line budget, so draft wiring lives in the launcher hook, which opens the dialog 60 ms after the request so the new document is active; clipboard writes can fail in Firefox/WebKit, so the prompt is also in a readonly textarea that gets selected on failure.
