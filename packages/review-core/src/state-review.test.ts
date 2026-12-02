import { describe, expect, it } from "vitest";
import { buildStateReview } from "./state-review";

const BASE = `@startuml
state Review {
  state Draft
  --
  state Check
}
state Idle
@enduml`;

const titles = (left: string, right: string) => buildStateReview(left, right)?.changes.map((item) => item.title);

describe("state review of regions", () => {
  it("reports a region added and removed", () => {
    const more = BASE.replace("  state Check\n", "  state Check\n  ||\n");
    expect(titles(BASE, more)).toEqual(["Add region 3 to `Review`"]);
    expect(titles(more, BASE)).toEqual(["Remove region 3 from `Review`"]);
  });

  it("reports a move between regions of one composite", () => {
    const moved = BASE.replace("  state Draft\n  --\n  state Check\n", "  --\n  state Check\n  state Draft\n");
    expect(titles(BASE, moved)).toEqual(["Move state `Draft` to region 2 of `Review`"]);
  });

  it("reports a move into a region of another composite", () => {
    const moved = BASE.replace("state Idle\n", "").replace("  state Check\n", "  state Check\n  state Idle\n");
    expect(titles(BASE, moved)).toEqual(["Move state `Idle` into `Review` (region 2)"]);
  });

  it("does not report states that stay in the first region when a region is added", () => {
    const plain = "@startuml\nstate Review {\n  state Draft\n}\n@enduml";
    const split = "@startuml\nstate Review {\n  state Draft\n  --\n}\n@enduml";
    expect(titles(plain, split)).toEqual(["Add region 2 to `Review`"]);
  });

  it("reports a history target as a transition to [H]", () => {
    const history = `${BASE.replace("@enduml", "")}Idle --> Review[H]\n@enduml`;
    expect(titles(BASE, history)).toEqual(["Add transition `Idle` → `[H]`"]);
  });
});
