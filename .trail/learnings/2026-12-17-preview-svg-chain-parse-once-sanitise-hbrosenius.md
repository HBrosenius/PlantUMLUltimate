---
title: "Preview SVG chain: parse once, sanitise at the end (audit P7)"
author: HBrosenius
date: 2026-12-17
branch: fix-p7-overlay-single-parse
cost: { minutes: 90, tokens: 140365 }
id: l-f65bd41e
scope: repo
status: active
src: agent
---

The Gantt preview now parses the renderer's SVG once (parseSvgDocument in DiagramPreview's overlay memo); overlay, legend, Jira and remote-edit markers, schedule analysis and forecast edit that Document in place (the *InDocument / decorateCanonicalGanttDocument variants; the string functions remain as wrappers for dialogs and export). The decoration memo clones the overlay document, and the result goes to sanitizeSvgFragment as an element, so there is no serialise-then-parse between stages. Measured on Chromium with 200 tasks, a parse+serialise round trip costs about 1 ms (XMLSerializer 0.9, cloneNode 1.1) while DOMPurify costs about 22 ms for either a string or an element, so the audit's 'sanitize-decorated' time is the sanitiser itself, not the round trips. We kept the final sanitise: decorations set source- and peer-derived strings (legend colours, remote-edit colour and name, Jira status) as attribute values and the sanitiser does not validate CSS in style attributes, and the proof that no stage creates an unsafe node spans ~1500 lines. Dropping it would be the only real saving (~22 ms at 200 tasks) and needs a test that every decorator only creates allow-listed elements. Documents compare by identity where strings compared by value: reuseEqualSvg (isEqualNode) keeps the previous document when a recompute produces the same SVG, otherwise every rerender reinstalls the SVG (DiagramPreview.security.test covers it). The editor-gantt-creation e2e tests 'suggests inline task continuations' and 'opens the date action menu when a task inspector is already open' time out on data-initial-fit about half the runs on main too.
