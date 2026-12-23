---
title: A picture for an AI draft is re-encoded in the browser and never stored
author: Henrik
date: 2026-12-23
branch: ai-images
id: l-e5cdf3b4
scope: repo
status: active
src: agent
touches:
  - apps/web/src/features/ai-edits/image-prep.ts
---

## Decided
An image for a new AI draft is always decoded, scaled and encoded again in the browser before it is sent, even when it is small enough already, because that is what removes metadata such as the place a photo was taken. It lives only in the open dialog and is not saved, logged or put in a backup.

"What will be sent" shows the picture itself, because the app cannot look for secrets in a picture as it does in pasted text.

## Tried and ruled out
Leaving column types in a database picture to the model: it wrote `VARCHAR[255]`, because a Class member with parentheses reads as a method. The prompt now asks it to start such a line with `{field}` and keep the parentheses.

## Watch out
Only one image per draft, and the latest choice wins: an earlier picture that finishes preparing later must be dropped.

Real requests with an image to the providers have not been tried, only a fake server.

In the code: `apps/web/src/features/ai-edits/image-prep.ts`, `use-draft-image.ts`, `prompt.ts` and the image parts of `provider-anthropic.ts` and `provider-openai.ts`.
