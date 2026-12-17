// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CursorPosition } from "./CursorPosition";
import { forgetLiveCursor, resolveCursor, setLiveCursor, withLiveCursors } from "./cursor-store";
import { DEFAULT_SESSION, type WorkspaceSession } from "../workspace-storage";

const first = { line: 1, column: 1 };
const sessionOf = (...cursors: { id: string; cursor: { line: number; column: number } }[]): WorkspaceSession => ({
  ...DEFAULT_SESSION,
  documents: cursors.map(({ id, cursor }) => ({ ...DEFAULT_SESSION.documents[0]!, id, cursor })),
});

afterEach(() => {
  cleanup();
  for (const id of ["a", "b"]) forgetLiveCursor(id);
});

it("keeps a cursor with the document it was read in", () => {
  const sessionA = { line: 1, column: 1 };
  const sessionB = { line: 5, column: 2 };
  setLiveCursor("a", { line: 3, column: 7 }, sessionA);
  expect(resolveCursor("a", sessionA)).toEqual({ line: 3, column: 7 });
  // Document b has no live cursor and keeps its saved one.
  expect(resolveCursor("b", sessionB)).toBe(sessionB);
  setLiveCursor("b", { line: 9, column: 9 }, sessionB);
  expect(resolveCursor("a", sessionA)).toEqual({ line: 3, column: 7 });
  expect(resolveCursor("b", sessionB)).toEqual({ line: 9, column: 9 });
});

it("lets a newer session cursor win over a live one that was read against an older session cursor", () => {
  const before = { line: 4, column: 4 };
  setLiveCursor("a", { line: 8, column: 1 }, before);
  // For example the file was replaced and the session reset the cursor to 1:1.
  const reset = { line: 1, column: 1 };
  expect(resolveCursor("a", reset)).toBe(reset);
});

it("writes live cursors into a copy of the session for saving, per document id", () => {
  const a = { ...first };
  const b = { line: 2, column: 2 };
  const session = sessionOf({ id: "a", cursor: a }, { id: "b", cursor: b });
  expect(withLiveCursors(session)).toBe(session);
  setLiveCursor("a", { line: 6, column: 3 }, a);
  const saved = withLiveCursors(session);
  expect(saved.documents.map((document) => document.cursor)).toEqual([{ line: 6, column: 3 }, b]);
  expect(session.documents[0]!.cursor).toBe(a);
  expect(saved.documents[1]).toBe(session.documents[1]);
});

it("re-renders only the status-bar position when the cursor moves", () => {
  let renders = 0;
  const Sibling = () => {
    renders++;
    return null;
  };
  const sessionCursor = { ...first };
  render(
    <>
      <Sibling />
      <CursorPosition documentId="a" sessionCursor={sessionCursor} />
    </>,
  );
  expect(screen.getByLabelText("Source cursor position").textContent).toBe("Ln 1, Col 1");
  act(() => setLiveCursor("a", { line: 2, column: 5 }, sessionCursor));
  expect(screen.getByLabelText("Source cursor position").textContent).toBe("Ln 2, Col 5");
  // A move in another document does not change this document's position.
  act(() => setLiveCursor("b", { line: 9, column: 9 }, first));
  expect(screen.getByLabelText("Source cursor position").textContent).toBe("Ln 2, Col 5");
  expect(renders).toBe(1);
});
