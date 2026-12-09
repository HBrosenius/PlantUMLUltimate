// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { cursorOffset, useInlineRename } from "./use-inline-rename";

describe("cursorOffset", () => {
  it("converts a 1-based line and column to a source offset", () => {
    const source = "ab\ncde\nf";
    expect(cursorOffset(source, { line: 1, column: 1 })).toBe(0);
    expect(cursorOffset(source, { line: 2, column: 2 })).toBe(4);
    expect(cursorOffset(source, { line: 3, column: 1 })).toBe(7);
  });
});

describe("useInlineRename", () => {
  const provider = { renameRequest: vi.fn() } as never;
  const setup = (overrides: Partial<Parameters<typeof useInlineRename>[0]> = {}) => {
    const notify = vi.fn();
    const startC4InlineRename = vi.fn(() => true);
    const renameReturnFocus = { current: undefined };
    const hook = renderHook(() =>
      useInlineRename({
        kind: "class",
        source: "@startuml\n@enduml",
        documentId: "doc",
        blocked: false,
        symbolProvider: provider,
        renameReturnFocus,
        startC4InlineRename,
        notify,
        ...overrides,
      }),
    );
    return { hook, notify, startC4InlineRename };
  };

  it("does nothing while blocked", () => {
    const { hook } = setup({ blocked: true });
    expect(hook.result.current.startInlineRename("A", document.createElement("div"))).toBe(false);
    expect(hook.result.current.inlineRename).toBeUndefined();
  });

  it("ignores class members", () => {
    const member = document.createElement("div");
    member.setAttribute("data-class-member-id", "m");
    const inner = document.createElement("span");
    member.append(inner);
    const { hook } = setup();
    expect(hook.result.current.startInlineRename("A", inner)).toBe(false);
  });

  it("hands C4 renames to the C4 editor", () => {
    const { hook, startC4InlineRename } = setup({ kind: "c4" });
    const anchor = document.createElement("div");
    expect(hook.result.current.startInlineRename("X", anchor)).toBe(true);
    expect(startC4InlineRename).toHaveBeenCalledWith("X", anchor);
  });
});
