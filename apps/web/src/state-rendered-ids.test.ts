// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stateRenderedShapes, stateRenderedTarget, type StateRenderedTarget } from "./state-rendered-ids";
import { sanitizeSvg } from "./render/sanitize-svg";

// Real SVG from @plantuml/core (the version pinned in package.json), written by scripts/render-state-fixtures.mjs.
// Refresh with that script after an engine bump (see docs/state-svg-ids-spike.md).
const dir = join(process.cwd(), "tests/fixtures/state-svg");
const svgOf = (name: string) => readFileSync(join(dir, `${name}.svg`), "utf8");
const sourceOf = (name: string) => readFileSync(join(dir, `${name}.puml`), "utf8");

function mount(svg: string): HTMLElement {
  const host = document.createElement("div");
  // The preview does the same: the engine's SVG is inserted as markup.
  host.innerHTML = svg;
  return host;
}
const shapes = (name: string) => stateRenderedShapes(mount(svgOf(name)));

/** One line per node: kind, path and name, region, source line (`-` when the engine wrote none), bare marker. */
function node(target: StateRenderedTarget): string {
  switch (target.kind) {
    case "state":
    case "composite":
    case "pseudo":
      return [
        target.kind === "pseudo" ? `pseudo:${target.pseudo}` : target.kind,
        [...target.path, target.name].join("/"),
        target.region ? `r${target.region}` : "",
        `@${target.sourceLine ?? "-"}`,
        target.bare ? "bare" : "",
      ]
        .filter(Boolean)
        .join(" ");
    case "note":
      return `note ${target.name} @${target.sourceLine ?? "-"}`;
    case "title":
      return `title @${target.sourceLine ?? "-"}`;
    case "transition":
      throw new Error("not a node");
  }
}
const transition = (target: Extract<StateRenderedTarget, { kind: "transition" }>) =>
  `${target.from ?? "?"}>${target.to ?? "?"} #${target.index}.${target.pairIndex} @${target.sourceLine ?? "-"}`;

function summary(list: Array<{ target: StateRenderedTarget }>) {
  const nodes: string[] = [];
  const transitions: Array<Extract<StateRenderedTarget, { kind: "transition" }>> = [];
  for (const { target } of list) {
    if (target.kind === "transition") transitions.push(target);
    else nodes.push(node(target));
  }
  return { nodes: nodes.sort(), transitions: transitions.sort((a, b) => a.index - b.index).map(transition) };
}

