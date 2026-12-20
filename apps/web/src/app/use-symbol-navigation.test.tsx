// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({
  create: vi.fn(),
  occurrences: [] as unknown[],
  occurrenceAt: vi.fn(),
  renameRequest: vi.fn(),
  occurrencesFor: vi.fn(),
}));
vi.mock("../semantic-symbol-provider", () => ({ createSemanticSymbolProvider: provider.create }));

import { useSymbolNavigation, type useSymbolNavigationInputs } from "./use-symbol-navigation";

const occ = (kind: string, key: string, value: string, from = 0, role = "declaration") =>
  ({ kind, key, value, role, range: { from, to: from + value.length } }) as never;

function setup(overrides: Record<string, unknown> = {}) {
  const spies = {
    selectViewMode: vi.fn(),
    setClassMemberMenu: vi.fn(),
    setInteractionMessage: vi.fn(),
    setRenameSymbol: vi.fn(),
    setSelectionRequest: vi.fn(),
    setSymbolMenu: vi.fn(),
  };
  const refs = {
    lastDiagramFocus: { current: undefined },
    lastDiagramFocusSelector: { current: undefined },
    renameReturnFocus: { current: undefined },
  };
  const inputs = {
    activityDocument: {},
    classDocument: {},
    parseResult: { document: {} },
    sequenceDocument: {},
    useCaseDocument: {},
    wbsDocument: {},
    viewMode: "split",
    workspace: { diagramKind: "gantt", source: "ab\ncde\nf" },
    sourceSymbol: undefined,
    sourceSymbolPosition: undefined,
    ...spies,
    ...refs,
    ...overrides,
  } as unknown as useSymbolNavigationInputs;
  const hook = renderHook(() => useSymbolNavigation(inputs));
  return {
    ...spies,
    ...refs,
    hook,
    get api() {
      return hook.result.current;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no SVGTextElement; recognise <text> elements the way the browser class would.
  vi.stubGlobal("SVGTextElement", {
    [Symbol.hasInstance]: (value: unknown) => value instanceof Element && value.localName === "text",
  });
  provider.occurrences = [];
  provider.create.mockImplementation(() => ({
    occurrences: provider.occurrences,
    occurrenceAt: provider.occurrenceAt,
    renameRequest: provider.renameRequest,
    occurrencesFor: provider.occurrencesFor,
  }));
});

describe("useSymbolNavigation provider and highlights", () => {
  it("builds the provider from the workspace and re-uses it between renders", () => {
    const s = setup();
    expect(provider.create).toHaveBeenCalledWith(
      expect.objectContaining({ diagramKind: "gantt", source: "ab\ncde\nf" }),
    );
    const first = s.api.symbolProvider;
    s.hook.rerender();
    expect(s.api.symbolProvider).toBe(first);
    expect(provider.create).toHaveBeenCalledTimes(1);
  });

  it("highlights every occurrence of the source symbol and marks the one under the cursor", () => {
    provider.occurrences = [occ("task", "a", "Alpha", 0), occ("task", "a", "Alpha", 20), occ("task", "b", "Beta", 40)];
    const s = setup({ sourceSymbol: { kind: "task", key: "a" }, sourceSymbolPosition: 22 });
    expect(s.api.symbolHighlights).toEqual([
      { from: 0, to: 5, active: false },
      { from: 20, to: 25, active: true },
    ]);
  });

  it("has no highlights without a source symbol, and none active without a position", () => {
    provider.occurrences = [occ("task", "a", "Alpha")];
    expect(setup().api.symbolHighlights).toEqual([]);
    expect(setup({ sourceSymbol: { kind: "task", key: "a" } }).api.symbolHighlights[0]!.active).toBe(false);
  });
});

describe("useSymbolNavigation rename requests", () => {
  it("opens the rename for the symbol at a position, remembering the focused element", () => {
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    provider.occurrenceAt.mockReturnValue(occ("task", "a", "A"));
    provider.renameRequest.mockReturnValue({ mode: "x" });
    const s = setup();
    expect(s.api.requestSymbolRename(3)).toBe(true);
    expect(s.setRenameSymbol).toHaveBeenCalledWith({ mode: "x" });
    expect(s.renameReturnFocus.current).toBe(button);
    button.remove();
  });

  it("declines when there is no symbol or no rename request", () => {
    const s = setup();
    provider.occurrenceAt.mockReturnValue(undefined);
    expect(s.api.requestSymbolRename(1)).toBe(false);
    provider.occurrenceAt.mockReturnValue(occ("task", "a", "A"));
    provider.renameRequest.mockReturnValue(undefined);
    expect(s.api.requestSymbolRename(1)).toBe(false);
    expect(s.setRenameSymbol).not.toHaveBeenCalled();
  });

  it("delegates occurrencesFor to the provider", () => {
    provider.occurrencesFor.mockReturnValue(["x"]);
    expect(setup().api.occurrencesFor({ kind: "task", key: "a" })).toEqual(["x"]);
  });
});

describe("useSymbolNavigation navigateOccurrence", () => {
  const list = [occ("task", "a", "A", 0), occ("task", "a", "A", 10), occ("task", "a", "A", 20)];

  it("moves to the next and wraps around in both directions", () => {
    provider.occurrencesFor.mockReturnValue(list);
    const s = setup();
    s.api.navigateOccurrence(list[1]!, 1);
    expect(s.setSelectionRequest).toHaveBeenLastCalledWith({ from: 20, to: 21 });
    s.api.navigateOccurrence(list[2]!, 1);
    expect(s.setSelectionRequest).toHaveBeenLastCalledWith({ from: 0, to: 1 });
    s.api.navigateOccurrence(list[0]!, -1);
    expect(s.setSelectionRequest).toHaveBeenLastCalledWith({ from: 20, to: 21 });
  });

  it("switches from the diagram view to split so the source is visible", () => {
    provider.occurrencesFor.mockReturnValue(list);
    const s = setup({ viewMode: "diagram" });
    s.api.navigateOccurrence(list[0]!, 1);
    expect(s.selectViewMode).toHaveBeenCalledWith("split");
  });

  it("does nothing when there are no occurrences", () => {
    provider.occurrencesFor.mockReturnValue([]);
    const s = setup();
    s.api.navigateOccurrence(list[0]!, 1);
    expect(s.setSelectionRequest).not.toHaveBeenCalled();
  });
});

describe("useSymbolNavigation reveal-source-line", () => {
  const fire = (line: unknown) =>
    act(() => void window.dispatchEvent(new CustomEvent("reveal-source-line", { detail: { line } })));

  it("selects the requested line of the source", () => {
    const s = setup();
    fire(2);
    expect(s.setSelectionRequest).toHaveBeenCalledWith({ from: 3, to: 6 });
  });

  it("ignores missing and out-of-range lines", () => {
    const s = setup();
    fire(undefined);
    fire(0);
    fire(4);
    act(() => void window.dispatchEvent(new Event("reveal-source-line")));
    expect(s.setSelectionRequest).not.toHaveBeenCalled();
  });

  it("opens the split view first from the diagram view, and stops listening on unmount", () => {
    const s = setup({ viewMode: "diagram" });
    fire(1);
    expect(s.selectViewMode).toHaveBeenCalledWith("split");
    s.hook.unmount();
    fire(1);
    expect(s.setSelectionRequest).toHaveBeenCalledTimes(1);
  });
});

function el(html: string, selector: string) {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host.querySelector(selector)!;
}

describe("useSymbolNavigation diagram menus", () => {
  it.each([
    ['<svg><g data-task-id="t"><rect/></g></svg>', "rect", occ("task", "t", "T")],
    ['<svg><g data-visual-task-id="t"><rect/></g></svg>', "rect", occ("task", "t", "T")],
    ['<g data-sequence-participant-id="p"><i/></g>', "i", occ("participant", "p", "P")],
    ['<g data-usecase-object-id="u" data-usecase-object-type="actor"><i/></g>', "i", occ("actor", "u", "U")],
    [
      '<g data-usecase-object-id="u" data-usecase-object-type="rectangle"><i/></g>',
      "i",
      occ("usecase-package", "u", "U"),
    ],
    ['<g data-usecase-object-id="u"><i/></g>', "i", occ("usecase", "u", "U")],
    ['<g data-class-object-id="c" data-class-object-type="package"><i/></g>', "i", occ("class-package", "c", "C")],
    ['<g data-class-object-id="c"><i/></g>', "i", occ("class-entity", "c", "C")],
    [
      '<g data-activity-object-id="a" data-activity-object-type="action"><i/></g>',
      "i",
      occ("activity-action", "a", "A"),
    ],
    ['<g data-activity-object-id="a"><i/></g>', "i", occ("activity-partition", "a", "A")],
    ['<g data-wbs-node-id="w"><i/></g>', "i", occ("wbs-node", "w", "W")],
    ['<g data-mindmap-node-id="m"><i/></g>', "i", occ("mindmap-node", "m", "M")],
    ['<g data-c4-object-id="k"><i/></g>', "i", occ("c4-element", "k", "K")],
    ['<g data-state-object-id="state:Idle"><i/></g>', "i", occ("state", "Idle", "Idle")],
  ])("resolves the symbol for %s", (html, selector, expected) => {
    provider.occurrences = [expected];
    const s = setup();
    const target = el(html, selector);
    expect(s.api.openDiagramSymbolMenu(target, 5, 6)).toBe(true);
    expect(s.setSymbolMenu).toHaveBeenCalledWith({ occurrence: expected, x: 5, y: 6 });
  });

  it("resolves a person from the text of an SVG label, ignoring braces and case", () => {
    const person = occ("person", "p", "Ann");
    provider.occurrences = [person];
    const s = setup();
    const text = el("<svg><text>{ann}</text></svg>", "text");
    expect(s.api.openDiagramSymbolMenu(text, 1, 1)).toBe(true);
    expect(s.setSymbolMenu).toHaveBeenCalledWith(expect.objectContaining({ occurrence: person }));
  });

  it("falls through when a text label names nobody, and when only references exist", () => {
    provider.occurrences = [occ("task", "t", "T", 0, "reference")];
    const s = setup();
    const text = el('<svg><g data-task-id="t"><text>stranger</text></g></svg>', "text");
    expect(s.api.openDiagramSymbolMenu(text, 1, 1)).toBe(false);
    expect(s.setSymbolMenu).not.toHaveBeenCalled();
  });

  it("returns false for an element that is not a symbol", () => {
    expect(setup().api.openDiagramSymbolMenu(el("<p>hi</p>", "p"), 1, 1)).toBe(false);
  });

  it("remembers the focusable ancestor and positions the menu from the bounds when no coordinates are given", () => {
    provider.occurrences = [occ("wbs-node", "w", "W")];
    const s = setup();
    const target = el('<div tabindex="0" data-wbs-node-id="w"><span>x</span></div>', "span");
    const focusable = target.parentElement!;
    vi.spyOn(target, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 200,
      width: 10,
      height: 100,
    } as DOMRect);
    expect(s.api.openDiagramSymbolMenu(target, 0, 0)).toBe(true);
    expect(s.lastDiagramFocus.current).toBe(focusable);
    expect(s.renameReturnFocus.current).toBe(focusable);
    expect(s.lastDiagramFocusSelector.current).toBeDefined();
    expect(s.setSymbolMenu).toHaveBeenCalledWith(expect.objectContaining({ x: 105, y: 224 }));
  });

  it("opens the class member menu for a member with an owner", () => {
    const s = setup();
    const target = el('<div data-class-member-id="m" data-class-object-id="e"><b/></div>', "b");
    expect(s.api.openClassMemberMenu(target, 7, 8)).toBe(true);
    expect(s.setClassMemberMenu).toHaveBeenCalledWith({ entityId: "e", memberId: "m", x: 7, y: 8 });
    const member = target.parentElement!;
    vi.spyOn(member, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, width: 100, height: 8 } as DOMRect);
    s.api.openClassMemberMenu(target, 0, 0);
    expect(s.setClassMemberMenu).toHaveBeenLastCalledWith({ entityId: "e", memberId: "m", x: 34, y: 28 });
  });

  it("refuses the member menu without a member id or an owner entity", () => {
    const s = setup();
    expect(s.api.openClassMemberMenu(el("<p>x</p>", "p"), 1, 1)).toBe(false);
    expect(s.api.openClassMemberMenu(el('<p data-class-member-id="m">x</p>', "p"), 1, 1)).toBe(false);
    expect(s.setClassMemberMenu).not.toHaveBeenCalled();
  });

  it("reports file errors with a fallback for non-errors", () => {
    const s = setup();
    s.api.reportFileError(new Error("disk full"));
    expect(s.setInteractionMessage).toHaveBeenLastCalledWith("disk full");
    s.api.reportFileError("nope");
    expect(s.setInteractionMessage).toHaveBeenLastCalledWith("File operation failed");
  });
});
