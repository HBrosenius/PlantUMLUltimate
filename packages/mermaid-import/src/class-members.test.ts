import { describe, expect, it } from "vitest";
import { plantMember, startsLikeStatement } from "./class-members";

describe("names that would be read as declarations", () => {
  it("protects the newer Class keywords", () => {
    for (const word of ["struct", "record", "exception", "protocol", "dataclass", "metaclass", "stereotype"]) {
      expect(startsLikeStatement(`${word} id`), word).toBe(true);
      expect(plantMember(`${word} id`)).toBe(`{field} ${word} id`);
    }
    expect(plantMember("static int count")).toBe("static int count");
    expect(plantMember("records int")).toBe("records int");
  });
});
