import { InspectorHistoryContext } from "./inspector-history";
import { requestSidePanelChange } from "./side-panel-events";
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InspectorPanel } from "./InspectorPanel";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("does not restore the old opener when switching to different properties", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  try {
    const view = render(
      <InspectorPanel key="task" className="task-inspector" aria-label="Task">
        <button>Task action</button>
      </InspectorPanel>,
    );
    screen.getByRole("button", { name: "Task action" }).focus();
    const focus = vi.spyOn(opener, "focus");
    view.rerender(
      <InspectorPanel key="wbs" className="task-inspector" aria-label="WBS">
        <button>WBS action</button>
      </InspectorPanel>,
    );
    await Promise.resolve();
    expect(focus).not.toHaveBeenCalled();
  } finally {
    opener.remove();
  }
});

it("protects staged settings that use an Apply button without a form", async () => {
  const onClose = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(
    <InspectorPanel className="task-inspector" aria-label="Settings">
      <header>
        <button aria-label="Close settings" onClick={onClose}>
          Close
        </button>
      </header>
      <label>
        Title
        <input defaultValue="Original" />
      </label>
      <button>Apply</button>
    </InspectorPanel>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Original draft");
  await user.click(screen.getByRole("button", { name: "Apply" }));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
});

it("does not treat immediately applied capacity controls as a rename form draft", async () => {
  const onClose = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(
    <InspectorPanel className="task-inspector" aria-label="Resources">
      <header>
        <button aria-label="Close resources" onClick={onClose}>
          Close
        </button>
      </header>
      <label>
        Capacity
        <input type="number" min={1} step={5} defaultValue={100} />
      </label>
      <form>
        <label>
          Rename
          <input defaultValue="Alice" />
        </label>
        <button type="submit">Save</button>
      </form>
    </InspectorPanel>,
  );
  const user = userEvent.setup();
  await user.clear(screen.getByRole("spinbutton", { name: "Capacity" }));
  await user.type(screen.getByRole("spinbutton", { name: "Capacity" }), "50");
  await user.click(screen.getByRole("button", { name: "Close resources" }));
  expect(confirm).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it("guards Escape from outside the panel and restores focus after accepted dismissal", async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const opener = document.createElement("button");
  opener.textContent = "Open properties";
  document.body.append(opener);
  opener.focus();
  const onClose = vi.fn();
  const view = render(
    <InspectorPanel closeOnOutsideEscape className="task-inspector" aria-label="Draft panel">
      <header>
        <button aria-label="Close draft" onClick={onClose}>
          Close
        </button>
      </header>
      <label>
        Title
        <input defaultValue="Original" />
      </label>
      <button>Apply</button>
    </InspectorPanel>,
  );
  try {
    await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
    expect(requestSidePanelChange()).toBe(false);
    opener.focus();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveValue("Original draft");
    confirm.mockReturnValue(true);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    view.unmount();
    await Promise.resolve();
    expect(opener).toHaveFocus();
  } finally {
    opener.remove();
  }
});

it("leaves Escape to a nested modal while a panel has a draft", async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const onClose = vi.fn();
  render(
    <>
      <InspectorPanel className="task-inspector">
        <header>
          <button aria-label="Close properties" onClick={onClose}>
            Close
          </button>
        </header>
        <label>
          Title
          <input defaultValue="Original" />
        </label>
        <button>Apply</button>
      </InspectorPanel>
      <div role="dialog" aria-modal="true">
        <button>Modal action</button>
      </div>
    </>,
  );
  await user.type(screen.getByRole("textbox"), " draft");
  screen.getByRole("button", { name: "Modal action" }).focus();
  await user.keyboard("{Escape}");
  expect(confirm).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("returns focus to the workspace when the original diagram opener no longer exists", async () => {
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const view = render(
    <div className="app">
      <main className="workspace" tabIndex={-1} />
      <InspectorPanel className="task-inspector">
        <button>Property action</button>
      </InspectorPanel>
    </div>,
  );
  screen.getByRole("button", { name: "Property action" }).focus();
  opener.remove();
  view.rerender(
    <div className="app">
      <main className="workspace" tabIndex={-1} />
    </div>,
  );
  await Promise.resolve();
  expect(screen.getByRole("main")).toHaveFocus();
});

it("closes with one Escape before a focused editor can consume it", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  const editorEscape = vi.fn((event: KeyboardEvent) => event.preventDefault());
  render(
    <>
      <textarea aria-label="Source" />
      <InspectorPanel className="task-inspector">
        <header>
          <button aria-label="Close properties" onClick={onClose}>
            Close
          </button>
        </header>
      </InspectorPanel>
    </>,
  );
  const source = screen.getByRole("textbox", { name: "Source" });
  source.addEventListener("keydown", editorEscape);
  source.focus();
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
  expect(editorEscape).not.toHaveBeenCalled();
});

it("closes bulk properties through their footer action with one Escape", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(
    <InspectorPanel className="task-inspector">
      <header>
        <strong>Selected tasks</strong>
      </header>
      <div className="inspector-actions">
        <button onClick={onClose}>Close</button>
      </div>
    </InspectorPanel>,
  );
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});

it("shows staged changes and invalid fields without changing commit rules", async () => {
  const user = userEvent.setup();
  render(
    <InspectorPanel>
      <header>Properties</header>
      <form>
        <input aria-label="Name" required defaultValue="Original" />
        <button type="button">Apply</button>
      </form>
    </InspectorPanel>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Apply changes together.");
  expect(screen.getByRole("status")).not.toHaveTextContent("Diagram updated");
  await user.type(screen.getByRole("textbox"), " draft");
  expect(screen.getByRole("status")).toHaveTextContent("Unapplied changes");
  await user.clear(screen.getByRole("textbox"));
  expect(screen.getByRole("status")).toHaveTextContent("Invalid changes");
  await user.type(screen.getByRole("textbox"), "Valid");
  await user.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^Diagram updated/));
});

