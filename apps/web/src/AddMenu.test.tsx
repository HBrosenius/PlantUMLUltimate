// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddMenu } from "./AddMenu";
import type { DiagramKind } from "./model";

const handlers = () => ({ openDialog: vi.fn<(dialog: unknown) => void>(), "closed-day": vi.fn<() => void>() });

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
  it("offers every insert command as a button of its own, and each runs exactly one action", () => {
    const reached = new Set<string>();
    for (const kind of KINDS) {
      const callbacks = handlers();
      const view = render(<AddMenu inline diagramKind={kind} stateHasComposite actions={callbacks} />);
      const group = screen.getByRole("group", { name: "New diagram elements" });
      const buttons = within(group).getAllByRole("button") as HTMLButtonElement[];
      expect(buttons.length).toBeGreaterThan(0);
      for (const button of buttons) {
        if (button.disabled) continue;
        callbacks.openDialog.mockClear();
        callbacks["closed-day"].mockClear();
        fireEvent.click(button);
        const calls = callbacks.openDialog.mock.calls.length + callbacks["closed-day"].mock.calls.length;
        expect(calls, `${kind}: ${button.textContent}`).toBe(1);
        reached.add(`${kind}: ${button.textContent}`);
      }
      view.unmount();
    }
    // Ten kinds with 4, 8, 5, 4, 4, 6, 7, 12, 1 and 1 menu entries, plus Icon for the three kinds that accept icons.
    expect(reached.size).toBe(55);
  });

  it("offers History and border points only when the state diagram has a composite", () => {
    const { rerender } = render(<AddMenu inline diagramKind="state" actions={handlers()} />);
    expect(screen.queryByRole("button", { name: /^History/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Entry point/ })).toBeNull();
    rerender(<AddMenu inline diagramKind="state" stateHasComposite actions={handlers()} />);
    for (const name of [/^History/, /Deep history/, /Entry point/, /Exit point/])
      expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("words class and component entities differently", () => {
    const { rerender } = render(<AddMenu inline diagramKind="class" actions={handlers()} />);
    expect(screen.getByText("Class, interface, or enum…")).toBeTruthy();
    expect(screen.getByText("Package or namespace…")).toBeTruthy();
    rerender(<AddMenu inline diagramKind="component" actions={handlers()} />);
    expect(screen.getByText("Component or infrastructure…")).toBeTruthy();
    expect(screen.getByText("Package or node…")).toBeTruthy();
  });

  it("disables every command for viewers, with the reason", () => {
    const callbacks = handlers();
    render(<AddMenu inline diagramKind="sequence" disabled actions={callbacks} />);
    for (const button of screen.getAllByRole("button") as HTMLButtonElement[]) {
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("Viewing only");
    }
    fireEvent.click(screen.getByRole("button", { name: /Message/ }));
    expect(callbacks.openDialog).not.toHaveBeenCalled();
  });

  it("only offers icons for diagrams that accept them", () => {
    const { rerender } = render(<AddMenu inline diagramKind="gantt" actions={handlers()} />);
    expect(screen.queryByRole("button", { name: "Icon…" })).toBeNull();
    rerender(<AddMenu inline diagramKind="component" actions={handlers()} />);
    expect(screen.getByRole("button", { name: "Icon…" })).toBeTruthy();
  });

  describe("as a menu", () => {
    it("is a closed Add button that opens a menu, runs an item, closes and keeps focus on the button", () => {
      const callbacks = handlers();
      render(<AddMenu diagramKind="mindmap" actions={callbacks} />);
      const trigger = screen.getByRole("button", { name: "Add" });
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("menu")).toBeNull();
      fireEvent.click(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(screen.getByRole("menuitem", { name: /Mindmap node/ }));
      expect(callbacks.openDialog).toHaveBeenCalledExactlyOnceWith({ kind: "add-mindmap-node" });
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it("is disabled for viewers", () => {
      render(<AddMenu diagramKind="wbs" disabled actions={handlers()} />);
      const trigger = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
      expect(trigger.disabled).toBe(true);
      expect(trigger.title).toBe("Viewing only");
    });

    it("closes on a press outside, but not inside, and on Escape with focus restored", () => {
      render(<AddMenu diagramKind="wbs" actions={handlers()} />);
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
      render(<AddMenu diagramKind="usecase" actions={handlers()} />);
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
