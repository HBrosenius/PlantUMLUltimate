import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildReviewGroups, DIAGRAM_KIND_ORDER } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";
import type { StarterExample } from "./starter-examples";

/**
 * Characterization test for `buildReviewGroups`: every starter and example of every kind, each compared against
 * a handful of edits (add, remove, rename, reorder, theme, truncation, two edits at once). The snapshot pins the
 * complete output (titles, details, confidence, hunks and targets), so restructuring the per-kind code cannot
 * change what Version history or project review show without this test failing.
 */

// The generic PlantUML kind has no starters or examples, so it has no row in this snapshot.
const KINDS = DIAGRAM_KIND_ORDER.filter((kind) => kind !== "plantuml");

const ADDED_LINE: Record<DiagramKind, string> = {
  sequence: "Alice -> Bob : extra message",
  gantt: "[Extra task] lasts 2 days",
  c4: 'Person(zed, "Zed")',
  state: "state Zed",
  mindmap: "** Extra",
  wbs: "** Extra",
  kanban: "** Extra",
  class: "class Zed",
  usecase: "actor Zed",
  activity: ":Extra step;",
  component: "component Zed",
  plantuml: "object Zed",
};

const isStructural = (line: string) => /^\s*@(start|end)/i.test(line) || !line.trim();

function lastIndexWhere<T>(items: T[], test: (item: T) => boolean): number {
  for (let index = items.length - 1; index >= 0; index -= 1) if (test(items[index]!)) return index;
  return -1;
}

function contentLines(lines: string[]): number[] {
  return lines.flatMap((line, index) => (isStructural(line) ? [] : [index]));
}

function addLine(source: string, kind: DiagramKind): string {
  const lines = source.split("\n");
  const end = lastIndexWhere(lines, (line) => /^\s*@end/i.test(line));
  lines.splice(end < 0 ? lines.length : end, 0, ADDED_LINE[kind]);
  return lines.join("\n");
}

function removeLine(source: string, which: "first" | "middle"): string {
  const lines = source.split("\n");
  const content = contentLines(lines);
  const target = which === "first" ? content[0] : content[Math.floor(content.length / 2)];
  if (target !== undefined) lines.splice(target, 1);
  return lines.join("\n");
}

function renameInLine(source: string): string {
  const lines = source.split("\n");
  const content = contentLines(lines);
  const target = content[Math.floor(content.length / 3)];
  if (target !== undefined) {
    const words = lines[target]!.split(" ");
    const index = lastIndexWhere(words, (word) => /^[A-Za-z]{4,}$/.test(word));
    if (index >= 0) words[index] = `${words[index]}Renamed`;
    lines[target] = words.join(" ");
  }
  return lines.join("\n");
}

function swapLines(source: string): string {
  const lines = source.split("\n");
  const content = contentLines(lines);
  const at = Math.floor(content.length / 2);
  const first = content[at];
  const second = content[at + 1];
  if (first !== undefined && second !== undefined) [lines[first], lines[second]] = [lines[second]!, lines[first]!];
  return lines.join("\n");
}

function moveDown(source: string): string {
  const lines = source.split("\n");
  const content = contentLines(lines);
  const from = content[1];
  const to = content[Math.min(4, content.length - 1)];
  if (from !== undefined && to !== undefined && to > from) {
    const [moved] = lines.splice(from, 1);
    lines.splice(to, 0, moved!);
  }
  return lines.join("\n");
}

/** Gantt: replace explicit starts of dependent tasks (all of them, or only the first) with fixed dates. */
function dependenciesToStarts(source: string, onlyFirst: boolean): string {
  let replaced = false;
  return source
    .split("\n")
    .map((line) => {
      const at = line.indexOf(" starts at [");
      if (at < 0 || !line.includes("'s ") || (onlyFirst && replaced)) return line;
      replaced = true;
      return `${line.slice(0, at)} starts 2026-03-09`;
    })
    .join("\n");
}

function setTheme(source: string): string {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => /^\s*@start/i.test(line));
  lines.splice(start + 1, 0, "!theme plain");
  return lines.join("\n");
}

function truncate(source: string): string {
  const lines = source.split("\n");
  return lines.slice(0, Math.ceil(lines.length / 2)).join("\n");
}

describe("buildReviewGroups over every starter and example", () => {
  let examples: StarterExample[] = [];
  beforeAll(async () => {
    // The Gantt examples start relative to today; pin the date so the snapshot is stable.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-04T12:00:00Z"));
    vi.resetModules();
    examples = (await import("./starter-examples")).STARTER_EXAMPLES;
  });
  afterAll(() => vi.useRealTimers());

  it("covers all ten kinds", () => {
    expect([...new Set(examples.map((example) => example.kind))].sort()).toEqual([...KINDS].sort());
  });

  for (const kind of KINDS) {
    it(`gives the same groups for ${kind} as before the per-kind split`, () => {
      const subjects = examples.filter((example) => example.kind === kind);
      expect(subjects.length).toBeGreaterThan(0);
      const output = subjects.map((example) => {
        const base = example.source;
        const edits: Record<string, string> = {
          identical: base,
          add: addLine(base, kind),
          removeFirst: removeLine(base, "first"),
          removeMiddle: removeLine(base, "middle"),
          rename: renameInLine(base),
          reorder: swapLines(base),
          theme: setTheme(base),
          truncated: truncate(base),
          moveDown: moveDown(base),
          dependenciesToStarts: dependenciesToStarts(base, false),
          firstDependencyToStart: dependenciesToStarts(base, true),
          addAndRemove: removeLine(addLine(base, kind), "middle"),
          addAndRename: renameInLine(addLine(base, kind)),
        };
        const results: Record<string, unknown> = {};
        for (const [name, edited] of Object.entries(edits)) {
          results[`${name}`] = buildReviewGroups(base, edited, kind);
          results[`${name} (reversed)`] = buildReviewGroups(edited, base, kind);
        }
        return { id: example.id, results };
      });
      expect(output).toMatchSnapshot();
    });
  }
});
