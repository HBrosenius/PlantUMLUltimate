import { describe, expect, it } from "vitest";

import { isStaleEcho } from "./stale-echo";

describe("isStaleEcho", () => {
  it("treats an older reported source as stale while a newer one is still pending", () => {
    const emitted = ["a", "ab", "abc"];
    expect(isStaleEcho(emitted, "ab")).toBe(true);
    expect(emitted).toEqual(["abc"]);
    expect(isStaleEcho(emitted, "abc")).toBe(false);
    expect(emitted).toEqual([]);
  });
  it("lets a source the editor never reported through and forgets the pending ones", () => {
    const emitted = ["a", "ab"];
    expect(isStaleEcho(emitted, "elsewhere")).toBe(false);
    expect(emitted).toEqual([]);
  });
  it("accepts an undo back to an earlier text once the render has caught up", () => {
    const emitted = ["a"];
    expect(isStaleEcho(emitted, "a")).toBe(false);
    expect(isStaleEcho(emitted, "")).toBe(false);
  });
});
