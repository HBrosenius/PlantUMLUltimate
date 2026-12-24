import { describe, expect, it, vi } from "vitest";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseMindmap } from "@plantuml-studio/diagram-mindmap";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import { parseState } from "@plantuml-studio/diagram-state";
import { parseC4 } from "./c4-source";
import { diagnosticsForDiagram } from "./diagram-diagnostics";
import { detectDiagramKind } from "@plantuml-studio/review-core";
import type { DiagramKind } from "./model";
import { exampleFileName } from "./example-file-name";
import { productLaunchSource, sprintReleaseSource, STARTER_EXAMPLES } from "./starter-examples";

const parserDiagnostics = (kind: DiagramKind, source: string): Array<{ severity: string; message: string }> => {
  if (kind === "gantt") return parseGantt(source).diagnostics;
  // The sequence parser has no diagnostics of its own; the editor diagnostics below cover it.
  if (kind === "sequence")
    return parseSequence(source).messages.length > 0 ? [] : [{ severity: "error", message: "No messages" }];
  if (kind === "usecase") return parseUseCase(source).diagnostics;
  if (kind === "class" || kind === "component") return parseClassDiagram(source).diagnostics;
  if (kind === "activity") return parseActivity(source).diagnostics;
  if (kind === "mindmap") return parseMindmap(source).diagnostics;
  if (kind === "c4") return parseC4(source).elements.length > 0 ? [] : [{ severity: "error", message: "No elements" }];
  if (kind === "state") return parseState(source).diagnostics;
  return parseWbs(source).diagnostics;
};

