---
title: Preview toolbar has one row and a More menu
author: HBrosenius
date: 2026-12-01
branch: ux/u1-preview-toolbar
cost: { minutes: 25, tokens: 19945 }
id: l-1c7e5009
scope: repo
status: active
src: agent
---

Decided: every diagram preview renders PreviewToolbar (zoom group, a few inline controls, a More menu with a fixed set of commands per kind) instead of its own button row; Ask AI is a menu item that exists only while the assistant is turned on in Settings (useAiAssistantEnabled). Ruled out: moving commands into the menu by measuring pane width, because commands would shift under the pointer and the toolbar would differ per width. Watch out: App clears the diagram selection on any pointerdown outside elements marked data-inspector-trigger or data-view-control, so a menu button or its panel without the marker silently deselects the task or message that Show selected and Ask AI act on; the menu root carries data-inspector-trigger. A menu that focuses its first item in a requestAnimationFrame needs tests to wait for that focus before pressing End or ArrowUp. Class and Activity container trays still stack under the row; they are content, not commands.
