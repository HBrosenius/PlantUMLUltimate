import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  countKindSwitches,
  findViolations,
  isCountedFile,
  isRegistryFile,
  maskSource,
  readKindIds,
} from "./check-kind-switches.mjs";

const ids = readKindIds(
  readFileSync(new URL("../packages/document-format/src/diagram-kinds.ts", import.meta.url), "utf8"),
);
const count = (source) => countKindSwitches(source, ids);

describe("readKindIds", () => {
  it("reads the kind list from document-format", () => {
    expect(ids).toHaveLength(11);
    expect(ids).toContain("plantuml");
    expect(ids[0]).toBe("sequence");
  });

  it("fails loudly when the list moves", () => {
    expect(() => readKindIds("export const OTHER = [];")).toThrow(/DIAGRAM_KIND_ORDER/);
  });
});

describe("countKindSwitches", () => {
  it("counts comparisons of a diagram kind in either order", () => {
    expect(count(`if (workspace.diagramKind === "gantt") run();`)).toBe(1);
    expect(count(`const x = diagramKind !== "wbs" && "state" == activeKind;`)).toBe(2);
    expect(count(`if ("c4" != doc?.diagramKind) return;`)).toBe(1);
  });

  it("counts case labels inside a switch on a diagram kind", () => {
    const source = `switch (diagramKind) {\n case "gantt":\n case "wbs": return 1;\n default: return 0;\n}`;
    expect(count(source)).toBe(2);
  });

  it("ignores case labels of switches on other values, including nested ones", () => {
    expect(count(`switch (occurrence.kind) { case "state": return 1; case "class": return 2; }`)).toBe(0);
    const nested = `switch (diagramKind) { case "gantt": switch (step.kind) { case "state": break; } break; }`;
    expect(count(nested)).toBe(1);
  });

  it("counts a bare kind only in a file that mentions DiagramKind", () => {
    expect(count(`if (kind === "class") return;`)).toBe(0);
    expect(count(`import type { DiagramKind } from "x";\nif (kind === "class") return;`)).toBe(1);
  });

  it("ignores element kinds and non-kind literals", () => {
    expect(count(`if (item.kind === "gantt" || selection.kind === "state") return;`)).toBe(0);
    expect(count(`if (diagramKind === "other") return;`)).toBe(0);
    expect(count(`if (diagramKind === gantt) return;`)).toBe(0);
    expect(count(`const same = diagramKind === previousKind;`)).toBe(0);
  });

  it("ignores comments and strings", () => {
    expect(count(`// diagramKind === "gantt"\n/* diagramKind === "wbs" */\nconst a = 1;`)).toBe(0);
    expect(count('const t = `if (diagramKind === "gantt")`;')).toBe(0);
    expect(count(`const s = 'diagramKind === "gantt"';`)).toBe(0);
    expect(count(`const s = "kind: \\"gantt\\" and diagramKind === \\"wbs\\"";`)).toBe(0);
  });

  it("keeps counting after a string that contains a comment marker", () => {
    expect(count(`const url = "http://x"; if (diagramKind === "gantt") run();`)).toBe(1);
  });
});

describe("maskSource", () => {
  it("keeps line count and keeps only kind-id strings readable", () => {
    const masked = maskSource(`a("hello\\n");\n// note\nb("gantt");`, ids);
    expect(masked.split("\n")).toHaveLength(3);
    expect(masked).toContain(`"gantt"`);
    expect(masked).not.toContain("hello");
    expect(masked).not.toContain("note");
  });
});

describe("file selection", () => {
  it("exempts the registry, tests and per-kind packages", () => {
    expect(isRegistryFile("apps/web/src/diagram-kinds.ts")).toBe(true);
    expect(isRegistryFile("apps/web/src/kind-wiring-types.ts")).toBe(true);
    expect(isRegistryFile("apps/web/src/features/gantt/descriptor.ts")).toBe(true);
    expect(isRegistryFile("apps/web/src/features/gantt/kind-analysis.ts")).toBe(true);
    expect(isRegistryFile("packages/review-core/src/diagram-kind.ts")).toBe(true);
    expect(isRegistryFile("apps/web/src/App.tsx")).toBe(false);
    expect(isCountedFile("apps/web/src/App.test.tsx")).toBe(false);
    expect(isCountedFile("packages/diagram-gantt/src/index.ts")).toBe(false);
    expect(isCountedFile("packages/review-core/src/semantic-review.ts")).toBe(true);
  });
});

describe("findViolations", () => {
  const budgets = { "a.ts": 3 };

  it("passes counts at their budget and unlisted files with none", () => {
    expect(findViolations({ "a.ts": 3, "b.ts": 0 }, budgets)).toEqual([]);
  });

  it("fails when a count goes up, and points at the registry and the doc", () => {
    const [message] = findViolations({ "a.ts": 4 }, budgets);
    expect(message).toContain("a.ts: 4 diagram-kind switches, over its budget of 3");
    expect(message).toContain("docs/adding-a-diagram-kind.md");
    expect(message).toContain("diagram-kinds.ts");
  });

  it("fails for a new file with a switch", () => {
    const [message] = findViolations({ "a.ts": 3, "new.ts": 1 }, budgets);
    expect(message).toContain("new.ts");
    expect(message).toContain("none allowed");
  });

  it("asks to lower a budget when the count goes down, and to remove it at zero", () => {
    expect(findViolations({ "a.ts": 2 }, budgets)[0]).toContain("lower the KIND_SWITCH_BUDGETS entry to 2");
    expect(findViolations({ "a.ts": 0 }, budgets)[0]).toContain("remove");
  });

  it("fails for a budget entry whose file is gone", () => {
    expect(findViolations({}, budgets)[0]).toContain("not found");
  });
});
