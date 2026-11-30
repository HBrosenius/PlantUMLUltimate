// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import type { DiagramKind } from "../../model";
import { useStateController } from "./use-state-controller";

const SOURCE = "@startuml\n[*] --> Idle\nIdle --> Busy : go\nnote right of Idle : hi\n@enduml";
const document = parseState(SOURCE);

describe("useStateController", () => {
  it("coordinates state, transition, note and settings selections", () => {
    const { result } = renderHook(() => useStateController("state", document));

    act(() => result.current.select({ kind: "state", id: "Idle" }));
    expect(result.current.selectedState?.id).toBe("Idle");
    expect(result.current.selectedKey).toBe("state:Idle");

    act(() => result.current.select({ kind: "transition", id: "transition-1" }));
    expect(result.current.selectedState).toBeUndefined();
    expect(result.current.selectedTransition?.label).toBe("go");
    expect(result.current.selectedKey).toBe("transition:transition-1");

    act(() => result.current.select({ kind: "note", id: "note-0" }));
    expect(result.current.selectedNote?.text).toBe("hi");

    act(() => result.current.openSettings());
    expect(result.current.settingsOpen).toBe(true);
    expect(result.current.selectedNote).toBeUndefined();

    act(() => result.current.select({ kind: "unmanaged", key: "shape:3", label: "fork or join", reason: "x" }));
    expect(result.current.settingsOpen).toBe(false);
    expect(result.current.selectedUnmanaged?.label).toBe("fork or join");
    expect(result.current.selectedKey).toBe("shape:3");
  });

  it("drops a selection whose item no longer exists", () => {
    const { result, rerender } = renderHook(({ doc }) => useStateController("state", doc), {
      initialProps: { doc: document },
    });
    act(() => result.current.select({ kind: "state", id: "Busy" }));
    expect(result.current.selectedState?.id).toBe("Busy");
    rerender({ doc: parseState("@startuml\n[*] --> Idle\n@enduml") });
    expect(result.current.selection).toBeUndefined();
    expect(result.current.selectedKey).toBeUndefined();
  });

  it("follows the editor's cursor without opening a panel", () => {
    const { result } = renderHook(() => useStateController("state", document));
    const transition = document.transitions[1]!;
    act(() => result.current.selectFromSource(transition.sourceRange.from + 2));
    expect(result.current.sourceHighlightedKey).toBe("transition:transition-1");
    expect(result.current.selection).toBeUndefined();
    act(() => result.current.selectFromSource(1));
    expect(result.current.sourceHighlightedKey).toBeUndefined();
  });

  it("closes its panels when the document stops being a state diagram", () => {
    const { result, rerender } = renderHook(({ kind }: { kind: DiagramKind }) => useStateController(kind, document), {
      initialProps: { kind: "state" as DiagramKind },
    });
    act(() => result.current.select({ kind: "state", id: "Idle" }));
    act(() => result.current.selectFromSource(SOURCE.indexOf("Idle --> Busy") + 1));
    rerender({ kind: "gantt" });
    expect(result.current.selection).toBeUndefined();
    expect(result.current.settingsOpen).toBe(false);
    expect(result.current.sourceHighlightedKey).toBeUndefined();
  });
});
