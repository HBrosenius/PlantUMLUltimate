// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import type { GanttDependency, GanttTask } from "@plantuml-studio/diagram-gantt";
import { afterEach, describe, expect, it, vi } from "vitest";

const requestAiEditDialog = vi.hoisted(() => vi.fn());
vi.mock("./features/ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog }));

import { parseGanttCalendar } from "./gantt-calendar";
import { JiraLinkedContext, type JiraLinkedValue } from "./jira-linked-context";
import { TaskInspector } from "./TaskInspector";

afterEach(() => {
  cleanup();
  requestAiEditDialog.mockClear();
});

describe("TaskInspector", () => {
  it("associates task-name validation with its field and only applies valid values", async () => {
    const user = userEvent.setup();
    const source = "@startgantt\n[Build] starts 2026-09-01\n[Build] lasts 2 days\n@endgantt";
    const task = parseGantt(source).document.tasks[0]!;
    const onApply = vi.fn();
    render(
      <TaskInspector
        task={task}
        tasks={[task]}
        predecessorId=""
        dependencyRelation="start-after-end"
        effectiveStart="2026-09-01"
        effectiveEnd="2026-09-02"
        calendar={parseGanttCalendar(source)}
        resourceNames={[]}
        conflicts={[]}
        onApply={onApply}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("complementary", { name: "Task inspector" })).toBeInTheDocument();
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.tab();

    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("Enter a task name.");
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription("Enter a task name.");
    expect(onApply).not.toHaveBeenCalled();

    await user.click(name);
    await user.type(name, "Compile");
    await user.tab();
    expect(screen.queryByText("Enter a task name.")).not.toBeInTheDocument();
    expect(name).toHaveAttribute("aria-invalid", "false");
    expect(onApply).toHaveBeenCalledOnce();
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ label: "Compile" }));
  });

  it("gives the note, duration and duration unit fields their own names", async () => {
    const user = userEvent.setup();
    const source = "@startgantt\n[Build] starts 2026-09-01\n[Build] lasts 2 days\n@endgantt";
    const task = parseGantt(source).document.tasks[0]!;
    render(
      <TaskInspector
        task={task}
        tasks={[task]}
        predecessorId=""
        dependencyRelation="start-after-end"
        effectiveStart="2026-09-01"
        effectiveEnd="2026-09-02"
        calendar={parseGanttCalendar(source)}
        resourceNames={[]}
        conflicts={[]}
        onApply={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("spinbutton", { name: "Duration" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Duration unit" })).toBeInTheDocument();
    const note = screen.getByRole("textbox", { name: "Note" });
    await user.click(screen.getByText("Note", { selector: "span" }));
    expect(note).toHaveFocus();
  });
});

const SOURCE =
  "@startgantt\n[Design] starts 2026-09-01\n[Design] lasts 2 days\n[Build] starts 2026-09-03\n[Build] lasts 3 days\n@endgantt";
const parsed = parseGantt(SOURCE).document.tasks;
const calendar = parseGanttCalendar(SOURCE);

type Props = Partial<Parameters<typeof TaskInspector>[0]>;
const setup = (props: Props = {}, task: GanttTask = parsed[1]!) => {
  const onApply = vi.fn();
  const onDelete = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <TaskInspector
      task={task}
      tasks={parsed}
      predecessorId=""
      dependencyRelation="start-after-end"
      effectiveStart="2026-09-03"
      effectiveEnd="2026-09-05"
      calendar={calendar}
      resourceNames={["Alice", "Bob"]}
      conflicts={[]}
      onApply={onApply}
      onDelete={onDelete}
      onClose={onClose}
      {...props}
    />,
  );
  return { onApply, onDelete, onClose, view };
};
const lastApplied = (onApply: ReturnType<typeof vi.fn>) => onApply.mock.calls.at(-1)![0];

describe("TaskInspector schedule", () => {
  it("shows a calculated end for a duration task and switches to an explicit end date", () => {
    const { onApply } = setup();
    expect(screen.getByLabelText("Start")).toHaveValue("2026-09-03");
    expect(screen.getByLabelText("End")).toHaveAttribute("readonly");
    expect(screen.getByRole("spinbutton", { name: "Duration" })).toHaveValue(3);
    fireEvent.click(screen.getByRole("button", { name: "Switch to end date ⇄" }));
    expect(lastApplied(onApply)).toMatchObject({ scheduleMode: "end", endDate: expect.stringMatching(/^2026-09-/) });
    expect(screen.getByRole("button", { name: "Switch to duration ⇄" })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "Duration" })).toHaveAttribute("readonly");
    expect(screen.getByRole("combobox", { name: "Duration unit" })).toBeDisabled();
  });

  it("switches an explicit-end task back to a duration counted from its start to its end, inclusive", () => {
    const withEnd = { ...parsed[1]!, end: { value: "2026-09-07" } } as unknown as GanttTask;
    const { onApply } = setup({}, withEnd);
    expect(screen.getByText(/Explicit end date stored in source/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch to duration ⇄" }));
    expect(lastApplied(onApply)).toMatchObject({ scheduleMode: "duration", durationUnit: "day", duration: "5" });
  });

  it("applies a changed duration and unit, and rejects a non-integer duration", () => {
    const { onApply } = setup();
    const duration = screen.getByRole("spinbutton", { name: "Duration" });
    fireEvent.change(duration, { target: { value: "5" } });
    fireEvent.blur(duration);
    expect(lastApplied(onApply)).toMatchObject({ duration: "5" });
    fireEvent.change(screen.getByRole("combobox", { name: "Duration unit" }), { target: { value: "week" } });
    expect(lastApplied(onApply)).toMatchObject({ duration: "5", durationUnit: "week" });
    const calls = onApply.mock.calls.length;
    fireEvent.change(duration, { target: { value: "1.5" } });
    fireEvent.blur(duration);
    expect(onApply).toHaveBeenCalledTimes(calls);
    expect(screen.getByText(/Some changes cannot be applied/)).toBeInTheDocument();
  });

  it("applies a start date and completion on blur, and refuses completion above 100", () => {
    const { onApply } = setup();
    const start = screen.getByLabelText("Start");
    fireEvent.change(start, { target: { value: "2026-09-10" } });
    fireEvent.blur(start);
    expect(lastApplied(onApply)).toMatchObject({ startDate: "2026-09-10" });
    const progress = screen.getByLabelText("Progress (%)");
    fireEvent.change(progress, { target: { value: "40" } });
    fireEvent.blur(progress);
    expect(lastApplied(onApply)).toMatchObject({ completion: "40" });
    const calls = onApply.mock.calls.length;
    fireEvent.change(progress, { target: { value: "140" } });
    fireEvent.blur(progress);
    expect(onApply).toHaveBeenCalledTimes(calls);
  });

  it("explains a start calculated from a dependency", () => {
    setup({ predecessorId: "Design" });
    expect(screen.getByText(/Calculated from dependency/)).toBeInTheDocument();
  });

  it("explains an end calculated from a linked task", () => {
    setup({ dependencyRelation: "end-after-end" });
    expect(screen.getByText(/End date calculated from the linked task/)).toBeInTheDocument();
    expect(screen.getByLabelText("End")).toHaveValue("2026-09-05");
  });
});

describe("TaskInspector dependencies and appearance", () => {
  it("lists every other task as a linked task and applies a dependency choice at once", () => {
    const { onApply } = setup();
    const linked = screen.getByRole("combobox", { name: "Linked task" });
    expect([...(linked as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["No dependency", "Design"]);
    fireEvent.change(linked, { target: { value: parsed[0]!.id } });
    expect(lastApplied(onApply)).toMatchObject({ predecessorId: parsed[0]!.id });
  });

  it("applies a relationship change only when a task is linked", () => {
    const { onApply } = setup();
    fireEvent.change(screen.getByRole("combobox", { name: "Relationship" }), {
      target: { value: "start-after-start" },
    });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox", { name: "Linked task" }), { target: { value: parsed[0]!.id } });
    fireEvent.change(screen.getByRole("combobox", { name: "Relationship" }), { target: { value: "end-after-end" } });
    expect(lastApplied(onApply)).toMatchObject({
      predecessorId: parsed[0]!.id,
      dependencyRelation: "end-after-end" satisfies GanttDependency["relation"],
    });
  });

  it("adds, edits and removes pauses", () => {
    const { onApply } = setup();
    fireEvent.click(screen.getByRole("button", { name: "+ Add pause" }));
    const pause = screen.getByLabelText("Pause date or weekday");
    fireEvent.change(pause, { target: { value: "monday" } });
    fireEvent.blur(pause);
    expect(lastApplied(onApply).pauses).toEqual([expect.objectContaining({ value: "monday" })]);
    fireEvent.click(screen.getByRole("button", { name: "Remove pause" }));
    expect(lastApplied(onApply).pauses).toEqual([]);
  });

  it("adds, edits and removes links", () => {
    const { onApply } = setup();
    fireEvent.click(screen.getByRole("button", { name: "+ Add link" }));
    const url = screen.getByLabelText("Link URL");
    fireEvent.change(url, { target: { value: "https://example.com" } });
    fireEvent.blur(url);
    const label = screen.getByLabelText("Link label");
    fireEvent.change(label, { target: { value: "Docs" } });
    fireEvent.blur(label);
    expect(lastApplied(onApply).links).toEqual([
      expect.objectContaining({ url: "https://example.com", label: "Docs" }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Remove link" }));
    expect(lastApplied(onApply).links).toEqual([]);
  });

  it("sets colour, same-row task and note, and removes the note", () => {
    const { onApply } = setup();
    const color = screen.getByLabelText("Color");
    fireEvent.change(color, { target: { value: "Red" } });
    fireEvent.blur(color);
    expect(lastApplied(onApply)).toMatchObject({ color: "Red" });
    fireEvent.change(screen.getByLabelText("Display on same row as"), { target: { value: parsed[0]!.id } });
    expect(lastApplied(onApply)).toMatchObject({ sameRowTaskId: parsed[0]!.id });
    const note = screen.getByRole("textbox", { name: "Note" });
    fireEvent.change(note, { target: { value: "heads up" } });
    fireEvent.blur(note);
    expect(lastApplied(onApply)).toMatchObject({ note: "heads up" });
    fireEvent.click(screen.getByRole("button", { name: "Remove note" }));
    expect(lastApplied(onApply)).toMatchObject({ note: "" });
    expect(screen.getByRole("button", { name: "Remove note" })).toBeDisabled();
  });

  it("opens the appearance section and focuses an existing note on request", () => {
    const withNote = { ...parsed[1]!, notes: [{ text: "existing" }] } as unknown as GanttTask;
    setup({ focusNote: true }, withNote);
    expect(screen.getByRole("textbox", { name: "Note" })).toHaveFocus();
  });
});

describe("TaskInspector resources", () => {
  it("adds a person, validates the allocation, and removes them", () => {
    const { onApply } = setup();
    fireEvent.click(screen.getByRole("button", { name: "+ Add person" }));
    const name = screen.getByLabelText("Person name");
    fireEvent.change(name, { target: { value: "Alice" } });
    fireEvent.blur(name);
    expect(lastApplied(onApply).resources).toEqual([expect.objectContaining({ name: "Alice", allocation: "100" })]);
    const allocation = screen.getByLabelText("Allocation for Alice");
    const calls = onApply.mock.calls.length;
    fireEvent.change(allocation, { target: { value: "150" } });
    fireEvent.blur(allocation);
    expect(onApply).toHaveBeenCalledTimes(calls);
    fireEvent.change(allocation, { target: { value: "50" } });
    fireEvent.blur(allocation);
    expect(lastApplied(onApply).resources[0]).toMatchObject({ allocation: "50" });
    fireEvent.click(screen.getByRole("button", { name: "Remove Alice" }));
    expect(lastApplied(onApply).resources).toEqual([]);
  });

  it("does not apply an unnamed person", () => {
    const { onApply } = setup();
    fireEvent.click(screen.getByRole("button", { name: "+ Add person" }));
    fireEvent.blur(screen.getByLabelText("Person name"));
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText(/Some changes cannot be applied/)).toBeInTheDocument();
  });

  it("shows resource conflicts", () => {
    setup({ conflicts: ["Alice", "Bob"] });
    expect(screen.getByText("⚠ Overlaps: Alice, Bob")).toBeInTheDocument();
  });
});

describe("TaskInspector Jira, WBS and actions", () => {
  it("offers to link a Jira issue, using the context to open the dialog", () => {
    const openLinkDialog = vi.fn();
    const value: JiraLinkedValue = {
      details: new Map(),
      syncedAt: undefined,
      refreshing: false,
      refresh: vi.fn(),
      openConnect: vi.fn(),
      openLinkDialog,
    };
    render(
      <JiraLinkedContext.Provider value={value}>
        <TaskInspector
          task={parsed[1]!}
          tasks={parsed}
          predecessorId=""
          dependencyRelation="start-after-end"
          effectiveStart="2026-09-03"
          effectiveEnd="2026-09-05"
          calendar={calendar}
          resourceNames={[]}
          conflicts={[]}
          onApply={vi.fn()}
          onDelete={vi.fn()}
          onClose={vi.fn()}
        />
      </JiraLinkedContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Link Jira issue…" }));
    expect(openLinkDialog).toHaveBeenCalledWith(parsed[1]!.id);
  });

  it("shows Jira sync status instead of the link button", () => {
    setup({ jiraStatus: { issueKey: "PROJ-1", fields: [] } });
    expect(screen.getByText("Synchronized with Jira")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Jira issue/ })).not.toBeInTheDocument();
    cleanup();
    setup({ jiraStatus: { issueKey: "PROJ-1", fields: ["start", "end"] } });
    expect(screen.getByText("Local changes: start, end")).toBeInTheDocument();
  });

  it("links and opens WBS nodes", () => {
    const onLinkWbsNode = vi.fn();
    const onOpenLinkedWbs = vi.fn();
    setup({
      wbsTargets: [{ key: "n1", label: "Node 1" }],
      linkedWbsLabel: "Node 1",
      linkedWbsAlias: "gone",
      wbsLinkStatus: "Linked.",
      onLinkWbsNode,
      onOpenLinkedWbs,
    });
    expect(screen.getByRole("region", { name: "WBS connection" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Missing node: gone" })).toBeDisabled();
    fireEvent.change(screen.getByRole("combobox", { name: /Linked WBS node/ }), { target: { value: "n1" } });
    expect(onLinkWbsNode).toHaveBeenCalledWith("n1");
    fireEvent.click(screen.getByRole("button", { name: "Open linked WBS node: Node 1" }));
    expect(onOpenLinkedWbs).toHaveBeenCalledOnce();
    expect(screen.getByText(/Linked\. Names sync with WBS/)).toBeInTheDocument();
  });

  it("asks AI, closes and deletes", () => {
    const { onDelete, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ask AI to change this task…" }));
    expect(requestAiEditDialog).toHaveBeenCalledWith(parsed[1]!.sourceRange);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
