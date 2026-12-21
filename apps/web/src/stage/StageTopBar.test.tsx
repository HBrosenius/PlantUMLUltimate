// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StageTopBar, type StageTopBarProps } from "./StageTopBar";

const requestAiEditDialog = vi.hoisted(() => vi.fn());
vi.mock("../features/ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog }));

function props(overrides: Partial<StageTopBarProps> = {}): StageTopBarProps {
  return {
    documents: [
      { id: "a", label: "Alpha.puml", dirty: false },
      { id: "b", label: "Beta.puml", dirty: true },
    ],
    activeId: "a",
    diagramKindLabel: "Gantt",
    onActivate: vi.fn(),
    onOpenPalette: vi.fn(),
    onSave: vi.fn(),
    saving: false,
    dirty: false,
    issueCount: 0,
    onOpenIssues: vi.fn(),
    trueRender: false,
    onTrueRenderChange: vi.fn(),
    recolorAvailable: true,
    onExit: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  requestAiEditDialog.mockClear();
});

describe("StageTopBar", () => {
  it("is a named banner that shows the kind and marks dirty documents in the switcher", () => {
    render(<StageTopBar {...props()} />);
    expect(screen.getByRole("banner", { name: "Stage bar" })).toBeTruthy();
    expect(screen.getByText("Gantt")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Alpha.puml" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Beta.puml ●" })).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "Document" }) as HTMLSelectElement).value).toBe("a");
  });

  it("activates the chosen document", () => {
    const p = props();
    render(<StageTopBar {...p} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Document" }), { target: { value: "b" } });
    expect(p.onActivate).toHaveBeenCalledWith("b");
  });

  it("shows an issues button with singular and plural labels only when there are issues", () => {
    const p = props();
    const { rerender } = render(<StageTopBar {...p} />);
    expect(screen.queryByRole("button", { name: /issue/ })).toBeNull();
    rerender(<StageTopBar {...p} issueCount={1} />);
    fireEvent.click(screen.getByRole("button", { name: "1 issue" }));
    expect(p.onOpenIssues).toHaveBeenCalledTimes(1);
    rerender(<StageTopBar {...p} issueCount={3} />);
    expect(screen.getByRole("button", { name: "3 issues" })).toBeTruthy();
  });

  it("toggles true render and reflects the pressed state", () => {
    const p = props({ trueRender: true });
    render(<StageTopBar {...p} />);
    const button = screen.getByRole("button", { name: "True render" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("title")).toMatch(/exactly as exported/);
    fireEvent.click(button);
    expect(p.onTrueRenderChange).toHaveBeenCalledWith(false);
  });

  it("disables true render when no recolouring would apply and says why", () => {
    const p = props({ recolorAvailable: false });
    render(<StageTopBar {...p} />);
    const button = screen.getByRole("button", { name: "True render" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toMatch(/already shown as exported/);
  });

  it("offers Ask AI only when supported and routes it to the AI edit dialog", () => {
    const p = props();
    const { rerender } = render(<StageTopBar {...p} />);
    expect(screen.queryByRole("button", { name: /Ask AI/ })).toBeNull();
    rerender(<StageTopBar {...p} askAiAvailable />);
    fireEvent.click(screen.getByRole("button", { name: /Ask AI/ }));
    expect(requestAiEditDialog).toHaveBeenCalledTimes(1);
  });

  it("opens the palette, saves and exits", () => {
    const p = props({ dirty: true });
    render(<StageTopBar {...p} />);
    fireEvent.click(screen.getByRole("button", { name: /Ask or do/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save ●" }));
    fireEvent.click(screen.getByRole("button", { name: "Exit Stage" }));
    expect(p.onOpenPalette).toHaveBeenCalled();
    expect(p.onSave).toHaveBeenCalled();
    expect(p.onExit).toHaveBeenCalled();
  });

  it("shows the save states: clean, dirty and saving (disabled)", () => {
    const p = props();
    const { rerender } = render(<StageTopBar {...p} />);
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    rerender(<StageTopBar {...p} dirty />);
    expect(screen.getByRole("button", { name: "Save ●" }).className).toContain("needed");
    rerender(<StageTopBar {...p} dirty saving />);
    expect((screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
