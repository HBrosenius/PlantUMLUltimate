// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Ribbon, RibbonGroup, WorkspaceNavigation } from "./Ribbon";
import { AddDependencyDialog } from "./AddDependencyDialog";
import { parseGantt } from "@plantuml-studio/diagram-gantt";

afterEach(cleanup);
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

it("changes categories without invoking workspace commands, and supports keyboard navigation and collapse", () => {
  const run = vi.fn();
  const view = render(
    <Ribbon
      file={<button>File</button>}
      utilities={<button>Save</button>}
      identity="Plan.puml"
      history={<button>Undo</button>}
      panels={{
        Edit: <button onClick={run}>Format</button>,
        Insert: <button>Task</button>,
        Plan: <button>Calendar</button>,
        View: <button>Outline</button>,
      }}
    />,
  );
  expect(view.getByRole("tab", { name: "Insert" }).getAttribute("aria-selected")).toBe("true");
  const edit = view.getByRole("tab", { name: "Edit" });
  fireEvent.click(edit);
  expect(run).not.toHaveBeenCalled();
  expect(view.getByRole("button", { name: "Format" })).toBeTruthy();
  edit.focus();
  fireEvent.keyDown(edit, { key: "End" });
  expect(document.activeElement).toBe(view.getByRole("tab", { name: "View" }));
  expect(view.getByRole("tab", { name: "View" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(view.getByRole("button", { name: "Collapse ribbon" }));
  expect(view.queryByRole("tabpanel")).toBeNull();
  expect(view.getByRole("button", { name: "Save" })).toBeTruthy();
  fireEvent.click(view.getByRole("tab", { name: "Plan" }));
  expect(view.getByRole("button", { name: "Calendar" })).toBeTruthy();
});

const tasks = parseGantt("@startgantt\n[A] lasts 2 days\n[B] lasts 3 days\n@endgantt").document.tasks;
it("creates a dependency without selection and restores focus when closed", () => {
  const add = vi.fn(() => true);
  const close = vi.fn();
  const opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  const view = render(
    <AddDependencyDialog tasks={tasks} selectedTaskId={undefined} readOnly={false} onAdd={add} onClose={close} />,
  );
  fireEvent.click(view.getByRole("button", { name: "Add dependency" }));
  expect(add).toHaveBeenCalledWith(tasks[0]!.id, tasks[1]!.id, "end", "start");
  expect(close).toHaveBeenCalledOnce();
  act(() => view.unmount());
  expect(document.activeElement).toBe(opener);
  opener.remove();
});

it("rejects self-links, handles failed operations, and enforces read-only changes", () => {
  const add = vi.fn(() => false);
  const close = vi.fn();
  const view = render(
    <AddDependencyDialog tasks={tasks} selectedTaskId={tasks[1]!.id} readOnly={false} onAdd={add} onClose={close} />,
  );
  expect((view.getByLabelText("Predecessor") as HTMLSelectElement).value).toBe(tasks[1]!.id);
  fireEvent.change(view.getByLabelText("Successor"), { target: { value: tasks[1]!.id } });
  expect((view.getByRole("button", { name: "Add dependency" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(view.getByLabelText("Successor"), { target: { value: tasks[0]!.id } });
  fireEvent.click(view.getByRole("button", { name: "Add dependency" }));
  expect(view.getByRole("alert").textContent).toContain("could not be added");
  expect(close).not.toHaveBeenCalled();
  add.mockClear();
  view.rerender(<AddDependencyDialog tasks={tasks} selectedTaskId={undefined} readOnly onAdd={add} onClose={close} />);
  fireEvent.submit(view.getByRole("button", { name: "Add dependency" }).closest("form")!);
  expect(add).not.toHaveBeenCalled();
});

/** A matchMedia whose answers and change events the test controls, by query. */
function stubMedia(matches: Record<string, boolean>) {
  const listeners = new Map<string, Set<() => void>>();
  const state = { ...matches };
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return state[query] ?? false;
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => {
      if (!listeners.has(query)) listeners.set(query, new Set());
      listeners.get(query)!.add(listener);
    },
    removeEventListener: (_: string, listener: () => void) => listeners.get(query)?.delete(listener),
  }));
  return {
    set(query: string, value: boolean) {
      state[query] = value;
      act(() => listeners.get(query)?.forEach((listener) => listener()));
    },
  };
}

const ribbon = () => (
  <Ribbon
    file={<button>File</button>}
    utilities={<button>Save</button>}
    identity="Plan.puml"
    history={<button>Undo</button>}
    panels={{
      Edit: <button>Format</button>,
      Insert: <button>Task</button>,
      Plan: <button>Calendar</button>,
      View: <button>Outline</button>,
    }}
  />
);

describe("Ribbon", () => {
  it("starts on Insert, names the tab panel after the selected category and shows only that panel's commands", () => {
    render(ribbon());
    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(screen.getByRole("tab", { name: "Insert" }).id);
    expect(screen.getByRole("button", { name: "Task" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Format" })).toBeNull();
    expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
    expect(screen.getByText("Plan.puml")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Edit" }).tabIndex).toBe(-1);
    expect(screen.getByRole("tab", { name: "Insert" }).tabIndex).toBe(0);
  });

  it("wraps around the tabs with the arrow keys and jumps with Home", () => {
    render(ribbon());
    const insert = screen.getByRole("tab", { name: "Insert" });
    insert.focus();
    fireEvent.keyDown(insert, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Plan" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Edit" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "View" }));
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Edit" }).getAttribute("aria-selected")).toBe("true");
    const other = fireEvent.keyDown(document.activeElement!, { key: "x" });
    expect(other).toBe(true);
  });

  it("starts collapsed on a tablet, expands when a category is chosen, and collapses again", () => {
    stubMedia({ "(max-width: 850px)": true });
    render(ribbon());
    expect(screen.queryByRole("tabpanel")).toBeNull();
    const toggle = screen.getByRole("button", { name: "Expand ribbon" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByRole("tab", { name: "Edit" }));
    expect(screen.getByRole("tabpanel")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Collapse ribbon" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Collapse ribbon" }));
    expect(screen.queryByRole("tabpanel")).toBeNull();
  });

  it("starts expanded without matchMedia", () => {
    vi.stubGlobal("matchMedia", undefined);
    render(ribbon());
    expect(screen.getByRole("tabpanel")).toBeTruthy();
  });

  it("focuses the button a click lands on, because WebKit does not", () => {
    render(ribbon());
    const save = screen.getByRole("button", { name: "Save" });
    expect(document.activeElement).not.toBe(save);
    fireEvent.click(save);
    expect(document.activeElement).toBe(save);
  });

  it("says when it runs against a local server, with a link to production", () => {
    render(ribbon());
    const note = screen.getByRole("note", { name: "App environment" });
    expect(note.textContent).toContain("Local development");
    const link = screen.getByRole("link", { name: /Open production app/ }) as HTMLAnchorElement;
    expect(link.href).toBe("https://plantuml.brosenius.se/");
    expect(link.rel).toContain("noopener");
  });
});

describe("RibbonGroup", () => {
  it("shows its commands in a named group, open, on a wide screen", () => {
    stubMedia({});
    render(
      <RibbonGroup label="Tasks">
        <button>Add task</button>
      </RibbonGroup>,
    );
    expect(screen.getByRole("group", { name: "Tasks" })).toBeTruthy();
    expect(screen.getByText("Tasks").closest("details")!.open).toBe(true);
  });

  it("becomes a closed dropdown when compact, opens on toggle, and closes on Escape with focus on its summary", () => {
    stubMedia({ "(max-width: 1100px)": true });
    render(
      <RibbonGroup label="Tasks">
        <button>Add task</button>
      </RibbonGroup>,
    );
    const details = screen.getByText("Tasks").closest("details")!;
    expect(details.open).toBe(false);
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);
    fireEvent.keyDown(screen.getByRole("button", { name: "Add task" }), { key: "Escape" });
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(screen.getByText("Tasks"));
  });

  it("closes a compact dropdown on a press outside, but not inside it or inside a dialog", () => {
    stubMedia({ "(max-width: 1100px)": true });
    render(
      <>
        <RibbonGroup label="Tasks">
          <button>Add task</button>
        </RibbonGroup>
        <div role="dialog" aria-label="Open dialog">
          <button>In dialog</button>
        </div>
      </>,
    );
    const details = screen.getByText("Tasks").closest("details")!;
    const open = () => {
      details.open = true;
      fireEvent(details, new Event("toggle"));
    };
    open();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Add task" }));
    expect(details.open).toBe(true);
    fireEvent.pointerDown(screen.getByRole("button", { name: "In dialog" }));
    expect(details.open).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(details.open).toBe(false);
  });

  it("reacts when the screen size crosses the compact breakpoint, closing the dropdown", () => {
    const media = stubMedia({ "(max-width: 1100px)": false });
    render(
      <RibbonGroup label="Tasks">
        <button>Add task</button>
      </RibbonGroup>,
    );
    const details = screen.getByText("Tasks").closest("details")!;
    expect(details.open).toBe(true);
    media.set("(max-width: 1100px)", true);
    expect(details.open).toBe(false);
    media.set("(max-width: 1100px)", false);
    expect(details.open).toBe(true);
  });

  it("ignores Escape when not compact", () => {
    stubMedia({});
    render(
      <RibbonGroup label="Tasks">
        <button>Add task</button>
      </RibbonGroup>,
    );
    expect(fireEvent.keyDown(screen.getByRole("button", { name: "Add task" }), { key: "Escape" })).toBe(true);
    expect(screen.getByText("Tasks").closest("details")!.open).toBe(true);
  });
});

describe("WorkspaceNavigation", () => {
  it("places documents, a named views toolbar and a hint", () => {
    render(<WorkspaceNavigation documents={<div>Tabs</div>} views={<button>Split</button>} hint={<span>Tip</span>} />);
    expect(screen.getByText("Tabs")).toBeTruthy();
    const views = screen.getByRole("region", { name: "Workspace views" });
    expect(views.textContent).toContain("Split");
    expect(views.textContent).toContain("Tip");
  });
});