it("offers existing diagram history only for applied ordinary properties", async () => {
  const undo = vi.fn();
  const user = userEvent.setup();
  const view = render(
    <InspectorHistoryContext.Provider value={{ canUndo: true, undo }}>
      <InspectorPanel>
        <header>Properties</header>
        <label>
          Title
          <input defaultValue="Original" />
        </label>
      </InspectorPanel>
    </InspectorHistoryContext.Provider>,
  );
  expect(screen.queryByRole("button", { name: "Undo last change" })).toBeNull();
  await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
  await waitFor(() => expect(screen.getByRole("button", { name: "Undo last change" })).toBeDisabled());
  await user.tab();
  await waitFor(() => expect(screen.getByRole("button", { name: "Undo last change" })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: "Undo last change" }));
  expect(undo).toHaveBeenCalledOnce();
  view.rerender(
    <InspectorHistoryContext.Provider value={{ canUndo: true, undo }}>
      <InspectorPanel key="staged">
        <header>Properties</header>
        <form>
          <input defaultValue="Title" />
          <button type="submit">Apply changes</button>
        </form>
      </InspectorPanel>
    </InspectorHistoryContext.Provider>,
  );
  expect(screen.queryByRole("button", { name: "Undo last change" })).toBeNull();
});

const WIDTH_KEY = "plantuml-ultimate.properties-width";
const separator = () => screen.getByRole("separator", { name: "Properties panel width" });

describe("properties panel width", () => {
  afterEach(() => localStorage.removeItem(WIDTH_KEY));

  it("starts at 340 and exposes the range to assistive technology", () => {
    render(<InspectorPanel aria-label="Props" />);
    expect(separator()).toHaveAttribute("aria-valuenow", "340");
    expect(separator()).toHaveAttribute("aria-valuemin", "300");
    expect(separator()).toHaveAttribute("aria-valuemax", "600");
  });

  it("restores a remembered width and publishes it on the app container", () => {
    localStorage.setItem(WIDTH_KEY, "420");
    const view = render(
      <div className="app">
        <InspectorPanel />
      </div>,
    );
    expect(separator()).toHaveAttribute("aria-valuenow", "420");
    expect(view.container.querySelector<HTMLElement>(".app")!.style.getPropertyValue("--properties-width")).toBe(
      "420px",
    );
  });

  it("ignores a remembered width that is too small or not a number", () => {
    localStorage.setItem(WIDTH_KEY, "120");
    render(<InspectorPanel />);
    expect(separator()).toHaveAttribute("aria-valuenow", "340");
    cleanup();
    localStorage.setItem(WIDTH_KEY, "wide");
    render(<InspectorPanel />);
    expect(separator()).toHaveAttribute("aria-valuenow", "340");
  });

  it("clamps a remembered width to the maximum", () => {
    localStorage.setItem(WIDTH_KEY, "900");
    render(<InspectorPanel />);
    expect(separator()).toHaveAttribute("aria-valuenow", "600");
  });

  it("widens with ArrowLeft, narrows with ArrowRight, stays within limits and remembers the result", () => {
    render(<InspectorPanel />);
    fireEvent.keyDown(separator(), { key: "ArrowLeft" });
    expect(separator()).toHaveAttribute("aria-valuenow", "356");
    expect(localStorage.getItem(WIDTH_KEY)).toBe("356");
    fireEvent.keyDown(separator(), { key: "ArrowRight" });
    fireEvent.keyDown(separator(), { key: "ArrowRight" });
    fireEvent.keyDown(separator(), { key: "ArrowRight" });
    expect(separator()).toHaveAttribute("aria-valuenow", "308");
    fireEvent.keyDown(separator(), { key: "ArrowRight" });
    expect(separator()).toHaveAttribute("aria-valuenow", "300");
    fireEvent.keyDown(separator(), { key: "Home" });
    expect(separator()).toHaveAttribute("aria-valuenow", "300");
  });

  it("resizes by dragging, remembering only the final width", () => {
    render(<InspectorPanel />);
    const handle = separator();
    handle.setPointerCapture = vi.fn();
    fireEvent.pointerMove(handle, { clientX: 10 });
    expect(handle).toHaveAttribute("aria-valuenow", "340");
    fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 450 });
    expect(handle).toHaveAttribute("aria-valuenow", "390");
    expect(localStorage.getItem(WIDTH_KEY)).toBeNull();
    fireEvent.pointerUp(handle, { clientX: 400 });
    expect(handle).toHaveAttribute("aria-valuenow", "440");
    expect(localStorage.getItem(WIDTH_KEY)).toBe("440");
    fireEvent.pointerMove(handle, { clientX: 100 });
    expect(handle).toHaveAttribute("aria-valuenow", "440");
  });

  it("stops dragging when the pointer is cancelled", () => {
    render(<InspectorPanel />);
    const handle = separator();
    handle.setPointerCapture = vi.fn();
    fireEvent.pointerDown(handle, { clientX: 500, pointerId: 1 });
    fireEvent.pointerCancel(handle);
    fireEvent.pointerMove(handle, { clientX: 300 });
    expect(handle).toHaveAttribute("aria-valuenow", "340");
  });
});

