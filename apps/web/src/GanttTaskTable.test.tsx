// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { GanttTaskTable } from "./GanttTaskTable";
import { type TaskRowDraft, taskRowValue } from "./gantt-task-table";
afterEach(cleanup);
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
const source = "@startgantt\n[Build] lasts 3 days\n[Ship] lasts 1 day\n@endgantt";
const tasks = parseGantt(source).document.tasks;
it("stages a row, validates values, applies explicitly and cancels without committing", () => {
  const apply = vi.fn(() => undefined);
  function Host() {
    const [draft, setDraft] = useState<TaskRowDraft[]>([]);
    return (
      <GanttTaskTable
        tasks={tasks}
        source={source}
        selectedTaskId={undefined}
        readOnly={false}
        drafts={draft}
        onDraftChange={setDraft}
        onSelect={() => true}
        onDetails={vi.fn()}
        onApply={apply}
      />
    );
  }
  render(<Host />);
  fireEvent.change(screen.getAllByRole("textbox", { name: "Progress (%)" })[0]!, { target: { value: "150" } });
  expect((screen.getByRole("button", { name: "Apply changes" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getAllByRole("alert")[0]!.textContent).toContain("Progress");
  fireEvent.change(screen.getAllByRole("textbox", { name: "Progress (%)" })[0]!, { target: { value: "50" } });
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  expect(apply).toHaveBeenCalledOnce();
  fireEvent.change(screen.getAllByRole("textbox", { name: "Duration" })[1]!, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(apply).toHaveBeenCalledOnce();
});
it("disables read-only editing and explains stale draft recovery", () => {
  const draft = { taskId: "build", source, value: taskRowValue(tasks[0]!) };
  const props = {
    tasks,
    selectedTaskId: "build",
    onDraftChange: vi.fn(),
    onSelect: () => true,
    onDetails: vi.fn(),
    onApply: vi.fn(() => undefined),
  };
  const view = render(<GanttTaskTable {...props} source={source} readOnly drafts={[]} />);
  expect((screen.getAllByRole("textbox", { name: "Task name" })[0]! as HTMLButtonElement).disabled).toBe(true);
  view.rerender(<GanttTaskTable {...props} source={source + "\n"} readOnly={false} drafts={[draft]} />);
  expect(screen.getAllByRole("alert")[0]!.textContent).toContain("source changed");
  fireEvent.click(screen.getByRole("button", { name: "Reload staged rows from source" }));
  expect(props.onDraftChange).toHaveBeenCalledWith([expect.objectContaining({ source: source + "\n" })]);
});
it("bounds initial row rendering and reveals a chart-selected row beyond the first page", () => {
  const large = Array.from({ length: 250 }, (_, i) => ({ ...tasks[0]!, id: `task-${i}`, label: `Task ${i}` }));
  const props = {
    tasks: large,
    source,
    readOnly: false,
    drafts: [],
    onDraftChange: vi.fn(),
    onSelect: () => true,
    onDetails: vi.fn(),
    onApply: vi.fn(() => undefined),
  };
  const view = render(<GanttTaskTable {...props} selectedTaskId={undefined} />);
  // Count mounted rows directly; global role queries compute visibility for every control.
  expect(view.container.querySelectorAll("tr[data-task-row]")).toHaveLength(100);
  view.rerender(<GanttTaskTable {...props} selectedTaskId="task-249" />);
  expect(view.container.querySelectorAll("tr[data-task-row]")).toHaveLength(250);
  const selected = view.container.querySelector('tr[data-task-row="task-249"]')!;
  expect(selected.getAttribute("aria-selected")).toBe("true");
  expect((within(selected as HTMLElement).getByRole("textbox", { name: "Task name" }) as HTMLInputElement).value).toBe(
    "Task 249",
  );
});

it("keeps multiple row drafts, marks errors and applies the full batch once", () => {
  const apply = vi.fn(() => undefined);
  function Host() {
    const [drafts, setDrafts] = useState<TaskRowDraft[]>([]);
    return (
      <GanttTaskTable
        tasks={tasks}
        source={source}
        selectedTaskId={undefined}
        readOnly={false}
        drafts={drafts}
        onDraftChange={setDrafts}
        onSelect={() => true}
        onDetails={vi.fn()}
        onApply={apply}
      />
    );
  }
  render(<Host />);
  fireEvent.change(screen.getAllByRole("textbox", { name: "Progress (%)" })[0]!, { target: { value: "40" } });
  const progress = screen.getAllByRole("textbox", { name: "Progress (%)" });
  expect((progress[0] as HTMLInputElement).value).toBe("40");
  fireEvent.change(progress[1]!, { target: { value: "150" } });
  expect((screen.getByRole("button", { name: "Apply changes" }) as HTMLButtonElement).disabled).toBe(true);
  expect(progress[1]!.getAttribute("aria-invalid")).toBe("true");
  expect(apply).not.toHaveBeenCalled();
  fireEvent.change(progress[1]!, { target: { value: "50" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  expect(apply).toHaveBeenCalledOnce();
  expect(apply.mock.calls[0]).toEqual([
    [
      expect.objectContaining({ taskId: "build", value: expect.objectContaining({ completion: "40" }) }),
      expect.objectContaining({ taskId: "ship", value: expect.objectContaining({ completion: "50" }) }),
    ],
  ]);
});

it("shows editable fields immediately and stages only changes, not focus", () => {
  const change = vi.fn();
  const select = vi.fn(() => true);
  render(
    <GanttTaskTable
      tasks={tasks}
      source={source}
      selectedTaskId={undefined}
      readOnly={false}
      drafts={[]}
      onDraftChange={change}
      onSelect={select}
      onDetails={vi.fn()}
      onApply={() => undefined}
    />,
  );
  expect(screen.queryByRole("button", { name: "Edit Build" })).toBeNull();
  const name = screen.getAllByRole("textbox", { name: "Task name" })[0]!;
  fireEvent.focus(name);
  expect(select).toHaveBeenCalledWith("build");
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(screen.getAllByRole("textbox", { name: "Duration" })[0]!, { target: { value: "5" } });
  expect(change).toHaveBeenCalledWith([
    expect.objectContaining({
      taskId: "build",
      value: expect.objectContaining({ duration: "5" }),
    }),
  ]);
});

type TableProps = Parameters<typeof GanttTaskTable>[0];
function Host(props: Partial<TableProps> & { initial?: TaskRowDraft[] }) {
  const [drafts, setDrafts] = useState<TaskRowDraft[]>(props.initial ?? []);
  return (
    <GanttTaskTable
      tasks={tasks}
      source={source}
      selectedTaskId={undefined}
      readOnly={false}
      onSelect={() => true}
      onDetails={vi.fn()}
      onApply={() => undefined}
      {...props}
      drafts={drafts}
      onDraftChange={(next) => {
        setDrafts(next);
        props.onDraftChange?.(next);
      }}
    />
  );
}

it("shows rows that cannot be edited as selectable buttons with arrow-key navigation", () => {
  const rows = [
    { ...tasks[0]!, label: "Kickoff", milestone: true },
    { ...tasks[1]!, id: "plain", label: "Imported", declarations: [], resources: [{ value: "Ann", allocation: 50 }] },
    { ...tasks[1]!, id: "last", label: "Last", declarations: [], completion: { value: 30 } },
  ] as unknown as typeof tasks;
  const onSelect = vi.fn(() => true);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(() => 0);
  render(<Host tasks={rows} onSelect={onSelect} />);
  expect(screen.getByRole("button", { name: "Select task Kickoff" })).toHaveTextContent("Kickoff (milestone)");
  expect(screen.getByText("Ann (50%)")).toBeTruthy();
  expect(screen.getByText("30%")).toBeTruthy();
  const first = screen.getByRole("button", { name: "Select task Kickoff" });
  fireEvent.click(first);
  expect(onSelect).toHaveBeenLastCalledWith(rows[0]!.id);
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(onSelect).toHaveBeenLastCalledWith("plain");
  fireEvent.keyDown(first, { key: "ArrowUp" });
  expect(onSelect).toHaveBeenLastCalledWith(rows[0]!.id);
  fireEvent.keyDown(first, { key: "End" });
  expect(onSelect).toHaveBeenLastCalledWith("last");
  fireEvent.keyDown(first, { key: "Home" });
  expect(onSelect).toHaveBeenLastCalledWith(rows[0]!.id);
  const calls = onSelect.mock.calls.length;
  fireEvent.keyDown(first, { key: "a" });
  expect(onSelect).toHaveBeenCalledTimes(calls);
  vi.restoreAllMocks();
});

it("selects a row when focus enters it, but only if it is not already selected", () => {
  const onSelect = vi.fn(() => true);
  render(<Host onSelect={onSelect} selectedTaskId={tasks[1]!.id} />);
  const [buildName, shipName] = screen.getAllByRole("textbox", { name: "Task name" });
  fireEvent.focus(shipName!);
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.focus(buildName!);
  expect(onSelect).toHaveBeenCalledWith(tasks[0]!.id);
});

it("renames, changes the duration unit and discards one row with Escape or its button", () => {
  const onDraftChange = vi.fn();
  render(<Host onDraftChange={onDraftChange} />);
  const name = screen.getAllByRole("textbox", { name: "Task name" })[0]!;
  fireEvent.change(name, { target: { value: "Compile" } });
  expect(screen.getByText("1 staged task. Apply changes together as one Undo step.")).toBeTruthy();
  fireEvent.change(screen.getAllByRole("combobox", { name: "Duration unit" })[0]!, { target: { value: "week" } });
  fireEvent.click(screen.getByRole("button", { name: "Discard Build edits" }));
  expect(onDraftChange).toHaveBeenLastCalledWith([]);
  fireEvent.change(name, { target: { value: "Again" } });
  fireEvent.keyDown(name, { key: "Escape" });
  expect(onDraftChange).toHaveBeenLastCalledWith([]);
  expect(screen.queryByRole("button", { name: "Apply changes" })).toBeNull();
});

it("drops a draft that matches the source again", () => {
  const onDraftChange = vi.fn();
  render(<Host onDraftChange={onDraftChange} />);
  const progress = screen.getAllByRole("textbox", { name: "Progress (%)" })[0]!;
  fireEvent.change(progress, { target: { value: "20" } });
  fireEvent.change(progress, { target: { value: "" } });
  expect(onDraftChange).toHaveBeenLastCalledWith([]);
});

it("applies with Ctrl+Enter in a field and surfaces a refusal from the host", () => {
  const onApply = vi.fn(() => "Could not write");
  render(<Host onApply={onApply} />);
  const progress = screen.getAllByRole("textbox", { name: "Progress (%)" })[0]!;
  fireEvent.change(progress, { target: { value: "40" } });
  fireEvent.keyDown(progress, { key: "Enter", ctrlKey: true });
  expect(onApply).toHaveBeenCalledOnce();
  expect(screen.getByText("Could not write")).toBeTruthy();
  fireEvent.keyDown(progress, { key: "Enter" });
  expect(onApply).toHaveBeenCalledOnce();
});

it("edits, adds and removes resource assignments", () => {
  const onApply = vi.fn(() => undefined);
  render(<Host onApply={onApply} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Add resource" })[0]!);
  fireEvent.change(screen.getByRole("combobox", { name: "Resource 1 name" }), { target: { value: "Ann" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Resource 1 allocation (%)" }), { target: { value: "50" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  expect(onApply).toHaveBeenCalledWith([
    expect.objectContaining({
      taskId: tasks[0]!.id,
      value: expect.objectContaining({ resources: [{ name: "Ann", allocation: "50" }] }),
    }),
  ]);
  fireEvent.click(screen.getAllByRole("button", { name: "Add resource" })[0]!);
  fireEvent.click(screen.getByRole("button", { name: "Remove resource 1" }));
  expect(screen.queryByRole("combobox", { name: "Resource 1 name" })).toBeNull();
});

it("lists known resource names for completion", () => {
  const withResources = tasks.map((task, i) => ({
    ...task,
    resources: [{ value: i ? "Zed" : "Amy" }],
  })) as unknown as typeof tasks;
  const view = render(<Host tasks={withResources} />);
  const options = [...view.container.querySelectorAll("datalist option")].map((o) => o.getAttribute("value"));
  expect(options).toEqual(["Amy", "Zed"]);
});

it("announces view-only mode and shows an empty state", () => {
  render(<Host readOnly tasks={[]} />);
  expect(screen.getByRole("status")).toHaveTextContent("Viewing only");
  expect(screen.getByText("No tasks yet. Use Add → Task to create one.")).toBeTruthy();
});

it("pages through a long list with Show more", () => {
  const large = Array.from({ length: 150 }, (_, i) => ({ ...tasks[0]!, id: `task-${i}`, label: `Task ${i}` }));
  const view = render(<Host tasks={large} />);
  fireEvent.click(screen.getByRole("button", { name: "Show more tasks (100 of 150)" }));
  expect(view.container.querySelectorAll("tr[data-task-row]")).toHaveLength(150);
});

it("opens details for a task and warns when staged rows predate a source change", () => {
  const onDetails = vi.fn();
  const stale = [{ taskId: tasks[0]!.id, source: "old", value: taskRowValue(tasks[0]!) }];
  render(<Host tasks={tasks} onDetails={onDetails} initial={stale} />);
  fireEvent.click(screen.getByRole("button", { name: "Details Build" }));
  expect(onDetails).toHaveBeenCalledWith(tasks[0]!.id);
  expect(screen.getByText(/Diagram source changed/)).toBeTruthy();
});

it("does not apply when the draft is invalid or the table is read-only", () => {
  const onApply = vi.fn(() => undefined);
  const { unmount } = render(<Host onApply={onApply} />);
  const duration = screen.getAllByRole("textbox", { name: "Duration" })[0]!;
  fireEvent.change(duration, { target: { value: "abc" } });
  fireEvent.keyDown(duration, { key: "Enter", metaKey: true });
  expect(onApply).not.toHaveBeenCalled();
  expect(screen.getByText(/Correct the marked task rows/)).toBeTruthy();
  unmount();
  render(
    <Host
      onApply={onApply}
      readOnly
      initial={[{ taskId: tasks[0]!.id, source, value: { ...taskRowValue(tasks[0]!), completion: "10" } }]}
    />,
  );
  expect((screen.getByRole("button", { name: "Apply changes" }) as HTMLButtonElement).disabled).toBe(true);
});
