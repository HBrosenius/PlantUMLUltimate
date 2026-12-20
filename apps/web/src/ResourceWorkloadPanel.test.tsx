// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { ResourceWorkloadPanel } from "./ResourceWorkloadPanel";
import { parseGanttCalendar } from "./gantt-calendar";

afterEach(cleanup);

// Alice is double booked (60% + 50%) on several days of the first week; Bob has one task a week later.
const SOURCE = [
  "@startgantt",
  "[A] on {Alice:60%} starts 2026-09-01",
  "[A] lasts 3 days",
  "[B] on {Alice:50%} starts 2026-09-02",
  "[B] lasts 2 days",
  "[C] on {Bob} starts 2026-09-08",
  "[C] lasts 1 day",
  "@endgantt",
].join("\n");
const tasks = parseGantt(SOURCE).document.tasks;
const calendar = parseGanttCalendar(SOURCE);

const setup = (overrides: Partial<Parameters<typeof ResourceWorkloadPanel>[0]> = {}) => {
  const props = {
    tasks,
    calendar,
    capacities: { Alice: 100 } as Record<string, number>,
    onCapacityChange: vi.fn(),
    onRename: vi.fn(),
    onFilter: vi.fn(),
    onTaskSelect: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<ResourceWorkloadPanel {...props} />);
  return props;
};

describe("ResourceWorkloadPanel", () => {
  it("is a named panel listing each person with their peak load and tasks", () => {
    setup();
    expect(screen.getByRole("complementary", { name: "Resource workload" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Resource workload" })).toBeInTheDocument();
    expect(screen.getByText("Peak 110% · 2 tasks")).toBeInTheDocument();
    expect(screen.getByText("Peak 100% · 1 task")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Alice" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bob" })).toBeInTheDocument();
  });

  it("lists over-allocated days for the person above capacity and selects the first task of a day", () => {
    const { onTaskSelect } = setup();
    expect(screen.getByText("4 over-allocations")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /2026-09-02/ }));
    expect(onTaskSelect).toHaveBeenCalledWith("a");
  });

  it("uses a raised capacity to clear the over-allocation", () => {
    setup({ capacities: { Alice: 120 } });
    expect(screen.queryByText(/over-allocation/)).not.toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: "Capacity for Alice" })).toHaveValue(120);
  });

  it("reports capacity edits as numbers and defaults to 100%", () => {
    const { onCapacityChange } = setup();
    fireEvent.change(screen.getByRole("spinbutton", { name: "Capacity for Alice" }), { target: { value: "150" } });
    expect(onCapacityChange).toHaveBeenCalledWith("Alice", 150);
    expect(screen.getByRole("spinbutton", { name: "Capacity for Bob" })).toHaveValue(100);
  });

  it("summarises by week, using the busiest day of each week", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Summary"), { target: { value: "weekly" } });
    expect(screen.getByText("1 over-allocation")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Week of 2026-08-31/ })).toHaveTextContent("110%");
  });

  it("filters to a person and selects their tasks", () => {
    const { onFilter, onTaskSelect } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Bob" }));
    expect(onFilter).toHaveBeenCalledWith("Bob");
    fireEvent.click(screen.getByRole("button", { name: "C" }));
    expect(onTaskSelect).toHaveBeenCalledWith("c");
  });

  it("renames a person through a form that can be saved or cancelled", () => {
    const { onRename } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Rename Bob" }));
    const input = screen.getByRole("textbox", { name: "New name for Bob" });
    expect(input).toHaveValue("Bob");
    expect(input).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "New name for Bob" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rename Bob" }));
    fireEvent.change(screen.getByRole("textbox", { name: "New name for Bob" }), { target: { value: "Robert" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onRename).toHaveBeenCalledWith("Bob", "Robert");
    expect(screen.queryByRole("textbox", { name: /New name for/ })).not.toBeInTheDocument();
  });

  it("offers check-ins for everyone and for one person when reporting is available", () => {
    const onReport = vi.fn();
    setup({ onReport });
    fireEvent.click(screen.getByRole("button", { name: "Create task check-in…" }));
    expect(onReport).toHaveBeenLastCalledWith();
    fireEvent.click(screen.getByRole("button", { name: "Create task check-in for Alice…" }));
    expect(onReport).toHaveBeenLastCalledWith("Alice");
  });

  it("hides reporting when it is not available", () => {
    setup();
    expect(screen.queryByRole("button", { name: /check-in/ })).not.toBeInTheDocument();
  });

  it("closes", () => {
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Close resource workload" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("explains an empty plan and an unassigned plan", () => {
    const { unmount } = render(
      <ResourceWorkloadPanel
        tasks={[]}
        calendar={calendar}
        capacities={{}}
        onCapacityChange={vi.fn()}
        onRename={vi.fn()}
        onFilter={vi.fn()}
        onTaskSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("No tasks in this plan yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open task assignment" })).not.toBeInTheDocument();
    unmount();
    const unassigned = parseGantt("@startgantt\n[A] lasts 2 days\n@endgantt").document.tasks;
    render(
      <ResourceWorkloadPanel
        tasks={unassigned}
        calendar={calendar}
        capacities={{}}
        onCapacityChange={vi.fn()}
        onRename={vi.fn()}
        onFilter={vi.fn()}
        onTaskSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/No people are assigned/)).toBeInTheDocument();
  });

  it("flags tasks that cannot be scheduled for a person but still lists them", () => {
    const undated = parseGantt("@startgantt\n[Loose] on {Cy}\n@endgantt").document.tasks;
    const { onTaskSelect } = {
      onTaskSelect: vi.fn(),
    };
    render(
      <ResourceWorkloadPanel
        tasks={undated}
        calendar={calendar}
        capacities={{}}
        onCapacityChange={vi.fn()}
        onRename={vi.fn()}
        onFilter={vi.fn()}
        onTaskSelect={onTaskSelect}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("1 unscheduled task excluded from workload")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Loose: Task dates cannot be resolved" }));
    expect(onTaskSelect).toHaveBeenCalledWith("loose");
  });
});
