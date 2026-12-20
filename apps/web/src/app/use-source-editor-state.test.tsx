// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSourceEditorState } from "./use-source-editor-state";

describe("useSourceEditorState", () => {
  it("keeps the returned object identical across a re-render with no changes", () => {
    const { result, rerender } = renderHook((props) => useSourceEditorState(props), {
      initialProps: { activeId: "a", source: "@startuml\n@enduml" },
    });
    const first = result.current;
    rerender({ activeId: "a", source: "@startuml\n@enduml" });
    expect(result.current).toBe(first);
  });

  it("returns a new object when a value changes", () => {
    const { result } = renderHook(() => useSourceEditorState({ activeId: "a", source: "s" }));
    const first = result.current;
    act(() => first.setSelectionRequest({ from: 1, to: 2 }));
    expect(result.current).not.toBe(first);
    expect(result.current.selectionRequest).toEqual({ from: 1, to: 2 });
  });

  it("drops the repair filter when the source or document changes", () => {
    const { result, rerender } = renderHook((props) => useSourceEditorState(props), {
      initialProps: { activeId: "a", source: "s" },
    });
    act(() => result.current.setRepairCategoryFilter({ source: "s", documentId: "a", category: "syntax" as never }));
    expect(result.current.repairCategoryFilter).toBeDefined();
    rerender({ activeId: "a", source: "t" });
    expect(result.current.repairCategoryFilter).toBeUndefined();
  });

  it("dismisses the symbol menu on pointerdown", () => {
    const { result } = renderHook(() => useSourceEditorState({ activeId: "a", source: "s" }));
    act(() => result.current.setSymbolMenu({ x: 1, y: 2 }));
    expect(result.current.symbolMenu).toBeDefined();
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(result.current.symbolMenu).toBeUndefined();
  });
});
