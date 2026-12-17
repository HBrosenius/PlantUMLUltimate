// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { resolveCursor, setLiveCursor } from "./app/cursor-store";
import { usePersistedWorkspace } from "./use-persisted-workspace";
import { saveWorkspace, saveWorkspaceNavigation } from "./workspace-storage";
vi.mock("./workspace-storage", async (importOriginal) => {
  const original = await importOriginal<typeof import("./workspace-storage")>();
  return {
    ...original,
    loadWorkspace: vi.fn(async () => original.DEFAULT_SESSION),
    saveWorkspace: vi.fn(async () => {}),
    saveWorkspaceRecovery: vi.fn(() => true),
    saveWorkspaceNavigation: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const savedCursors = (call: unknown) =>
  Object.fromEntries(
    (call as { documents: { id: string; cursor: { line: number; column: number } }[] }).documents.map((document) => [
      document.id,
      document.cursor,
    ]),
  );

it("does not touch the session on a cursor move, and saves each document's own cursor", async () => {
  const { result } = renderHook(() => usePersistedWorkspace());
  await waitFor(() => expect(result.current[2]).toBe(true));
  const firstId = result.current[3].activeId;
  act(() => void result.current[3].addDocument({ source: "@startgantt\n[Second] lasts 1 day\n@endgantt" }));
  const secondId = result.current[3].activeId;
  const sessionBefore = result.current[3].session;
  const cursorOf = (id: string) => result.current[3].documents.find((document) => document.id === id)!.cursor;

  act(() => setLiveCursor(secondId, { line: 2, column: 4 }, cursorOf(secondId)));
  // Switch back; the first document's cursor is untouched by the move made in the second.
  act(() => result.current[3].activateDocument(firstId));
  act(() => setLiveCursor(firstId, { line: 1, column: 6 }, cursorOf(firstId)));
  expect(result.current[3].session.documents.map((document) => document.cursor)).toEqual(
    sessionBefore.documents.map((document) => document.cursor),
  );
  expect(resolveCursor(secondId, cursorOf(secondId))).toEqual({ line: 2, column: 4 });
  expect(resolveCursor(firstId, cursorOf(firstId))).toEqual({ line: 1, column: 6 });

  await waitFor(() => {
    const call = vi.mocked(saveWorkspaceNavigation).mock.calls.at(-1)?.[0];
    expect(savedCursors(call)).toEqual({ [firstId]: { line: 1, column: 6 }, [secondId]: { line: 2, column: 4 } });
  });
});

it("writes the live cursor when the page is hidden or closed", async () => {
  const { result } = renderHook(() => usePersistedWorkspace());
  await waitFor(() => expect(result.current[2]).toBe(true));
  const id = result.current[3].activeId;
  act(() => setLiveCursor(id, { line: 3, column: 9 }, result.current[3].documents[0]!.cursor));
  vi.mocked(saveWorkspaceNavigation).mockClear();
  act(() => window.dispatchEvent(new Event("pagehide")));
  expect(savedCursors(vi.mocked(saveWorkspaceNavigation).mock.calls.at(-1)?.[0])[id]).toEqual({ line: 3, column: 9 });
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  expect(savedCursors(vi.mocked(saveWorkspace).mock.calls.at(-1)?.[0])[id]).toEqual({ line: 3, column: 9 });
});