describe("starter examples", () => {
  it("offers at least one example for every diagram kind with unique ids", () => {
    const kinds: DiagramKind[] = [
      "wbs",
      "gantt",
      "activity",
      "sequence",
      "usecase",
      "class",
      "component",
      "mindmap",
      "c4",
      "state",
    ];
    for (const kind of kinds) expect(STARTER_EXAMPLES.some((example) => example.kind === kind)).toBe(true);
    expect(new Set(STARTER_EXAMPLES.map((example) => example.id)).size).toBe(STARTER_EXAMPLES.length);
  });

  it.each(STARTER_EXAMPLES.map((example) => [example.id, example] as const))(
    "%s is detected as its kind and parses without errors",
    (_id, example) => {
      expect(detectDiagramKind(example.source)).toBe(example.kind);
      const parseErrors = parserDiagnostics(example.kind, example.source).filter((item) => item.severity === "error");
      expect(parseErrors.map((item) => item.message)).toEqual([]);
      const editorErrors = diagnosticsForDiagram(example.kind, example.source).filter(
        (item) => item.severity === "error",
      );
      expect(editorErrors.map((item) => item.message)).toEqual([]);
    },
  );

  it("gives every example of every kind its own thumbnail", () => {
    const kinds = [...new Set(STARTER_EXAMPLES.map((example) => example.kind))];
    expect(kinds.length).toBe(11);
    for (const kind of kinds) {
      const cards = STARTER_EXAMPLES.filter((example) => example.kind === kind);
      expect(cards.length, kind).toBeGreaterThanOrEqual(2);
      const variants = cards.map((example) => example.thumbnail);
      expect(variants[0], `${kind} first card keeps the default thumbnail`).toBeUndefined();
      expect(new Set(variants).size, `${kind} thumbnails`).toBe(cards.length);
    }
  });

  it("gives the new examples a semantic outline", () => {
    const source = (id: string) => STARTER_EXAMPLES.find((example) => example.id === id)!.source;
    const retry = parseSequence(source("payment-retry"));
    expect(retry.participants.map((item) => item.id)).toEqual(["checkout", "gateway", "orders"]);
    expect(source("payment-retry")).toMatch(/^loop up to 3 attempts$/m);
    expect(source("payment-retry")).toMatch(/^ {2}alt charge succeeded$/m);
    expect(source("payment-retry")).toMatch(/^ {2}else temporary failure$/m);

    const library = parseUseCase(source("library-lending"));
    expect(library.actors.map((item) => item.label)).toEqual(["Member", "Librarian"]);
    expect(library.useCases).toHaveLength(6);
    expect(library.relationships.map((item) => item.kind)).toEqual(
      expect.arrayContaining(["include", "extend"] as never[]),
    );

    const payments = parseClassDiagram(source("payment-methods"));
    expect(payments.entities.map((item) => [item.label, item.kind])).toEqual([
      ["PaymentMethod", "interface"],
      ["BasePayment", "abstract"],
      ["CardPayment", "class"],
      ["BankTransfer", "class"],
    ]);
    expect(payments.relationships).toHaveLength(3);

    const plugins = parseClassDiagram(source("reporting-plugins"));
    expect(plugins.entities.map((item) => item.label)).toEqual(
      expect.arrayContaining(["Export API", "Report builder", "Plugin loader", "PDF export", "CSV export"]),
    );
    expect(plugins.relationships).toHaveLength(5);

    const download = parseState(source("download-job"));
    expect(download.states.map((item) => item.name)).toEqual(
      expect.arrayContaining(["Queued", "Active", "Connecting", "Receiving", "Verifying", "Paused", "Failed", "Done"]),
    );
    expect(download.transitions.length).toBeGreaterThanOrEqual(10);
  });

  it("builds Gantt examples relative to today, on working days, and keeps them parseable", () => {
    const todays = [
      new Date(2026, 11, 5, 12),
      new Date(2026, 11, 6, 12),
      new Date(2027, 0, 1, 12),
      new Date(2024, 1, 29, 23, 59),
      new Date(2026, 9, 6, 0, 1),
    ];
    for (const today of todays) {
      for (const source of [productLaunchSource(today), sprintReleaseSource(today)]) {
        expect(source).toContain("saturday are closed");
        expect(source).toContain("sunday are closed");
        const starts = [...source.matchAll(/(?:starts|starts at) (\d{4}-\d{2}-\d{2})/g)].map((match) => match[1]!);
        expect(starts.length).toBeGreaterThan(0);
        const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
        for (const date of starts) {
          const day = new Date(`${date}T00:00:00Z`);
          expect([1, 2, 3, 4, 5]).toContain(day.getUTCDay());
          expect(Math.abs(day.getTime() - todayUtc)).toBeLessThanOrEqual(7 * 86_400_000 + 86_400_000);
        }
        const { document, diagnostics } = parseGantt(source);
        expect(diagnostics.filter((item) => item.severity === "error")).toEqual([]);
        expect(document.tasks.length).toBeGreaterThan(5);
      }
    }
  });

  it("keeps the structure of the Gantt examples", () => {
    const launch = productLaunchSource(new Date(2026, 11, 5));
    expect(launch).toContain("on {Priya:50%} starts at [Market research]'s end");
    expect(launch).toContain("[Launch day] happens at [Integration testing]'s end");
    const sprint = sprintReleaseSource(new Date(2026, 11, 5));
    expect(sprint).toContain("[Sprint 2] starts at [Sprint 1]'s end");
    expect(sprint).toContain("[Go live] happens at [Release hardening]'s end");
    expect(sprint).toContain("[Sprint 1] is 100% completed");
    expect(sprint).toContain("[Sprint 2] is 15% completed");
    expect(sprint).toContain("[Release hardening] is 0% completed");
    expect(sprint).not.toContain("[Sprint 2] is 100% completed");
  });

  it("reads the example source at access time so it follows the current date", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 5, 12));
      const example = STARTER_EXAMPLES.find((item) => item.id === "product-launch-plan")!;
      expect(example.source).toContain("Project starts 2026-11-30");
      vi.setSystemTime(new Date(2027, 2, 10, 12));
      expect(example.source).toContain("Project starts 2027-03-03");
    } finally {
      vi.useRealTimers();
    }
  });

  it("derives file names from example titles", () => {
    expect(exampleFileName({ title: "Product launch plan" })).toBe("product-launch-plan.pumlu");
    expect(exampleFileName({ title: "Login with OAuth" })).toBe("login-with-oauth.pumlu");
    expect(exampleFileName({ title: "!!!" })).toBe("example.pumlu");
  });
});