// Hand-written from the sources next to each fixture. Names in the form `Outer/Inner/Leaf` are the path; `@N` is
// data-source-line (the line of the user's source, @startuml being line 0); `?` is an endpoint without a group.
const expected: Record<string, { nodes: string[]; transitions: string[] }> = {
  "01-simple": {
    nodes: ["state Idle @1", "state Running @2"],
    transitions: ["Idle>Running #0.0 @3", "Running>Idle #1.1 @4"],
  },
  "02-alias": {
    // `state "Waiting for review" as Waiting`: the SVG carries the alias, not the label.
    nodes: ["state Waiting @1", "state Done @2"],
    transitions: ["Waiting>Done #0.0 @3"],
  },
  "03-unicode": {
    // Every character outside A-Za-z0-9_ is a dot in data-qualified-name, so the name is mangled; use the line.
    nodes: ["state Zust/nde @1", "state Pr/fung @2"],
    transitions: ["nde>fung #0.0 @3", "fung>nde #1.1 @4"],
  },
  "04-implicit-and-case": {
    nodes: ["state Busy @3", "state Idle @1", "state idle2 @1"],
    transitions: ["Idle>idle2 #0.0 @1", "idle2>Busy #1.0 @2"],
  },
  "05-composite-nested": {
    nodes: [
      "composite Outer @1",
      "composite Outer/Middle @2",
      "composite Outer/Middle/Inner @3",
      "state Outer/Middle/Mid2 @6",
      "state Outer/Middle/Inner/Leaf @4",
      "state Outer/Out2 @8",
    ],
    transitions: ["Leaf>Mid2 #0.0 @10", "Mid2>Out2 #1.0 @11"],
  },
  "06-initial-final-top": {
    nodes: ["pseudo:initial [*] @1", "state A @1", "state B @2", "pseudo:final [*] @3"],
    transitions: ["[*]>A #0.0 @1", "A>B #1.0 @2", "B>[*] #2.0 @3"],
  },
  "07-initial-final-composites": {
    nodes: [
      "pseudo:initial [*] @1",
      "composite Top @2",
      "pseudo:initial Top/[*] @3",
      "state Top/X @3",
      "pseudo:final Top/[*] @4",
      "composite Other @6",
      "pseudo:initial Other/[*] @7",
      "state Other/Y @7",
      "pseudo:final Other/[*] @8",
      "pseudo:final [*] @11",
    ],
    transitions: [
      "[*]>Top #0.0 @1",
      "[*]>X #1.0 @3",
      "X>[*] #2.0 @4",
      "[*]>Y #3.0 @7",
      "Y>[*] #4.0 @8",
      "Top>Other #5.0 @10",
      "Other>[*] #6.0 @11",
    ],
  },
  "08-directions": {
    nodes: ["state A @1", "state B @2", "state C @3", "state D @4", "state E @5", "state F @6", "state G @7"],
    // `A -up-> B` and `B -left-> C` are stored reversed; right, down and the plain arrows keep the source order.
    transitions: ["B>A #0.0 @2", "C>B #1.0 @3", "C>D #2.0 @4", "D>E #3.0 @5", "E>F #4.0 @6", "F>G #5.0 @7"],
  },
  "09-self-parallel": {
    nodes: ["state A @1", "state B @3"],
    transitions: ["A>A #0.0 @2", "A>B #1.0 @3", "A>B #2.1 @4", "B>A #3.2 @5"],
  },
  "10-to-composite": {
    nodes: [
      "composite Comp @1",
      "state Comp/In1 @2",
      "state Comp/In2 @3",
      "pseudo:initial [*] @6",
      "state After @7",
      "state Outside @9",
    ],
    transitions: [
      "In1>In2 #0.0 @4",
      "[*]>Comp #1.0 @6",
      "Comp>After #2.0 @7",
      "After>In1 #3.0 @8",
      "Outside>Comp #4.0 @9",
    ],
  },
  "11-regions-dashed": {
    // Children of the second region carry a CONC1 path segment; the first region's do not.
    nodes: [
      "composite Active @1",
      "state Active/A1 @2",
      "state Active/A2 @3",
      "state Active/B1 r1 @6",
      "state Active/B2 r1 @7",
    ],
    transitions: ["A1>A2 #0.0 @4", "B1>B2 #1.0 @8"],
  },
  "12-regions-vertical": {
    nodes: [
      "composite Active @1",
      "state Active/A1 @2",
      "state Active/A2 @3",
      "state Active/B1 r1 @5",
      "state Active/B2 r1 @6",
    ],
    transitions: ["A1>A2 #0.0 @3", "B1>B2 #1.0 @6"],
  },
  "13-choice": {
    nodes: ["pseudo:choice c @-", "pseudo:initial [*] @2", "state Yes @3", "state No @4"],
    transitions: ["[*]>c #0.0 @2", "c>Yes #1.0 @3", "c>No #2.0 @4"],
  },
  "14-fork-join": {
    // Fork and join are bare bars with no id; their transitions have an endpoint without a group.
    nodes: [
      "pseudo:initial [*] @3",
      "state P @4",
      "state Q @5",
      "pseudo:final [*] @8",
      "pseudo:bar @- bare",
      "pseudo:bar @- bare",
    ],
    transitions: ["[*]>? #0.0 @3", "?>P #1.0 @4", "?>Q #2.0 @5", "P>? #3.0 @6", "Q>? #4.0 @7", "?>[*] #5.0 @8"],
  },
  "15-end": {
    nodes: ["pseudo:final Fin @1", "pseudo:initial [*] @2", "state A @2"],
    transitions: ["[*]>A #0.0 @2", "A>Fin #1.0 @3"],
  },
  "16-history": {
    nodes: [
      "composite Comp @1",
      "state Comp/A @2",
      "state Comp/B @3",
      "pseudo:initial [*] @6",
      "state Other @7",
      "state Other2 @8",
      "pseudo:history H @- bare",
      "pseudo:deepHistory H* @- bare",
    ],
    transitions: ["A>B #0.0 @4", "[*]>Comp #1.0 @6", "Other>? #2.0 @7", "Other2>? #3.0 @8", "Comp>Other #4.0 @9"],
  },
  "17-history-inside": {
    nodes: [
      "composite Comp @1",
      "state Comp/A @3",
      "state Comp/B @4",
      "pseudo:history Comp/H @- bare",
      "pseudo:deepHistory Comp/H* @- bare",
    ],
    transitions: ["?>A #0.0 @2", "A>B #1.0 @4", "?>B #2.0 @5"],
  },
  "18-entry-exit": {
    nodes: [
      "composite Comp @1",
      "state Comp/Mid @4",
      "pseudo:initial [*] @8",
      "pseudo:final [*] @9",
      "pseudo:entryExit in1 @- bare",
      "pseudo:entryExit out1 @- bare",
    ],
    transitions: ["?>Mid #0.0 @5", "Mid>? #1.0 @6", "[*]>? #2.0 @8", "?>[*] #3.0 @9"],
  },
  "19-pins": {
    nodes: [
      "composite Comp @1",
      "state Comp/Z @6",
      "pseudo:pin P1 @- bare",
      "pseudo:pin P2 @- bare",
      "pseudo:pin X @- bare",
      "pseudo:pin Y @- bare",
    ],
    transitions: [],
  },
  "20-note-attached": {
    nodes: ["state A @1", "state B @2", "note GMN4 @4", "note GMN7 @5"],
    transitions: ["A>B #0.0 @3"],
  },
  "21-note-block": {
    // A block note carries the line after `note right of A`, not the line of the statement (3).
    nodes: ["state A @1", "state B @2", "note GMN4 @4"],
    transitions: ["A>B #0.0 @2"],
  },
  "22-note-floating": {
    nodes: ["state A @1", "state B @2", "note N1 @5", "note N2 @8"],
    transitions: ["A>B #0.0 @3"],
  },
  "23-note-on-link": {
    // A note on a link is drawn inside the link's own group; there is no note shape.
    nodes: ["state A @1", "state B @2"],
    transitions: ["A>B #0.0 @3"],
  },
  "24-hide-empty": {
    // `hide empty description`: states without a description lose their group (bare), but the link ids stay.
    nodes: ["state B @3", "state A @- bare", "state C @- bare"],
    transitions: ["?>B #0.0 @4", "B>? #1.0 @5"],
  },
  "25-left-to-right": {
    nodes: ["pseudo:initial [*] @2", "state A @2", "state B @3", "pseudo:final [*] @4"],
    transitions: ["[*]>A #0.0 @2", "A>B #1.0 @3", "B>[*] #2.0 @4"],
  },
  "26-theme": {
    nodes: ["composite C @4", "state C/D @5", "pseudo:initial [*] @2", "state A @2", "state B @3"],
    transitions: ["[*]>A #0.0 @2", "A>B #1.0 @3", "B>D #2.0 @7"],
  },
  "27-style": {
    nodes: ["pseudo:initial [*] @6", "state A @6", "state B @7"],
    transitions: ["[*]>A #0.0 @6", "A>B #1.0 @7"],
  },
  "28-sample": {
    nodes: [
      "title @1",
      "state Cart @3",
      "composite Checkout @5",
      "pseudo:initial Checkout/[*] @6",
      "state Checkout/Pay @6",
      "state Checkout/Ship @7",
      "pseudo:final Checkout/[*] @8",
      "pseudo:initial [*] @2",
      "pseudo:final [*] @10",
      "state Cancelled @11",
    ],
    transitions: [
      "[*]>Cart #0.0 @2",
      "Cart>Checkout #1.0 @4",
      "[*]>Pay #2.0 @6",
      "Pay>Ship #3.0 @7",
      "Ship>[*] #4.0 @8",
      "Checkout>[*] #5.0 @10",
      "Cart>Cancelled #6.0 @11",
    ],
  },
  "29-same-name-scopes": {
    // `state Shared` in P2 reuses P1.Shared: names are global, the first declaration owns the state.
    nodes: [
      "composite P1 @1",
      "composite P2 @5",
      "state P1/Shared @2",
      "pseudo:initial P1/[*] @3",
      "pseudo:initial P2/[*] @7",
    ],
    transitions: ["[*]>Shared #0.0 @3", "[*]>Shared #1.0 @7", "P1>P2 #2.0 @9"],
  },
  "30-child-from-outside": {
    nodes: ["composite Parent @1", "state Parent/Child @2", "state Other @4"],
    transitions: ["Other>Child #0.0 @5", "Other>Child #1.1 @6", "Child>Other #2.2 @7"],
  },
  "31-implicit-in-composite": {
    nodes: ["composite Parent @1", "state Parent/Fresh @2", "state Parent/Fresh2 @2", "state Elsewhere @4"],
    transitions: ["Fresh>Fresh2 #0.0 @2", "Fresh>Elsewhere #1.0 @4"],
  },
  "32-name-chars": {
    // Zoë, Étoile and 日本語 are mangled (one dot per character); line 7 (Zoë) is the only reliable key.
    nodes: [
      "composite Wrap @6",
      "state Wrap/Zo/ @7",
      "state under_score @1",
      "state CamelCase9 @2",
      "state /toile @3",
      "state /// @4",
      "state dash_name @5",
    ],
    transitions: ["under_score>CamelCase9 #0.0 @9", "toile> #1.0 @10", "dash_name> #2.0 @11"],
  },
  "33-hide-empty-composite": {
    nodes: [
      "composite Top @3",
      "state Top/In1 @- bare",
      "state Top/In2 @5",
      "pseudo:choice c @-",
      "pseudo:initial [*] @2",
    ],
    transitions: ["[*]>Top #0.0 @2", "?>In2 #1.0 @6", "Top>c #2.0 @9", "c>Top #3.1 @10"],
  },
  "36-late-declaration": {
    // `Late` is used at the top level first, then declared inside Box: it ends up in Box, links included.
    nodes: ["composite Box @2", "state Box/Late @3", "state Box/Early @4", "state Other @1"],
    transitions: ["Late>Other #0.0 @1", "Early>Late #1.0 @6"],
  },
  "34-initial-nested": {
    nodes: [
      "composite Outer @1",
      "composite Outer/Inner @2",
      "pseudo:initial Outer/Inner/[*] @3",
      "state Outer/Inner/Z @3",
      "pseudo:final Outer/Inner/[*] @4",
      "pseudo:initial Outer/[*] @6",
    ],
    transitions: ["[*]>Z #0.0 @3", "Z>[*] #1.0 @4", "[*]>Inner #2.0 @6"],
  },
  "35-regions-three": {
    nodes: [
      "composite Active @1",
      "pseudo:initial Active/[*] @2",
      "state Active/A1 @2",
      "pseudo:initial Active/[*] r1 @4",
      "state Active/B1 r1 @4",
      "state Active/C1 r2 @6",
      "pseudo:final Active/[*] r2 @7",
    ],
    transitions: ["[*]>A1 #0.0 @2", "[*]>B1 #1.0 @4", "C1>[*] #2.0 @7"],
  },
};

