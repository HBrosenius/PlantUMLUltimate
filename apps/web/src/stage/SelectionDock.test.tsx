// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SelectionDock, type SelectionDockProps } from "./SelectionDock";
import type { DockAction, StageSelection } from "./stage-selection";

/** Boxes by `data-box="left,top,width,height"`, since jsdom does no layout. */
function boxOf(element: Element) {
  const raw = element.getAttribute("data-box");
  const [left = 0, top = 0, width = 0, height = 0] = raw ? raw.split(",").map(Number) : [];
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
}

let container: HTMLElement;
let ref: RefObject<HTMLElement | null>;
let frames: FrameRequestCallback[] = [];

function flushFrames() {
  const pending = frames;
  frames = [];
  act(() => pending.forEach((callback) => callback(0)));
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return boxOf(this) as DOMRect;
  });
  container = document.createElement("main");
  container.setAttribute("data-box", "0,0,800,600");
  container.innerHTML = `
    <div class="preview-viewport" tabindex="-1"></div>
    <div class="node" id="a" data-box="100,100,80,40"></div>
    <div class="node" id="b" data-box="300,100,80,40"></div>`;
  document.body.append(container);
  ref = createRef<HTMLElement>() as RefObject<HTMLElement | null>;
  (ref as { current: HTMLElement | null }).current = container;
});
afterEach(() => {
  cleanup();
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const selection: StageSelection = { kind: "gantt-task", id: "a", label: "Design", anchor: "#a", neighbours: ".node" };
const actions: DockAction[] = [
  { id: "edit", label: "Edit", title: "Edit it", run: vi.fn() },
  { id: "delete", label: "Delete", title: "Remove it", run: vi.fn(), tone: "danger" },
  { id: "off", label: "Locked", title: "Cannot", run: vi.fn(), disabled: true },
];

function dock(props: Partial<SelectionDockProps> = {}) {
  const onToggleInspector = vi.fn();
  const view = render(
    <SelectionDock
      container={ref}
      selection={selection}
      actions={actions}
      addItems={[]}
      addLabel="Add to Gantt diagram"
      addDisabled={false}
      inspectorOpen={false}
      onToggleInspector={onToggleInspector}
      {...props}
    />,
  );
  return { onToggleInspector, ...view };
}

describe("SelectionDock", () => {
  it("names the toolbar after the selection and offers its actions and the inspector", () => {
    const { onToggleInspector } = dock();
    expect(screen.getByRole("toolbar", { name: "Actions for Design" })).toBeTruthy();
    expect(screen.getByText("Design")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(actions[0]!.run).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete" }).className).toBe("danger");
    expect((screen.getByRole("button", { name: "Locked" }) as HTMLButtonElement).disabled).toBe(true);
    const inspector = screen.getByRole("button", { name: "Open inspector" });
    expect(inspector.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(inspector);
    expect(onToggleInspector).toHaveBeenCalled();
  });

  it("reflects an open inspector", () => {
    dock({ inspectorOpen: true });
    expect(screen.getByRole("button", { name: "Open inspector" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("anchors next to the selected element, below it, inside the canvas", () => {
    dock();
    const toolbar = screen.getByTestId("stage-dock");
    expect(toolbar.getAttribute("data-placement")).toBe("anchored");
    expect(toolbar.style.left).not.toBe("");
    expect(toolbar.style.top).not.toBe("");
    expect(Number.parseFloat(toolbar.style.top)).toBeGreaterThanOrEqual(140);
  });

  it("follows the element when the layout changes and floats when it is gone", () => {
    dock();
    const toolbar = screen.getByTestId("stage-dock");
    const before = toolbar.style.left;
    container.querySelector("#a")!.setAttribute("data-box", "400,100,80,40");
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    flushFrames();
    expect(screen.getByTestId("stage-dock").style.left).not.toBe(before);
    container.querySelector("#a")!.setAttribute("data-box", "0,0,0,0");
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    flushFrames();
    expect(screen.getByTestId("stage-dock").getAttribute("data-placement")).toBe("floating");
  });

  it("floats when the selection has no rendered anchor or an invalid one", () => {
    dock({ selection: { ...selection, anchor: "#missing" } });
    expect(screen.getByTestId("stage-dock").getAttribute("data-placement")).toBe("floating");
    cleanup();
    dock({ selection: { ...selection, anchor: "[[invalid" } });
    expect(screen.getByTestId("stage-dock").getAttribute("data-placement")).toBe("floating");
  });

  it("offers + Add for the diagram when nothing is selected", () => {
    const run = vi.fn();
    dock({ selection: undefined, actions: [], addItems: [{ id: "task", label: "Task", run }] });
    expect(screen.getByRole("toolbar", { name: "Add to diagram" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open inspector" })).toBeNull();
    const add = screen.getByRole("button", { name: "+ Add" });
    expect(add.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(add);
    expect(add.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu", { name: "Add to Gantt diagram" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Task" }));
    expect(run).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("disables + Add for a read-only diagram and omits it when there is nothing to add", () => {
    dock({
      selection: undefined,
      actions: [],
      addItems: [{ id: "t", label: "Task", run: vi.fn() }],
      addDisabled: true,
    });
    const add = screen.getByRole("button", { name: "+ Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    expect(add.title).toBe("Viewing only");
    cleanup();
    dock({ selection: undefined, actions: [], addItems: [] });
    expect(screen.queryByRole("button", { name: "+ Add" })).toBeNull();
  });

  it("closes the add menu when the selection changes", () => {
    const view = dock({ selection: undefined, actions: [], addItems: [{ id: "t", label: "Task", run: vi.fn() }] });
    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    view.rerender(
      <SelectionDock
        container={ref}
        selection={selection}
        actions={[]}
        addItems={[{ id: "t", label: "Task", run: vi.fn() }]}
        addLabel="x"
        addDisabled={false}
        inspectorOpen={false}
        onToggleInspector={vi.fn()}
      />,
    );
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("moves focus along the toolbar with the arrow keys, Home and End, skipping disabled buttons", () => {
    dock();
    const edit = screen.getByRole("button", { name: "Edit" });
    const del = screen.getByRole("button", { name: "Delete" });
    const inspector = screen.getByRole("button", { name: "Open inspector" });
    edit.focus();
    fireEvent.keyDown(edit, { key: "ArrowRight" });
    expect(document.activeElement).toBe(del);
    fireEvent.keyDown(del, { key: "ArrowRight" });
    expect(document.activeElement).toBe(inspector);
    fireEvent.keyDown(inspector, { key: "ArrowRight" });
    expect(document.activeElement).toBe(edit);
    fireEvent.keyDown(edit, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(inspector);
    fireEvent.keyDown(inspector, { key: "Home" });
    expect(document.activeElement).toBe(edit);
    fireEvent.keyDown(edit, { key: "End" });
    expect(document.activeElement).toBe(inspector);
  });

  it("ignores arrow keys when focus is not on a toolbar button", () => {
    dock();
    const prevented = !fireEvent.keyDown(screen.getByTestId("stage-dock"), { key: "ArrowRight" });
    expect(prevented).toBe(false);
  });

  it("closes the add menu on Escape first, then returns focus to the canvas", () => {
    dock({ selection: undefined, actions: [], addItems: [{ id: "t", label: "Task", run: vi.fn() }] });
    fireEvent.click(screen.getByRole("button", { name: "+ Add" }));
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Task" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "+ Add" }), { key: "Escape" });
    expect(document.activeElement).toBe(container.querySelector(".preview-viewport"));
  });

  it("measures its own size with a ResizeObserver when available", () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(public callback: () => void) {}
        observe = observe;
        disconnect = disconnect;
      },
    );
    const view = dock();
    expect(observe).toHaveBeenCalledWith(screen.getByTestId("stage-dock"));
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
