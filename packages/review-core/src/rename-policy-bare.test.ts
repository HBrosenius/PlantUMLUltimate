import { describe, expect, it } from "vitest";
import { buildReviewGroups } from "./semantic-review";

/** Class, Use Case and Component: a bare name change in place is a probable rename (docs/semantic-review.md). */
const wrapped = (body: string) => `@startuml\n${body}\n@enduml`;
const titles = (groups: ReturnType<typeof buildReviewGroups>) => groups.map((group) => group.title).join(" | ");

describe("rename policy: bare names in Class, Use Case and Component", () => {
  for (const [kind, keyword] of [
    ["class", "class"],
    ["usecase", "actor"],
    ["component", "component"],
  ] as const) {
    it(`${kind}: an in-place rename with no alias is a probable rename`, () => {
      const groups = buildReviewGroups(
        wrapped(`${keyword} Base\n${keyword} Zed\n${keyword} Other`),
        wrapped(`${keyword} Base\n${keyword} Zara\n${keyword} Other`),
        kind,
      );
      expect(groups).toHaveLength(1);
      expect(groups[0]!.title).toContain("`Zed` → `Zara`");
      expect(groups[0]!.title).toMatch(/rename/i);
      expect(groups[0]!.confidence).toBe("probable");
    });

    it(`${kind}: a removal and an addition elsewhere stay a removal and an addition`, () => {
      const groups = buildReviewGroups(
        wrapped(`${keyword} Base\n${keyword} Zed`),
        wrapped(`${keyword} Zara\n${keyword} Base`),
        kind,
      );
      expect(titles(groups)).not.toMatch(/rename/i);
    });

    it(`${kind}: two names changed at once are not guessed as renames`, () => {
      const groups = buildReviewGroups(
        wrapped(`${keyword} Zed\n${keyword} Yan`),
        wrapped(`${keyword} Zara\n${keyword} Yves`),
        kind,
      );
      expect(titles(groups)).not.toMatch(/rename/i);
    });
  }

  it("class: a different kind is a removal and an addition", () => {
    const groups = buildReviewGroups(wrapped("class Zed"), wrapped("interface Zara"), "class");
    expect(titles(groups)).not.toMatch(/rename/i);
  });
});
