---
title: "AI drafts take pasted code, OpenAPI or SQL as fenced data, with rules only when there is material"
author: Henrik
date: 2026-12-22
branch: ai-draft-material
id: l-0e51e256
scope: repo
status: active
src: agent
touches:
  - README.md
  - apps/web/src/NewDocumentDialog.test.tsx
  - apps/web/src/NewDocumentDialog.tsx
  - apps/web/src/features/ai-edits/AiAssistantSettings.tsx
  - apps/web/src/features/ai-edits/AiEditDialog.tsx
  - apps/web/src/features/ai-edits/CopyPromptPanel.tsx
  - apps/web/src/features/ai-edits/WhatWillBeSent.tsx
  - apps/web/src/features/ai-edits/prompt.ts
  - apps/web/src/features/ai-edits/use-ai-edit-launcher.draft.test.tsx
  - apps/web/src/styles/14-ai-assistant.css
---

## Decided
- Material has its own fenced block before the description, and its rules are added only when there is material, because prompts without it must stay byte-for-byte the same.
- The secret warning names the kind and line but never blocks, because it is a guess. Unquoted lower-case YAML such as `password: hunter2` is not flagged, since it looks the same as a type declaration.
- With long material the preview shows nothing for a moment rather than an older text, because what is shown must be what is sent.

## Tried and ruled out
- Column types with a length, `email : VARCHAR(255)`: PlantUML reads a member with parentheses as a method, so `hide methods` removed those columns while the app's checks passed.
- `{field}` in front of such a column: PlantUML draws it, but the Class parser took it as part of the name.
- Saying that tables become "entities": the model then wrote `entity`, which the Class parser refused with "Unexpected closing brace".

## Watch out
- Unit tests did not find any of these. Give the copied prompt to a real model, run the reply through `checkPastedReply` and draw the result in the engine, because a reply can pass the checks and still lose parts in the drawing.
- Images are not supported yet.

In the code: apps/web/src/features/ai-edits/prompt.ts, MaterialField.tsx, material-secrets.ts, WhatWillBeSent.tsx.
