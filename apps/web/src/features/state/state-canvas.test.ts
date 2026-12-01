// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import { sanitizeSvg } from "../../render/sanitize-svg";
import { buildStateCanvas, stateConnectEnd, stateConnectRefusal, stateEndRefusal } from "./state-canvas";

// Real SVG from @plantuml/core, written by scripts/render-state-fixtures.mjs (see docs/state-svg-ids-spike.md).
const dir = join(process.cwd(), "tests/fixtures/state-svg");

function canvasOf(name: string) {
  const source = readFileSync(join(dir, `${name}.puml`), "utf8");
  const host = document.createElement("div");
  host.innerHTML = sanitizeSvg(readFileSync(join(dir, `${name}.svg`), "utf8"));
  return { canvas: buildStateCanvas(host, parseState(source), source), source };
}

/** One line per shape, in a form that is easy to compare. */
const keys = (name: string) =>
  canvasOf(name)
    .canvas.shapes.map((shape) => shape.key)
    .sort();

describe("buildStateCanvas", () => {
  it("maps each state, transition and the [*] markers of a simple diagram to source items", () => {
    expect(keys("06-initial-final-top")).toEqual(
      expect.arrayContaining(["state:top:start", "state:top:end", "transition:transition-0"]),
    );
    const { canvas } = canvasOf("09-self-parallel");
    expect(canvas.transitionsMatch).toBe(true);
    // Four transitions, one per source line, even for two between the same pair.
    expect(canvas.shapes.filter((shape) => shape.kind === "transition").map((shape) => shape.key)).toEqual([
      "transition:transition-0",
      "transition:transition-1",
      "transition:transition-2",
      "transition:transition-3",
    ]);
    expect(canvas.byKey.get("state:A")?.title).toBe("state A");
  });

  it("pairs an aliased state by its alias, whatever its label", () => {
    const { canvas } = canvasOf("02-alias");
    const labelled = canvas.shapes.find(
      (shape) => shape.selection.kind === "state" && shape.selection.id === "Waiting",
    );
    expect(labelled?.title).toContain("Waiting for review");
  });

  it("falls back to the source line for names with accents, which the engine mangles", () => {
    const { canvas } = canvasOf("03-unicode");
    expect(canvas.byKey.has("state:Zustände")).toBe(true);
    expect(canvas.byKey.has("state:Prüfung")).toBe(true);
    expect(canvas.shapes.filter((shape) => shape.selection.kind === "unmanaged")).toEqual([]);
  });

  it("maps composites, their children and the [*] of each scope", () => {
    const found = keys("07-initial-final-composites");
    expect(found).toEqual(
      expect.arrayContaining([
        "state:Top",
        "state:Other",
        "state:X",
        "state:Y",
        "state:Top:start",
        "state:Top:end",
        "state:Other:start",
        "state:Other:end",
        "state:top:start",
        "state:top:end",
      ]),
    );
    const { canvas } = canvasOf("07-initial-final-composites");
    expect(canvas.byKey.get("state:Top")?.kind).toBe("composite");
  });

  it("finds a choice by its name and notes by the line they start on", () => {
    expect(keys("13-choice")).toContain("state:c");
    expect(keys("20-note-attached")).toEqual(expect.arrayContaining(["note:note-0", "note:note-1"]));
    // A block note's line is the first line of its body, one below the statement.
    expect(keys("21-note-block")).toContain("note:note-0");
  });

  it("selects fork and join bars as read-only shapes with an explanation, not as states", () => {
    const { canvas } = canvasOf("14-fork-join");
    const bars = canvas.shapes.filter((shape) => shape.selection.kind === "unmanaged");
    expect(bars).toHaveLength(2);
    expect(bars.every((shape) => !shape.editable && shape.title === "fork or join")).toBe(true);
    // Their transitions are fully editable all the same.
    expect(canvas.shapes.filter((shape) => shape.kind === "transition").every((shape) => shape.editable)).toBe(true);
  });

  it("matches states drawn without a group (hide empty description) by their text", () => {
    const { canvas } = canvasOf("24-hide-empty");
    expect(canvas.byKey.has("state:A")).toBe(true);
    expect(canvas.byKey.has("state:B")).toBe(true);
    expect(canvas.byKey.has("state:C")).toBe(true);
  });

  it("refuses every transition when the drawn links and the source's transitions differ", () => {
    const source = readFileSync(join(dir, "09-self-parallel.puml"), "utf8");
    const host = document.createElement("div");
    host.innerHTML = readFileSync(join(dir, "09-self-parallel.svg"), "utf8");
    // The source now has a transition that the picture does not (the preview is older than the source).
    const canvas = buildStateCanvas(host, parseState(source.replace("@enduml", "B --> B\n@enduml")), source);
    expect(canvas.transitionsMatch).toBe(false);
    const transitions = canvas.shapes.filter((shape) => shape.kind === "transition");
    expect(transitions.length).toBe(4);
    expect(transitions.every((shape) => shape.selection.kind === "unmanaged" && !shape.editable)).toBe(true);
  });

  it("says which shapes can be the end of a transition, and which marker only one way", () => {
    const { canvas, source } = canvasOf("07-initial-final-composites");
    const document = parseState(source);
    const shape = (key: string) => canvas.byKey.get(key)!;
    expect(stateConnectEnd(document, shape("state:Top"), "to")?.id).toBe("Top");
    expect(stateConnectEnd(document, shape("state:top:start"), "from")?.id).toBe("[*]");
    expect(stateConnectEnd(document, shape("state:top:start"), "to")).toBeUndefined();
    expect(stateConnectEnd(document, shape("state:top:end"), "to")?.id).toBe("[*]");
    expect(stateConnectEnd(document, shape("state:top:end"), "from")).toBeUndefined();
    expect(stateConnectEnd(document, shape("transition:transition-0"), "to")).toBeUndefined();
    expect(stateEndRefusal(document, shape("state:top:start"), "to")).toMatch(/Nothing leads to the initial/);
    expect(stateEndRefusal(document, shape("state:top:end"), "from")).toMatch(/Nothing leaves the final/);
  });

  it("keeps a [*] marker to the scope of the state it is joined to", () => {
    const { canvas, source } = canvasOf("07-initial-final-composites");
    const document = parseState(source);
    const end = (key: string, role: "from" | "to") => stateConnectEnd(document, canvas.byKey.get(key), role)!;
    // The top-level [*] and a state inside Top are in different scopes.
    expect(stateConnectRefusal(end("state:top:start", "from"), end("state:X", "to"))).toMatch(/top level/);
    expect(stateConnectRefusal(end("state:top:start", "from"), end("state:Other", "to"))).toBeUndefined();
    expect(stateConnectRefusal(end("state:X", "from"), end("state:top:end", "to"))).toMatch(/top level/);
    expect(stateConnectRefusal(end("state:X", "from"), end("state:Y", "to"))).toBeUndefined();
    // A line that is already written inside Top can take the marker of Top, whatever its ends are.
    const top = canvas.byKey.get("state:Top")!;
    expect(top.kind).toBe("composite");
    const inside = document.states.find(
      (item) => item.synthetic && item.parentId === "Top" && item.kind === "initial",
    )!;
    expect(stateConnectRefusal({ id: "[*]", node: inside }, end("state:X", "to"), { parentId: "Top" })).toBeUndefined();
    expect(stateConnectRefusal({ id: "[*]", node: inside }, end("state:Y", "to"), { parentId: "Other" })).toMatch(
      /Top/,
    );
  });

  it("gives a shape drawn without a handle (a fork bar) no end and a reason", () => {
    const { canvas, source } = canvasOf("14-fork-join");
    const document = parseState(source);
    const bar = canvas.shapes.find((item) => item.kind === "pseudo" && item.selection.kind === "unmanaged")!;
    expect(bar.editable).toBe(false);
    expect(stateConnectEnd(document, bar, "to")).toBeUndefined();
    expect(stateEndRefusal(document, bar, "to")).toBe(bar.reason);
    expect(bar.reason).toMatch(/without a handle/);
  });

  it("counts lines from the @startuml line, wherever it is", () => {
    const source = readFileSync(join(dir, "20-note-attached.puml"), "utf8");
    const shifted = `' a comment\n\n${source}`;
    const host = document.createElement("div");
    host.innerHTML = readFileSync(join(dir, "20-note-attached.svg"), "utf8");
    const canvas = buildStateCanvas(host, parseState(shifted), shifted);
    expect(canvas.byKey.has("note:note-0")).toBe(true);
    expect(canvas.byKey.has("transition:transition-0")).toBe(true);
  });
});
