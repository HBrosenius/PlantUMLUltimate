// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiagramOutlineDialog } from "./DiagramOutlineDialog";
import { buildDiagramOutlineEntries } from "./diagram-outline";
import type { SemanticSymbolOccurrence } from "./semantic-symbol-provider";

afterEach(cleanup);

const source = "@startgantt\n[Build] lasts 3 days\n[Release] happens at [Build]'s end\n@endgantt";
const occurrences = [
  { kind: "task", key: "build", value: "Build", role: "declaration", range: { from: 12, to: 19 } },
  { kind: "task", key: "release", value: "Release", role: "declaration", range: { from: 33, to: 42 } },
  { kind: "task", key: "build", value: "Build", role: "reference", range: { from: 55, to: 62 } },
] as SemanticSymbolOccurrence[];

describe("DiagramOutlineDialog", () => {
  it("deduplicates references and keeps source order and line numbers", () => {
    expect(buildDiagramOutlineEntries(source, occurrences).map(({ label, line }) => ({ label, line }))).toEqual([
      { label: "Build", line: 2 },
      { label: "Release", line: 3 },
    ]);
  });

  it("leaves C4 and state elements to their own outline builders so nothing is listed twice", () => {
    const c4 = [
      { kind: "c4-element", key: "user", value: "user", role: "declaration", range: { from: 20, to: 24 } },
      { kind: "state", key: "idle", value: "Idle", role: "declaration", range: { from: 30, to: 34 } },
    ] as SemanticSymbolOccurrence[];
    expect(buildDiagramOutlineEntries("@startuml\n", c4, "c4")).toEqual([]);
    const all = [...occurrences, ...c4];
    const entries = buildDiagramOutlineEntries(source, all, "gantt");
    expect(entries.map((entry) => entry.label)).toEqual(["Build", "Release"]);
  });

  it("searches elements and selects their declaration", () => {
    const onSelect = vi.fn();
    const entries = buildDiagramOutlineEntries(source, occurrences, "gantt");
    render(<DiagramOutlineDialog entries={entries} onSelect={onSelect} onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Search diagram elements"), { target: { value: "release" } });
    expect(screen.queryByRole("button", { name: /Build/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Release/ }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { type: "semantic", occurrence: expect.objectContaining({ key: "release" }) },
      }),
    );
  });

  it("navigates filtered results with arrow keys and selects with Enter", () => {
    const onSelect = vi.fn();
    render(
      <DiagramOutlineDialog
        entries={buildDiagramOutlineEntries(source, occurrences, "gantt")}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );

    const search = screen.getByLabelText("Search diagram elements");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ label: "Release" }));
  });
});

describe("outline context and large result sets", () => {
  it("finds descendants by displayed ancestry, clears search and explains filtered empty states", () => {
    const entries = buildDiagramOutlineEntries(source, occurrences, "gantt").map((entry) => ({
      ...entry,
      group: "Delivery / Platform",
    }));
    render(<DiagramOutlineDialog entries={entries} onSelect={vi.fn()} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Search diagram elements"), { target: { value: "platform release" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Clear outline search" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Search diagram elements"), { target: { value: "missing" } });
    fireEvent.change(screen.getByLabelText("Filter diagram element type"), { target: { value: "task" } });
    expect(screen.getByText(/Try All types/)).toBeTruthy();
  });

  it("bounds rendered rows while allowing access to all matches", () => {
    const base = buildDiagramOutlineEntries(source, occurrences, "gantt")[0]!;
    const entries = Array.from({ length: 5000 }, (_, index) => ({
      ...base,
      id: String(index),
      label: `Element ${index}`,
    }));
    render(<DiagramOutlineDialog entries={entries} onSelect={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(200);
    fireEvent.click(screen.getByRole("button", { name: "Show more results" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(400);
    fireEvent.change(screen.getByLabelText("Search diagram elements"), { target: { value: "Element 4999" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});