describe("leaving a panel with unapplied changes", () => {
  const draftPanel = (onClose = vi.fn()) =>
    render(
      <InspectorPanel className="task-inspector">
        <header>
          <button aria-label="Close properties" onClick={onClose}>
            Close
          </button>
        </header>
        <input aria-label="Title" defaultValue="Original" />
        <button>Apply</button>
      </InspectorPanel>,
    );

  it("asks the browser to confirm leaving the page only while a draft is pending", async () => {
    const user = userEvent.setup();
    draftPanel();
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("blocks document shortcuts that would close or replace the document until confirmed", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    draftPanel();
    await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
    const shortcut = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { cancelable: true, bubbles: true, ...init });
      document.body.dispatchEvent(event);
      return event;
    };
    expect(shortcut({ key: "w", ctrlKey: true }).defaultPrevented).toBe(true);
    expect(shortcut({ key: "z", metaKey: true }).defaultPrevented).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(shortcut({ key: "a", ctrlKey: true }).defaultPrevented).toBe(false);
    confirm.mockReturnValue(true);
    expect(shortcut({ key: "n", ctrlKey: true }).defaultPrevented).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(3);
  });

  it("lets a side-panel change proceed only when the draft is discarded", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    draftPanel();
    expect(requestSidePanelChange()).toBe(true);
    await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
    expect(requestSidePanelChange()).toBe(false);
    confirm.mockReturnValue(true);
    expect(requestSidePanelChange()).toBe(true);
    expect(requestSidePanelChange()).toBe(true);
  });

  it("does not intercept a click inside the panel or on a dialog it opened", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <>
        <InspectorPanel className="task-inspector">
          <input aria-label="Title" defaultValue="Original" />
          <button>Apply</button>
          <button>Inside</button>
        </InspectorPanel>
        <div className="modal-backdrop">
          <button>Dialog button</button>
        </div>
      </>,
    );
    await user.type(screen.getByRole("textbox", { name: "Title" }), " draft");
    await user.click(screen.getByRole("button", { name: "Inside" }));
    await user.click(screen.getByRole("button", { name: "Dialog button" }));
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("Escape handling", () => {
  it("does nothing when the panel has no close control", async () => {
    const user = userEvent.setup();
    render(
      <InspectorPanel>
        <header>Properties</header>
      </InspectorPanel>,
    );
    await user.keyboard("{Escape}");
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });

  it("ignores Escape from outside the panel when closeOnOutsideEscape is off", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <>
        <button>Elsewhere</button>
        <InspectorPanel closeOnOutsideEscape={false}>
          <header>
            <button aria-label="Close properties" onClick={onClose}>
              Close
            </button>
          </header>
          <input aria-label="Inside" />
        </InspectorPanel>
      </>,
    );
    screen.getByRole("button", { name: "Elsewhere" }).focus();
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    screen.getByRole("textbox", { name: "Inside" }).focus();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves Escape alone while a keyboard connection is in progress", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <>
        <div data-keyboard-connecting="true" />
        <InspectorPanel>
          <header>
            <button aria-label="Close properties" onClick={onClose}>
              Close
            </button>
          </header>
        </InspectorPanel>
      </>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
  });
});
