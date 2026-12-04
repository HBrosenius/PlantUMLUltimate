import { describe, expect, it } from "vitest";
import { c4Diagnostics, opensBlock } from "./diagnostics";

// The reference the linear helper replaced.
const ORIGINAL = /\{\s*(?:'.*)?$/;

describe("opensBlock", () => {
  it("agrees with the pattern it replaced on every short string over a small alphabet", () => {
    const alphabet = ["{", "'", " ", "\t", "a", "\n", "\r", " "];
    const walk = (prefix: string, depth: number): void => {
      expect(opensBlock(prefix), JSON.stringify(prefix)).toBe(ORIGINAL.test(prefix));
      if (depth === 0) return;
      for (const letter of alphabet) walk(prefix + letter, depth - 1);
    };
    walk("", 5);
  });

  it("stays linear on repeated openers and long runs of whitespace", () => {
    const started = Date.now();
    expect(opensBlock("{{'".repeat(50_000))).toBe(true);
    expect(opensBlock("{ ".repeat(50_000) + "x")).toBe(false);
    expect(opensBlock("{" + " ".repeat(100_000) + "x")).toBe(false);
    expect(c4Diagnostics(`@startuml\n${"{{'".repeat(50_000)}\n@enduml`).length).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
