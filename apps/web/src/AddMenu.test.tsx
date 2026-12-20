// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { AddMenu } from "./AddMenu";
import type { DiagramKind } from "./model";

const HANDLERS = [
  "onTask",
  "onMilestone",
  "onDivider",
  "onClosedDay",
  "onParticipant",
  "onMessage",
  "onFragment",
  "onActivation",
  "onNote",
  "onSequenceSpacing",
  "onReference",
  "onParticipantBox",
  "onUseCaseActor",
  "onUseCase",
  "onUseCaseRelationship",
  "onUseCasePackage",
  "onUseCaseNote",
  "onClassEntity",
  "onClassRelationship",
  "onClassPackage",
  "onClassNote",
  "onActivityAction",
  "onActivityPartition",
  "onActivityNote",
  "onActivityStructure",
  "onActivityTerminal",
  "onActivityArrow",
  "onWbsNode",
  "onMindmapNode",
  "onC4Person",
  "onC4System",
  "onC4Container",
  "onC4Component",
  "onC4Boundary",
  "onC4Node",
  "onC4Relationship",
  "onStateState",
  "onStateComposite",
  "onStateInitial",
  "onStateFinal",
  "onStateChoice",
  "onStateForkJoin",
  "onStateTransition",
  "onStateNote",
  "onStateHistory",
  "onStateDeepHistory",
  "onStateEntryPoint",
  "onStateExitPoint",
  "onIcon",
] as const;
type Handlers = Record<(typeof HANDLERS)[number], Mock<() => void>>;
const handlers = (): Handlers => Object.fromEntries(HANDLERS.map((name) => [name, vi.fn<() => void>()])) as Handlers;

const KINDS: DiagramKind[] = [
  "gantt",
  "sequence",
  "usecase",
  "class",
  "component",
  "activity",
  "c4",
  "state",
  "wbs",
  "mindmap",
];

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AddMenu", () => {
  it("offers every insert command as a button of its own, and each runs exactly its own handler", () => {
    const reached = new Set<string>();
    for (const kind of KINDS) {
      const callbacks = handlers();
      const view = render(<AddMenu inline diagramKind={kind} stateHasComposite {...callbacks} />);
      const group = screen.getByRole("group", { name: "New diagram elements" });
      const buttons = within(group).getAllByRole("button") as HTMLButtonElement[];
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) {
        if (button.disabled) continue;
        for (const mock of Object.values(callbacks)) mock.mockClear();
        fireEvent.click(button);
        const called = Object.entries(callbacks).filter(([, mock]) => mock.mock.calls.length > 0);
        expect(called, `${kind}: ${button.textContent}`).toHaveLength(1);
        expect(called[0]![1]).toHaveBeenCalledTimes(1);
        reached.add(called[0]![0]);
      }
      view.unmount();
    }
    expect([...reached].sort()).toEqual([...HANDLERS].sort());
  });

  it("offers History and border points only when the state diagram has a composite", () => {
    const { rerender } = render(<AddMenu inline diagramKind="state" {...handlers()} />);
    expect(screen.queryByRole("button", { name: /^History/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Entry point/ })).toBeNull();
    rerender(<AddMenu inline diagramKind="state" stateHasComposite {...handlers()} />);
    for (const name of [/^History/, /Deep history/, /Entry point/, /Exit point/])
      expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("words class and component entities differently", () => {
    const { rerender } = render(<AddMenu inline diagramKind="class" {...handlers()} />);
    expect(screen.getByText("Class, interface, or enum…")).toBeTruthy();
    expect(screen.getByText("Package or namespace…")).toBeTruthy();
    rerender(<AddMenu inline diagramKind="component" {...handlers()} />);
    expect(screen.getByText("Component or infrastructure…")).toBeTruthy();
    expect(screen.getByText("Package or node…")).toBeTruthy();
  });

  it("disables every command for viewers, with the reason", () => {
    const callbacks = handlers();
    render(<AddMenu inline diagramKind="sequence" disabled {...callbacks} />);
    for (const button of screen.getAllByRole("button") as HTMLButtonElement[]) {
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("Viewing only");
    }
    fireEvent.click(screen.getByRole("button", { name: /Message/ }));
    expect(callbacks.onMessage).not.toHaveBeenCalled();
  });

  it("only offers icons for diagrams that accept them", () => {
    const { rerender } = render(<AddMenu inline diagramKind="gantt" {...handlers()} />);
    expect(screen.queryByRole("button", { name: "Icon…" })).toBeNull();
    rerender(<AddMenu inline diagramKind="component" {...handlers()} />);
    expect(screen.getByRole("button", { name: "Icon…" })).toBeTruthy();
  });

  describe("as a menu", () => {
    it("is a closed Add button that opens a menu, runs an item, closes and keeps focus on the button", () => {
      const callbacks = handlers();
      render(<AddMenu diagramKind="mindmap" {...callbacks} />);
      const trigger = screen.getByRole("button", { name: "Add" });
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("menu")).toBeNull();
      fireEvent.click(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(screen.getByRole("menuitem", { name: /Mindmap node/ }));
      expect(callbacks.onMindmapNode).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it("is disabled for viewers", () => {
      render(<AddMenu diagramKind="wbs" disabled {...handlers()} />);
      const trigger = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
      expect(trigger.disabled).toBe(true);
      expect(trigger.title).toBe("Viewing only");
    });

    it("closes on a press outside, but not inside, and on Escape with focus restored", () => {
      render(<AddMenu diagramKind="wbs" {...handlers()} />);
      const trigger = screen.getByRole("button", { name: "Add" });
      fireEvent.click(trigger);
      fireEvent.pointerDown(screen.getByRole("menu"));
      expect(screen.getByRole("menu")).toBeTruthy();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole("menu")).toBeNull();
      fireEvent.click(trigger);
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it("moves between items with the arrow keys", () => {
      const queued: FrameRequestCallback[] = [];
      vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => queued.push(callback));
      render(<AddMenu diagramKind="usecase" {...handlers()} />);
      const trigger = screen.getByRole("button", { name: "Add" });
      fireEvent.keyDown(trigger, { key: "ArrowDown" });
      // Focus moves into the menu a frame after it has rendered.
      act(() => queued.splice(0).forEach((callback) => callback(0)));
      const items = screen.getAllByRole("menuitem");
      expect(document.activeElement).toBe(items[0]);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowDown" });
      expect(document.activeElement).toBe(items[1]);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
      fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
      expect(document.activeElement).toBe(items.at(-1));
    });
  });
});
