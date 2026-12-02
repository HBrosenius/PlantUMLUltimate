// @vitest-environment jsdom

import { EditorView } from "@codemirror/view";
import { Transaction } from "@codemirror/state";
import { cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CodeEditor } from "./CodeEditor";

/**
 * CodeMirror reports a typed change from its own DOM observer (WebKit reads input that way), outside
 * any discrete browser event, so React schedules the resulting state update at default priority. An
 * inspector control fires a discrete event whose handler computes its edit from the source of the
 * last render. If the typed update has not rendered yet, that render still shows the old source and
 * the inspector's absolute write replaces the typed text.
 */
function Harness({ onSource }: { onSource: (source: string) => void }) {
  const [source, setSource] = useState("@startgantt\n@endgantt");
  onSource(source);
  return (
    <>
      <CodeEditor
        diagramKind="gantt"
        value={source}
        onChange={setSource}
        onRenderPending={setSource}
        onCursorChange={() => {}}
      />
      <button type="button" onClick={() => setSource(`${source}\n' inspector`)}>
        Inspector edit
      </button>
    </>
  );
}

describe("typed editor changes and inspector commits", () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  beforeEach(() => {
    environment.IS_REACT_ACT_ENVIRONMENT = false;
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    environment.IS_REACT_ACT_ENVIRONMENT = true;
  });

  it("renders a typed change before a following inspector event reads the source", async () => {
    let latest = "";
    const rendered = render(<Harness onSource={(source) => (latest = source)} />);
    await vi.advanceTimersByTimeAsync(50);
    const view = EditorView.findFromDOM(rendered.container.querySelector<HTMLElement>(".cm-editor")!)!;

    view.dispatch({
      changes: { from: 0, insert: "' typed\n" },
      annotations: Transaction.userEvent.of("input.type"),
    });
    // Typing alone is not rendered synchronously: keystrokes stay at default priority.
    expect(latest).toBe("@startgantt\n@endgantt");
    // The inspector is used immediately, before any scheduler task has had a chance to run.
    rendered.getByText("Inspector edit").click();
    await vi.advanceTimersByTimeAsync(50);

    expect(latest).toBe("' typed\n@startgantt\n@endgantt\n' inspector");
    expect(view.state.doc.toString()).toBe(latest);
  });
});
