// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "../diagram-zoom";
import { StageView, type StageViewProps } from "./StageView";
import type { StageSelection } from "./stage-selection";

let container: HTMLElement;
let ref: RefObject<HTMLElement | null>;
let rafs: Array<FrameRequestCallback | undefined> = [];

const selection: StageSelection = {
  kind: "gantt-task",
  id: "t1",
  label: "Design",
  range: { from: 10, to: 40 },
};

function flushFrames() {
  const pending = rafs;
  rafs = [];
  act(() => pending.forEach((callback) => callback?.(0)));
}

beforeEach(() => {
  rafs = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => rafs.push(callback));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    rafs[id - 1] = undefined;
  });
  container = document.createElement("main");
  container.className = "workspace mode-stage";
  document.body.append(container);
  ref = createRef<HTMLElement>() as RefObject<HTMLElement | null>;
  (ref as { current: HTMLElement | null }).current = container;
});
afterEach(() => {
  cleanup();
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function stage(props: Partial<StageViewProps> = {}) {
  const handlers = {
    onZoomChange: vi.fn(),
    onLensExpandedChange: vi.fn(),
    onToggleInspector: vi.fn(),
    onLensFocusChange: vi.fn(),
    renderSourceEditor: vi.fn(() => <textarea aria-label="lens editor" />),
  };
  const full: StageViewProps = {
    containerRef: ref,
    documentId: "doc-1",
    diagramKind: "gantt",
    selection: undefined,
    zoom: 1,
    lensExpanded: false,
    dockActions: [],
    addItems: [],
    readOnly: false,
    inspectorOpen: false,
    ...handlers,
    ...props,
  };
  const view = render(<StageView {...full} />);
  return { ...handlers, view, props: full };
}

describe("StageView view controls", () => {
  it("zooms in steps, resets to 100 percent and respects the zoom limits", () => {
    const { onZoomChange } = stage({ zoom: 1.5 });
    expect(screen.getByRole("toolbar", { name: "View controls" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(onZoomChange).toHaveBeenLastCalledWith(1.4);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(onZoomChange).toHaveBeenLastCalledWith(1.6);
    fireEvent.click(screen.getByRole("button", { name: "Reset zoom, 150%" }));
    expect(onZoomChange).toHaveBeenLastCalledWith(1);
    cleanup();
    const low = stage({ zoom: MIN_DIAGRAM_ZOOM });
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(low.onZoomChange).toHaveBeenLastCalledWith(MIN_DIAGRAM_ZOOM);
    cleanup();
    const high = stage({ zoom: MAX_DIAGRAM_ZOOM });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(high.onZoomChange).toHaveBeenLastCalledWith(MAX_DIAGRAM_ZOOM);
  });

  it("fits the diagram on open (after two frames) and from the Fit button", () => {
    const fits: unknown[] = [];
    const listener = (event: Event) => fits.push((event as CustomEvent).detail);
    window.addEventListener("fit-active-diagram", listener);
    stage();
    flushFrames();
    flushFrames();
    expect(fits).toEqual([{ follow: true }]);
    fireEvent.click(screen.getByRole("button", { name: "Fit diagram" }));
    expect(fits).toHaveLength(2);
    window.removeEventListener("fit-active-diagram", listener);
  });

  it("offers Gantt navigation that talks to the preview, and none for other diagrams", () => {
    const actions: string[] = [];
    const listener = (event: Event) => actions.push((event as CustomEvent).detail.action);
    window.addEventListener("gantt-navigate", listener);
    stage();
    fireEvent.click(screen.getByRole("button", { name: "Previous task" }));
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    fireEvent.click(screen.getByRole("button", { name: "Next task" }));
    expect(actions).toEqual(["previous", "today", "next"]);
    window.removeEventListener("gantt-navigate", listener);
    cleanup();
    stage({ diagramKind: "sequence" });
    expect(screen.queryByRole("button", { name: "Previous task" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Legend" })).toBeNull();
  });

  it("shows the Gantt legend and timeline through data attributes on the container and clears them", () => {
    const { view } = stage();
    const legend = screen.getByRole("button", { name: "Legend" });
    const timeline = screen.getByRole("button", { name: "Timeline" });
    fireEvent.click(legend);
    expect(legend.getAttribute("aria-pressed")).toBe("true");
    expect(container.dataset.stageLegend).toBe("open");
    fireEvent.click(timeline);
    expect(container.dataset.stageMinimap).toBe("open");
    fireEvent.click(legend);
    expect(container.dataset.stageLegend).toBeUndefined();
    view.unmount();
    expect(container.dataset.stageMinimap).toBeUndefined();
  });

  it("fades the view controls after the pointer has been idle and wakes them on activity", () => {
    vi.useFakeTimers();
    stage();
    const cluster = screen.getByTestId("stage-cluster");
    expect(cluster.getAttribute("data-idle")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(cluster.getAttribute("data-idle")).toBe("true");
    act(() => {
      container.dispatchEvent(new Event("pointermove"));
    });
    expect(cluster.getAttribute("data-idle")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(cluster.getAttribute("data-idle")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(cluster.getAttribute("data-idle")).toBe("true");
    act(() => {
      container.dispatchEvent(new Event("keydown"));
    });
    expect(cluster.getAttribute("data-idle")).toBeNull();
  });

  it("centres the diagram in the canvas with viewport padding and removes it afterwards", () => {
    container.innerHTML = `<div class="preview-viewport"><div class="diagram"><svg></svg></div></div>`;
    const viewport = container.querySelector<HTMLElement>(".preview-viewport")!;
    Object.defineProperty(viewport, "clientWidth", { value: 1000 });
    Object.defineProperty(viewport, "clientHeight", { value: 600 });
    vi.spyOn(container.querySelector("svg")!, "getBoundingClientRect").mockReturnValue({
      width: 400,
      height: 200,
    } as DOMRect);
    const { view } = stage();
    expect(viewport.style.paddingLeft).toBe("300px");
    expect(viewport.style.paddingTop).toBe("200px");
    expect(viewport.style.paddingRight).toBe("16px");
    view.unmount();
    expect(viewport.style.paddingLeft).toBe("");
    expect(viewport.style.paddingTop).toBe("");
  });

  it("puts the caret in the lens editor when asked to rename", () => {
    container.innerHTML = `<div class="stage-lens"><div class="cm-editor"><div class="cm-content" tabindex="0"></div></div></div>`;
    stage();
    window.dispatchEvent(new Event("stage-focus-lens"));
    flushFrames();
    expect(document.activeElement).toBe(container.querySelector(".cm-content"));
  });
});

describe("StageView source lens", () => {
  it("is a collapsed Source strip without a selection, and expands from it", () => {
    const { onLensExpandedChange, renderSourceEditor } = stage();
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("strip");
    expect(renderSourceEditor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Source/ }));
    expect(onLensExpandedChange).toHaveBeenCalledWith(true);
  });

  it("peeks at the selected lines and shows the editor narrowed to them", () => {
    const { renderSourceEditor } = stage({ selection });
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("peek");
    expect(screen.getByLabelText("lens editor")).toBeTruthy();
    expect(renderSourceEditor).toHaveBeenLastCalledWith({ visibleRange: selection.range, revealWithoutFocus: true });
    expect(screen.getByText("Selected lines")).toBeTruthy();
  });

  it("stays a strip when the selection has no source range", () => {
    stage({ selection: { ...selection, range: undefined } });
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("strip");
  });

  it("dismisses the peek with Escape until another element is selected", () => {
    const { view, props } = stage({ selection });
    fireEvent.keyDown(screen.getByLabelText("lens editor"), { key: "Escape" });
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("strip");
    view.rerender(<StageView {...props} selection={{ ...selection, id: "t2", label: "Build" }} />);
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("peek");
  });

  it("opens the full editor from the peek and goes back to the selected lines", () => {
    const { onLensExpandedChange, view, props } = stage({ selection });
    fireEvent.click(screen.getByRole("button", { name: /Full editor/ }));
    expect(onLensExpandedChange).toHaveBeenLastCalledWith(true);
    view.rerender(<StageView {...props} selection={selection} lensExpanded />);
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("expanded");
    expect(props.renderSourceEditor).toHaveBeenLastCalledWith({});
    expect(screen.getByText("Full source")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Selected lines" }));
    expect(onLensExpandedChange).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Collapse source lens" }));
    expect(onLensExpandedChange).toHaveBeenLastCalledWith(false);
  });

  it("keeps the lens for the last selection while the editor in it has focus, and reports focus", () => {
    const { onLensFocusChange, view, props } = stage({ selection });
    const editor = screen.getByLabelText("lens editor");
    fireEvent.focus(editor);
    expect(onLensFocusChange).toHaveBeenLastCalledWith(true);
    view.rerender(<StageView {...props} selection={undefined} />);
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("peek");
    expect(screen.getAllByText("Design").length).toBeGreaterThan(0);
    fireEvent.blur(editor, { relatedTarget: document.body });
    expect(onLensFocusChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByTestId("source-lens").getAttribute("data-state")).toBe("strip");
  });

  it("does not lose focus state when focus moves within the lens editor", () => {
    const { onLensFocusChange } = stage({ selection });
    const editor = screen.getByLabelText("lens editor");
    fireEvent.focus(editor);
    onLensFocusChange.mockClear();
    fireEvent.blur(editor, { relatedTarget: editor.parentElement });
    expect(onLensFocusChange).not.toHaveBeenCalled();
  });
});

describe("StageView dock", () => {
  it("names the add menu after the diagram type and disables it for read-only", () => {
    stage({ addItems: [{ id: "t", label: "Task", run: vi.fn() }], readOnly: true });
    const add = screen.getByRole("button", { name: "+ Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
  });

  it("passes the selection's actions and the inspector toggle to the dock", () => {
    const run = vi.fn();
    const { onToggleInspector } = stage({
      selection,
      dockActions: [{ id: "edit", label: "Edit", title: "Edit", run }],
      inspectorOpen: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(run).toHaveBeenCalled();
    const inspector = screen.getByRole("button", { name: "Open inspector" });
    expect(inspector.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(inspector);
    expect(onToggleInspector).toHaveBeenCalled();
  });
});
