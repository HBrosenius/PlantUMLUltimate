import { describe, expect, it } from "vitest";
import type { ReviewGroup } from "@plantuml-studio/review-core";
import { addedLinks, linkLabel, linkTargets, linkWarning, linkWarningsByGroup } from "./added-links";

const group = (id: string, replacement: string[]): ReviewGroup =>
  ({
    id,
    title: id,
    detail: "",
    changeKind: "added",
    confidence: "confirmed",
    startLeft: 0,
    startRight: 0,
    deleteCount: 0,
    replacement,
    leftTargets: [],
    rightTargets: [],
  }) as ReviewGroup;

describe("added links", () => {
  it("reads bracket targets and bare URLs", () => {
    expect(linkTargets("A -> B : [[https://a.example/x{tip} label]]\nnote: see https://b.example/y.")).toEqual([
      "https://a.example/x",
      "https://b.example/y",
    ]);
  });

  it("only reports links the original did not have", () => {
    const before = "A -> B : [[https://old.example]]";
    const after = `${before}\nB -> C : [[https://evil.example/p text]]\nA -> C : https://old.example`;
    expect(addedLinks(before, after)).toEqual(["https://evil.example/p"]);
    expect(addedLinks(before, before)).toEqual([]);
  });

  it("labels URLs by host and others as written", () => {
    expect(linkLabel("https://evil.example/p?q=1")).toBe("evil.example");
    expect(linkLabel("#anchor")).toBe("#anchor");
  });

  it("words the warning for one and several links", () => {
    expect(linkWarning(["https://example.com/a"])).toBe("Adds a link to example.com — check it before applying.");
    expect(linkWarning(["https://a.com", "https://b.com"])).toBe(
      "Adds links to a.com, b.com — check them before applying.",
    );
  });

  it("flags the affected group only, and falls back to one proposal-level warning", () => {
    const before = "@startuml\nA -> B\n@enduml";
    const groups = [group("g1", ["A -> C"]), group("g2", ["B -> C : [[https://example.com/x go]]"])];
    const after = "@startuml\nA -> C\nB -> C : [[https://example.com/x go]]\n@enduml";
    const warnings = linkWarningsByGroup(before, groups, after);
    expect([...warnings.keys()]).toEqual(["g2"]);
    expect(warnings.get("g2")).toContain("example.com");
    const fallback = linkWarningsByGroup(before, [group("g1", ["A -> C"])], after);
    expect([...fallback.keys()]).toEqual(["*"]);
    expect(linkWarningsByGroup(before, [group("g3", ["A -> B"])], before).size).toBe(0);
  });

  it("flags a link in a further region of a change", () => {
    const moved = {
      ...group("g1", ["plain"]),
      more: [{ startLeft: 5, startRight: 5, deleteCount: 0, replacement: ["*** [[https://example.com/x go]]"] }],
    };
    const after = "plain\n*** [[https://example.com/x go]]";
    expect([...linkWarningsByGroup("plain", [moved], after).keys()]).toEqual(["g1"]);
  });
});
