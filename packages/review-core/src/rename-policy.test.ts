import { describe, expect, it } from "vitest";
import type { DiagramKind } from "./diagram-kind";
import { applyReviewGroups, buildReviewGroups, isSelectableGroup } from "./semantic-review";

/**
 * The rename policy (docs/semantic-review.md, "One rename policy"): the same in-place name change reads as a rename
 * on every kind. Each pair renames `Zed` to `Zara` and changes nothing else. A removal plus an addition would be a
 * per-kind drift.
 */
const wrap = (body: string) => `@startuml\n${body}\n@enduml`;
const CASES: Array<{ kind: DiagramKind; before: string; after: string; title?: RegExp }> = [
  {
    kind: "sequence",
    before: wrap("participant Alice\nparticipant Zed\nparticipant Other"),
    after: wrap("participant Alice\nparticipant Zara\nparticipant Other"),
  },
  {
    kind: "gantt",
    before: wrap("[Plan] lasts 3 days\n[Zed] lasts 2 days"),
    after: wrap("[Plan] lasts 3 days\n[Zara] lasts 2 days"),
  },
  {
    // The label changes under a stable alias: a change of the person's label, as before.
    kind: "c4",
    title: /^Change person `zed`: label$/,
    before: wrap('!include <C4/C4_Context>\nPerson(zed, "Zed")\nSystem(app, "App")\nRel(zed, app, "Uses")'),
    after: wrap('!include <C4/C4_Context>\nPerson(zed, "Zara")\nSystem(app, "App")\nRel(zed, app, "Uses")'),
  },
  {
    kind: "state",
    before: wrap("[*] --> Idle\nstate Zed\nIdle --> Zed"),
    after: wrap("[*] --> Idle\nstate Zara\nIdle --> Zara"),
  },
  {
    kind: "class",
    before: wrap("class Base\nclass Zed\nclass Other"),
    after: wrap("class Base\nclass Zara\nclass Other"),
  },
  {
    kind: "usecase",
    before: wrap("actor Base\nactor Zed\nusecase Other"),
    after: wrap("actor Base\nactor Zara\nusecase Other"),
  },
  {
    kind: "component",
    before: wrap("component Base\ncomponent Zed\ncomponent Other"),
    after: wrap("component Base\ncomponent Zara\ncomponent Other"),
  },
  {
    // Activity steps are text, not names; its named containers (partitions, swimlanes) are what gets renamed.
    kind: "activity",
    before: wrap("start\npartition Plan {\n:Do;\n}\npartition Zed {\n:Do;\n}\nstop"),
    after: wrap("start\npartition Plan {\n:Do;\n}\npartition Zara {\n:Do;\n}\nstop"),
  },
  {
    kind: "mindmap",
    before: wrap("* Root\n** Plan\n** Zed"),
    after: wrap("* Root\n** Plan\n** Zara"),
  },
  { kind: "wbs", before: wrap("* Root\n** Plan\n** Zed"), after: wrap("* Root\n** Plan\n** Zara") },
];

describe("rename policy", () => {
  for (const { kind, before, after, title } of CASES) {
    it(`${kind}: renaming one element in place is a rename, not a removal and an addition`, () => {
      const groups = buildReviewGroups(before, after, kind);
      const titles = groups.map((group) => group.title);
      expect(titles.length, titles.join(" | ")).toBe(1);
      expect(titles[0], titles.join(" | ")).toMatch(title ?? /rename/i);
      expect(titles[0]).not.toMatch(/^(Remove|Add)\b/);
      // No alias or label ties old and new, so the rename is probable; C4 keeps its stable alias and stays confirmed.
      expect(groups[0]!.confidence).toBe(kind === "c4" ? "confirmed" : "probable");
      // Either way it can be ticked, and applying it alone gives the new source.
      expect(isSelectableGroup(groups[0]!)).toBe(true);
      expect(applyReviewGroups(before, groups, new Set([groups[0]!.id]))).toBe(after);
    });
  }
});
