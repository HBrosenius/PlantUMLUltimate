// @vitest-environment jsdom

import { forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { EditorView } from "@codemirror/view";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CodeEditor } from "./CodeEditor";
import { publishActiveIncludes } from "./render/include-state";

// The linters depend on state outside the document. A change there must show up without an edit,
// even when the lint that was scheduled for the last edit has already finished.
const source = "@startuml\n!include <C4/C4_Contaner>\n@enduml";

const includes = (message: string) => ({
  documentId: "doc",
  includes: [],
  diagnostics: [{ kind: "missing" as const, mainLine: 2, message, target: "<C4/C4_Contaner>" }],
});

function diagnostics(view: EditorView) {
  const found: Diagnostic[] = [];
  forEachDiagnostic(view.state, (diagnostic) => found.push(diagnostic));
  return found;
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(1000));

function editor(value: string, readOnly = false) {
  return (
    <CodeEditor
      documentId="doc"
      diagramKind={value.startsWith("@startgantt") ? "gantt" : "c4"}
      value={value}
      readOnly={readOnly}
      onChange={() => {}}
      onCursorChange={() => {}}
    />
  );
}

const viewOf = (container: HTMLElement) => EditorView.findFromDOM(container.querySelector<HTMLElement>(".cm-editor")!)!;

describe("CodeEditor lint refresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    act(() => publishActiveIncludes(undefined));
    vi.useRealTimers();
  });

  const includeMessages = (view: EditorView) =>
    diagnostics(view)
      .filter((item) => item.source === "includes")
      .map((item) => item.message);
  // Lets the linter's promise resolve without advancing any timer, so the linter delay cannot hide a miss.
  const flush = () => act(async () => {});

  it("marks an include line when the results arrive after the scheduled lint", async () => {
    const view = viewOf(render(editor(source)).container);
    await settle();
    expect(includeMessages(view)).toEqual([]);

    act(() => publishActiveIncludes(includes("C4_Contaner was not found")));
    await flush();
    expect(includeMessages(view)).toEqual(["C4_Contaner was not found"]);
  });

  it("removes a warning that no longer applies", async () => {
    act(() => publishActiveIncludes(includes("C4_Contaner was not found")));
    const view = viewOf(render(editor(source)).container);
    await settle();
    expect(includeMessages(view)).toEqual(["C4_Contaner was not found"]);

    act(() => publishActiveIncludes(undefined));
    await flush();
    expect(includeMessages(view)).toEqual([]);
  });

  it("updates the fix actions when the editor stops or starts being read-only", async () => {
    const broken = "@startgantt\n[Build A] lasts 2 days\n[Test] starts at [Build C]'s end\n@endgantt";
    const rendered = render(editor(broken, true));
    const view = viewOf(rendered.container);
    const actions = () => diagnostics(view).flatMap((item) => item.actions?.map((action) => action.name) ?? []);
    await settle();
    expect(actions()).not.toContain("Preview fixes");

    rendered.rerender(editor(broken));
    await settle();
    expect(actions()).toContain("Preview fixes");

    rendered.rerender(editor(broken, true));
    await settle();
    expect(actions()).not.toContain("Preview fixes");
  });
});