const fixtures = readdirSync(dir)
  .filter((file) => file.endsWith(".svg"))
  .map((file) => file.replace(/\.svg$/, ""));

describe("state diagram rendered ids", () => {
  it("has hand-written expectations for exactly the fixtures on disk", () => {
    expect(fixtures.sort()).toEqual(Object.keys(expected).sort());
    expect(fixtures.length).toBeGreaterThanOrEqual(25);
  });

  it.each(Object.keys(expected))("maps every shape of %s to the expected source item", (name) => {
    const got = summary(shapes(name));
    expect(got.nodes).toEqual([...expected[name]!.nodes].sort());
    expect(got.transitions).toEqual(expected[name]!.transitions);
  });

  it.each(Object.keys(expected))("gives the same targets for %s after sanitizeSvg", (name) => {
    const plain = shapes(name).map((shape) => shape.target);
    const sanitised = stateRenderedShapes(mount(sanitizeSvg(svgOf(name)))).map((shape) => shape.target);
    expect(sanitised).toEqual(plain);
    expect(sanitised.length).toBeGreaterThan(0);
  });

  it.each(Object.keys(expected))("agrees with the source lines of %s", (name) => {
    const lines = sourceOf(name).split("\n");
    for (const { target } of shapes(name)) {
      if (target.kind === "transition") {
        // Every drawn transition points at a source line that has an arrow.
        expect(lines[target.sourceLine!], `line ${target.sourceLine}`).toMatch(/[<>]/);
      } else if ((target.kind === "state" || target.kind === "composite") && target.sourceLine !== undefined) {
        // ASCII names are found on their line (a use before the declaration is the line of the first use).
        if (/^\w+$/.test(target.name)) expect(lines[target.sourceLine], target.name).toContain(target.name);
      }
    }
  });

  it("resolves any element inside a shape to that shape's target", () => {
    for (const name of fixtures) {
      for (const { element, target } of shapes(name)) {
        // A composite drawn as g.entity also contains its children, which resolve to themselves.
        if (target.kind === "composite") continue;
        for (const inner of element.querySelectorAll("*")) {
          expect(stateRenderedTarget(inner), name).toEqual(target);
        }
        expect(stateRenderedTarget(element)).toEqual(target);
      }
    }
  });

  it("resolves a click on the engine's own shapes to the shape under it", () => {
    const host = mount(svgOf("07-initial-final-composites"));
    const text = [...host.querySelectorAll("g.entity text")].find((item) => item.textContent === "X")!;
    expect(stateRenderedTarget(text)).toMatchObject({ kind: "state", name: "X", path: ["Top"], sourceLine: 3 });
    const link = host.querySelectorAll("g.link")[0]!.querySelector("path")!;
    expect(stateRenderedTarget(link)).toMatchObject({ kind: "transition", from: "[*]", to: "X", index: 1 });
    expect(stateRenderedTarget(host.querySelector("svg"))).toBeUndefined();
    expect(stateRenderedTarget(null)).toBeUndefined();
  });

  it("finds a bare shape inside a composite that is drawn as g.entity", () => {
    const host = mount(svgOf("17-history-inside"));
    const circle = host.querySelector("g > circle")!;
    expect(stateRenderedTarget(circle)).toMatchObject({ kind: "pseudo", pseudo: "history", path: ["Comp"] });
    const composite = host.querySelector('g.entity[data-qualified-name="Comp"] > rect')!;
    expect(stateRenderedTarget(composite)).toMatchObject({ kind: "composite", name: "Comp" });
  });
});
