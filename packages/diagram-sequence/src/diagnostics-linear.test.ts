import { describe, expect, it } from "vitest";
import { blockStart, sequenceDiagnostics } from "./diagnostics";

// The reference the block-start helper replaced.
const ORIGINAL =
  /^\s*(?:(alt|opt|loop|par|break|critical|group|partition|box)\b|(\/?\s*(?:note|hnote|rnote))\s+(?:left|right|over|across)\b(?!.*:)|ref(?:\s+#[\w]+)?\s+over\b(?!.*:))/i;

const reference = (line: string) => {
  const match = line.match(ORIGINAL);
  return match ? { keyword: match[1], note: match[2] } : undefined;
};
const actual = (line: string) => {
  const start = blockStart(line);
  return start ? { keyword: start.keyword, note: start.note } : undefined;
};

describe("blockStart", () => {
  it("agrees with the pattern it replaced", () => {
    const samples = [
      "alt Ready",
      "  ALT",
      "altitude",
      "note left of Bob",
      "note left of Bob: one line",
      "/ note over Bob",
      "  / hnote  across",
      "rnote right",
      "note over A, B : text",
      "note over A\r",
      "note over A\r: after the break",
      "ref over A, B",
      "ref #red over A",
      "ref   over A: one line",
      "reference over A",
      'box "Services"',
      "partition x",
      "Alice -> Bob: note over",
      "",
    ];
    for (const sample of samples) expect(actual(sample), JSON.stringify(sample)).toEqual(reference(sample));
  });

  it("stays fast on long runs of spaces and repeated keywords", () => {
    const started = Date.now();
    for (const line of [
      " ".repeat(100_000) + "x",
      "/" + " ".repeat(100_000) + "x",
      "note" + " ".repeat(100_000) + "x",
      "ref" + " #a".repeat(30_000) + "x",
      "note over ".repeat(30_000),
    ])
      blockStart(line);
    sequenceDiagnostics(`@startuml\n${"/ ".repeat(40_000)}note\n@enduml`);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
