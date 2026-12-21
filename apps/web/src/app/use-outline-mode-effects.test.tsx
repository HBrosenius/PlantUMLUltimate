// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiagramOutlineEntry } from "../diagram-outline";
import { useOutlineModeEffects, type useOutlineModeEffectsInputs } from "./use-outline-mode-effects";

const entry = (type: "sequence-message" | "gantt-divider", key: string | number): DiagramOutlineEntry =>
  ({
    id: `e-${key}`,
    kind: type,
    typeLabel: "x",
    label: "x",
    line: 1,
    range: { from: 0, to: 1 },
    target: type === "gantt-divider" ? { type, index: key as number } : { type, id: key as string },
  }) as DiagramOutlineEntry;

function setup(overrides: Partial<useOutlineModeEffectsInputs> & { root?: HTMLElement | null } = {}) {
  const root = overrides.root === undefined ? document.createElement("div") : overrides.root;
  if (root) document.body.append(root);
  const setOutlineMode = vi.fn();
  const setOutlineReveal = vi.fn();
  const base = {
    outlineMatches: [],
    outlineMode: undefined,
    outlineReveal: undefined,
    setOutlineMode,
    setOutlineReveal,
    tabs: { activeId: "a" },
    workspace: { source: "s" },
    workspaceElement: { current: root },
    ...overrides,
  } as unknown as useOutlineModeEffectsInputs;
  const hook = renderHook((p: useOutlineModeEffectsInputs) => useOutlineModeEffects(p), { initialProps: base });
  return { ...hook, root, base, setOutlineMode, setOutlineReveal };
}

beforeEach(() => {
  vi.stubGlobal("CSS", { escape: (v: string) => v });
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("useOutlineModeEffects", () => {
  it("clears outline mode and reveal when the active document changes", () => {
    const { rerender, base, setOutlineMode, setOutlineReveal } = setup();
    expect(setOutlineMode).toHaveBeenCalledTimes(1);
    expect(setOutlineMode).toHaveBeenLastCalledWith(undefined);
    expect(setOutlineReveal).toHaveBeenLastCalledWith(undefined);
    rerender({ ...base, tabs: { activeId: "b" } } as useOutlineModeEffectsInputs);
    expect(setOutlineMode).toHaveBeenCalledTimes(2);
  });

  it("marks canvas elements that match the outline and clears marks on unmount", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div class="diagram"><g data-sequence-message-id="m1"></g><g data-sequence-message-id="m2"></g><g data-divider-index="0"></g></div>`;
    const { unmount } = setup({
      root,
      outlineMode: "find",
      outlineMatches: [entry("sequence-message", "m1"), entry("gantt-divider", 0)],
    });
    const marked = [...root.querySelectorAll("[data-outline-match]")].map(
      (el) => el.getAttribute("data-sequence-message-id") ?? el.getAttribute("data-divider-index"),
    );
    expect(marked.sort()).toEqual(["0", "m1"]);
    unmount();
    expect(root.querySelectorAll("[data-outline-match]").length).toBe(0);
  });

  it("re-marks when the canvas DOM changes and does not mark anything without matches", async () => {
    const root = document.createElement("div");
    root.innerHTML = `<div class="diagram"><g data-sequence-message-id="m1" data-outline-match="true"></g></div>`;
    const { unmount } = setup({ root, outlineMode: "dock", outlineMatches: [] });
    expect(root.querySelectorAll("[data-outline-match]").length).toBe(0);
    unmount();
    const root2 = document.createElement("div");
    root2.innerHTML = `<div class="diagram"></div>`;
    setup({ root: root2, outlineMode: "dock", outlineMatches: [entry("sequence-message", "late")] });
    const late = document.createElementNS("http://www.w3.org/2000/svg", "g");
    late.setAttribute("data-sequence-message-id", "late");
    root2.querySelector(".diagram")!.append(late);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(late.getAttribute("data-outline-match")).toBe("true");
  });

  it("does nothing when outline mode is off or there is no workspace element", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div class="diagram"><g data-sequence-message-id="m1"></g></div>`;
    setup({ root, outlineMode: undefined, outlineMatches: [entry("sequence-message", "m1")] });
    expect(root.querySelectorAll("[data-outline-match]").length).toBe(0);
    expect(() => setup({ root: null, outlineMode: "find" })).not.toThrow();
  });

  it("scrolls the revealed target into view after two animation frames and cancels on cleanup", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    const cancel = vi.fn();
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const root = document.createElement("div");
    root.innerHTML = `<div class="diagram"><g data-sequence-message-id="m1"></g></div>`;
    const target = root.querySelector("g") as unknown as SVGElement;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    const { unmount } = setup({ root, outlineReveal: { entry: entry("sequence-message", "m1") } });
    frames.shift()!(0);
    frames.shift()!(0);
    expect(scroll).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    unmount();
    expect(cancel).toHaveBeenCalled();
  });

  it("ignores a reveal whose entry has no canvas selector", () => {
    const raf = vi.fn();
    vi.stubGlobal("requestAnimationFrame", raf);
    const noSelector = {
      ...entry("sequence-message", "x"),
      target: { type: "semantic", occurrence: { kind: "none", key: "k" } },
    };
    setup({ outlineReveal: { entry: noSelector as unknown as DiagramOutlineEntry } });
    expect(raf).not.toHaveBeenCalled();
  });
});
