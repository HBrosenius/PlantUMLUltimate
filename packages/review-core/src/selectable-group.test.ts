import { describe, expect, it } from "vitest";
import { isSelectableGroup, type ReviewGroup } from "./semantic-review";

const target = { kind: "class-entity", id: "A", label: "A" } as const;
const group = (patch: Partial<ReviewGroup>): ReviewGroup => ({
  id: "g",
  title: "t",
  detail: "d",
  changeKind: "modified",
  confidence: "confirmed",
  startLeft: 0,
  startRight: 0,
  deleteCount: 1,
  replacement: [],
  leftTargets: [target],
  rightTargets: [target],
  ...patch,
});

describe("isSelectableGroup", () => {
  it("accepts a confirmed group with a target on either side", () => {
    expect(isSelectableGroup(group({}))).toBe(true);
    expect(isSelectableGroup(group({ leftTargets: [] }))).toBe(true);
  });
  it("rejects a confirmed group with no targets", () => {
    expect(isSelectableGroup(group({ leftTargets: [], rightTargets: [] }))).toBe(false);
  });
  it("accepts a probable rename with targets on both sides", () => {
    expect(isSelectableGroup(group({ confidence: "probable", rename: true }))).toBe(true);
  });
  it("rejects a probable rename missing the old or the new element", () => {
    expect(isSelectableGroup(group({ confidence: "probable", rename: true, leftTargets: [] }))).toBe(false);
    expect(isSelectableGroup(group({ confidence: "probable", rename: true, rightTargets: [] }))).toBe(false);
  });
  it("rejects other probable groups and unclassified ones", () => {
    expect(isSelectableGroup(group({ confidence: "probable" }))).toBe(false);
    expect(isSelectableGroup(group({ confidence: "unclassified", rename: true }))).toBe(false);
  });
});
