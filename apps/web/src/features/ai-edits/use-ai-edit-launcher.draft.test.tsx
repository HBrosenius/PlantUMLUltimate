// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestAiDraft } from "./ai-edit-bridge";
import { draftDecision, useAiEditLauncher, type AiEditLauncherInput } from "./use-ai-edit-launcher";

const input = (documentId: string, kind: AiEditLauncherInput["kind"] = "sequence"): AiEditLauncherInput => ({
  documentId,
  kind,
  source: "@startuml\n@enduml",
  readOnly: false,
  selectedObjectRange: undefined,
  openAiSettings: () => undefined,
  notify: () => undefined,
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("draftDecision", () => {
  const pending = { kind: "sequence" as const, fromId: "a" };
  it("waits while the old document is active", () => {
    expect(draftDecision(pending, { documentId: "a", kind: "sequence", readOnly: false })).toBe("wait");
  });
  it("opens on a new document of the requested kind, and drops anything else", () => {
    expect(draftDecision(pending, { documentId: "b", kind: "sequence", readOnly: false })).toBe("open");
    expect(draftDecision(pending, { documentId: "b", kind: "gantt", readOnly: false })).toBe("drop");
    expect(draftDecision(pending, { documentId: "b", kind: "sequence", readOnly: true })).toBe("drop");
  });
});

describe("draft requests", () => {
  it("opens only once the new document is active, and once", async () => {
    const { result, rerender } = renderHook((props: AiEditLauncherInput) => useAiEditLauncher(props), {
      initialProps: input("a"),
    });
    act(() => requestAiDraft({ description: "A shop", kind: "sequence" }));
    rerender(input("a"));
    expect(result.current.aiEdit).toBeUndefined();
    rerender(input("b"));
    await waitFor(() => expect(result.current.aiEdit?.create).toEqual({ description: "A shop" }));
    act(() => result.current.closeAiEdit());
    rerender(input("c"));
    expect(result.current.aiEdit).toBeUndefined();
  });

  it("opens a draft with an empty description", async () => {
    const { result, rerender } = renderHook((props: AiEditLauncherInput) => useAiEditLauncher(props), {
      initialProps: input("a"),
    });
    act(() => requestAiDraft({ description: "", kind: "sequence" }));
    rerender(input("b"));
    await waitFor(() => expect(result.current.aiEdit?.create).toEqual({ description: "" }));
  });

  it("never opens when a different kind of document becomes active first", async () => {
    const { result, rerender } = renderHook((props: AiEditLauncherInput) => useAiEditLauncher(props), {
      initialProps: input("a"),
    });
    act(() => requestAiDraft({ description: "A shop", kind: "sequence" }));
    rerender(input("b", "gantt"));
    rerender(input("c", "sequence"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current.aiEdit).toBeUndefined();
  });

  it("is dropped after the timeout", async () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook((props: AiEditLauncherInput) => useAiEditLauncher(props), {
      initialProps: input("a"),
    });
    act(() => requestAiDraft({ description: "A shop", kind: "sequence" }));
    act(() => void vi.advanceTimersByTime(6000));
    rerender(input("b"));
    vi.useRealTimers();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current.aiEdit).toBeUndefined();
  });
});
