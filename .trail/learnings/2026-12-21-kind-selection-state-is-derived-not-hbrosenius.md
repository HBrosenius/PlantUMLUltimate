---
title: "Kind selection state is derived, not owned, by use-kind-selections"
author: HBrosenius
date: 2026-12-21
branch: c2-kind-selection-state
cost: { minutes: 27, tokens: 42203 }
id: l-fbbfc255
scope: repo
status: active
src: agent
touches:
  - apps/web/src/AddMenu.test.tsx
  - apps/web/src/AddMenu.tsx
  - apps/web/src/__snapshots__/kind-menus-golden.test.tsx.snap
  - apps/web/src/app/RibbonChrome.tsx
  - apps/web/src/app/build-stage-dock.ts
  - apps/web/src/app/use-app-commands.ts
  - apps/web/src/application-menus.test.tsx
  - apps/web/src/features/activity/descriptor.ts
  - apps/web/src/features/c4/descriptor.ts
  - apps/web/src/features/class/descriptor.ts
---

## Decided
app/use-kind-selections.ts derives a memoised KindOpenState and the propertySelection key from the per-kind controllers (useSequenceController, useWbsController, useMindmapSelection, ...). useInspectorOutsideClick takes (dismiss, setProject, projectInspectorOpen, kindOpenState). The effect depends on the memoised object so it re-registers on any selection change, as before.

## Tried and ruled out
Owning the selection state in one hook: App holds no loose selection useState values; each controller binds its selection to parsed documents, source highlighting and reveal callbacks, so moving state out would reorder hooks (see 10 Nov learning).

## Watch out
Do not replace the effect dependency with a boolean "any open": the re-registration on each selection change resets the registeredAt guard that ignores the opening click.
