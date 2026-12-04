import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { c4Diagnostics } from "@plantuml-studio/diagram-c4";
import { sequenceDiagnostics } from "@plantuml-studio/diagram-sequence";
import { c4Diagnostics as appC4Diagnostics } from "./c4-language";
import { sequenceDiagnostics as appSequenceDiagnostics } from "./sequence-language";
import fixture from "./diagnostics-parity.fixture.json";

/**
 * The Sequence and C4 checks moved from the app into packages so the CLI can run them. The fixture was recorded from
 * the app's own implementation before the move: every `@startuml` string literal in the repository's tests, with
 * the diagnostics both checks reported for it, plus a digest over the results for every single-line deletion and
 * every truncation of those sources. The moved code must keep reporting exactly the same messages, ranges and
 * severities.
 */
const run = (source: string) => ({ s: sequenceDiagnostics(source), c: c4Diagnostics(source) });

describe("moved Sequence and C4 diagnostics", () => {
  it("report what the app reported before the move", () => {
    expect(fixture.samples.map(run)).toEqual(fixture.baseline);
  });

  it("report the same for every line-deleted and truncated variant", () => {
    const hash = createHash("sha256");
    let count = 0;
    for (const source of fixture.samples) {
      const lines = source.split("\n");
      for (let index = 0; index < lines.length; index++) {
        for (const variant of [lines.filter((_, at) => at !== index).join("\n"), lines.slice(0, index).join("\n")]) {
          hash.update(JSON.stringify(run(variant)));
          count++;
        }
      }
    }
    expect(count).toBe(fixture.mutations);
    expect(hash.digest("hex")).toBe(fixture.mutationHash);
  });

  it("are the same functions the editor lints with", () => {
    expect(appSequenceDiagnostics).toBe(sequenceDiagnostics);
    expect(appC4Diagnostics).toBe(c4Diagnostics);
  });
});
