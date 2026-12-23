import { describe, expect, it } from "vitest";
import type { DiagramKind } from "./diagram-kind";
import { hasSemanticReview } from "./diagram-capabilities";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "./semantic-review";

// A Record keyed by DiagramKind fails to compile when a kind is added, so this list cannot go stale.
const KINDS: Record<DiagramKind, true> = {
  gantt: true,
  sequence: true,
  usecase: true,
  class: true,
  component: true,
  activity: true,
  wbs: true,
  kanban: true,
  mindmap: true,
  c4: true,
  state: true,
  plantuml: true,
};

const wrap = (body: string) => `@startuml\n${body}\n@enduml`;
const pick = (before: string, groups: ReviewGroup[], ...indexes: number[]) =>
  applyReviewGroups(before, groups, new Set(indexes.map((index) => groups[index]!.id)));

describe("hasSemanticReview", () => {
  it("is true for every kind with an editor, so Version history opens on the review groups", () => {
    for (const kind of Object.keys(KINDS) as DiagramKind[]) {
      expect(hasSemanticReview(kind), kind).toBe(kind !== "plantuml");
    }
  });

  it("gives the generic PlantUML kind line-level groups that apply on their own", () => {
    const before = '@startuml\nrobust "Web" as W\n@0\nW is Idle\n@100\nW is Busy\n@enduml';
    const after = before.replace("Idle", "Ready").replace("Busy", "Loaded");
    const groups = buildReviewGroups(before, after, "plantuml");
    expect(groups).toHaveLength(2);
    expect(groups.every((group) => group.confidence === "unclassified")).toBe(true);
    expect(groups.every((group) => group.leftTargets.length === 0 && group.rightTargets.length === 0)).toBe(true);
    expect(pick(before, groups, 0)).toBe(before.replace("Idle", "Ready"));
    expect(pick(before, groups, 0, 1)).toBe(after);
  });
});

describe("Apply selected on the newer kinds", () => {
  const cases: { kind: DiagramKind; before: string; first: string; second: string }[] = [
    {
      kind: "class",
      before: wrap("class User {\n  +id: Long\n}\nclass Order\nUser --> Order"),
      first: "+id: Long",
      second: "class Order",
    },
    {
      kind: "component",
      before: wrap('component "Web" as Web\ncomponent "Api" as Api\n[Db] as Db\nWeb --> Api\nApi --> Db'),
      first: 'component "Web" as Web',
      second: "[Db] as Db",
    },
    {
      kind: "usecase",
      before: wrap('actor Customer\nactor Clerk\nusecase "Pay" as UC1\nCustomer --> UC1'),
      first: "actor Customer",
      second: 'usecase "Pay" as UC1',
    },
    {
      kind: "activity",
      before: wrap("start\n:Pick item;\n:Check stock;\n:Pay;\nstop"),
      first: ":Pick item;",
      second: ":Pay;",
    },
    {
      kind: "mindmap",
      before: "@startmindmap\n* Root\n** Alpha\n** Mid\n** Beta\n@endmindmap",
      first: "** Alpha",
      second: "** Beta",
    },
    {
      kind: "wbs",
      before: "@startwbs\n* Project\n** Design\n** Test\n** Build\n@endwbs",
      first: "** Design",
      second: "** Build",
    },
  ];

  for (const { kind, before, first, second } of cases) {
    it(`${kind}: applies a chosen subset of independent groups and leaves the rest`, () => {
      const edited = before.replace(first, `${first} edited`).replace(second, `${second} edited`);
      const groups = buildReviewGroups(before, edited, kind);
      expect(groups.length, "two independent edits give two groups").toBeGreaterThanOrEqual(2);
      expect(groups.every((group) => group.confidence !== "unclassified")).toBe(true);

      const onlyFirst = pick(before, groups, 0);
      expect(onlyFirst).not.toBe(before);
      expect(onlyFirst).not.toBe(edited);
      expect(onlyFirst).toBe(before.replace(first, `${first} edited`));
      expect(pick(before, groups, 1)).toBe(before.replace(second, `${second} edited`));
      expect(pick(before, groups)).toBe(before);
      expect(pick(before, groups, ...groups.map((_, index) => index))).toBe(edited);
    });

    it(`${kind}: applies an added and a removed line independently`, () => {
      const lines = before.split("\n");
      const bodyAt = lines.findIndex((line) => line.includes(second));
      const removed = lines.filter((_, index) => index !== bodyAt).join("\n");
      const added = removed.replace(first, `${first}\n${second.replace(/\S.*$/, "")}${first.trim()} extra`);
      const groups = buildReviewGroups(before, added, kind);
      const all = pick(before, groups, ...groups.map((_, index) => index));
      expect(all).toBe(added);
      // Whatever subset is chosen, only lines named by a group change: the untouched base lines survive.
      for (let index = 0; index < groups.length; index += 1) {
        const partial = pick(before, groups, index);
        expect(partial.startsWith(lines[0]!)).toBe(true);
        expect(partial.endsWith(lines.at(-1)!)).toBe(true);
      }
    });
  }

  it("class: a rename and the relation that mentions it are probable parts that apply together", () => {
    const before = wrap("class Order\nclass User\nUser --> Order");
    const after = wrap("class Purchase\nclass User\nUser --> Purchase");
    const groups = buildReviewGroups(before, after, "class");
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.some((group) => group.confidence === "probable")).toBe(true);
    expect(pick(before, groups, ...groups.map((_, index) => index))).toBe(after);
    // A single part leaves the diagram half renamed; the dialog's validation and "select related groups" hint cover it.
    expect(pick(before, groups, 0)).not.toBe(after);
  });
});
