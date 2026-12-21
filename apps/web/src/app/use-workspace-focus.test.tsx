// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useWorkspaceFocus } from "./use-workspace-focus";

function inspector(label: string | null, html: string) {
  const el = document.createElement("div");
  el.className = "task-inspector";
  if (label) el.setAttribute("aria-label", label);
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("useWorkspaceFocus", () => {
  it("restores focus and the caret to the same control after the inspector re-renders", () => {
    const first = inspector("Task", `<button>x</button><input value="hello world" />`);
    const input = first.querySelector("input")!;
    input.focus();
    input.setSelectionRange(2, 5);
    const workspace = { current: document.createElement("main") };
    const { result, rerender } = renderHook(({ source }) => useWorkspaceFocus(source, workspace), {
      initialProps: { source: "a" },
    });
    result.current.captureBeforeCommit();
    // The commit replaces the inspector's DOM.
    first.remove();
    const second = inspector("Task", `<button>x</button><input value="hello world" />`);
    rerender({ source: "b" });
    const restored = second.querySelector("input")!;
    expect(document.activeElement).toBe(restored);
    expect([restored.selectionStart, restored.selectionEnd]).toEqual([2, 5]);
  });

  it("restores focus to a non-text control without a selection", () => {
    const first = inspector("Task", `<button>one</button><button>two</button>`);
    first.querySelectorAll("button")[1]!.focus();
    const workspace = { current: document.createElement("main") };
    const { result, rerender } = renderHook(({ source }) => useWorkspaceFocus(source, workspace), {
      initialProps: { source: "a" },
    });
    result.current.captureBeforeCommit();
    first.remove();
    const second = inspector("Task", `<button>one</button><button>two</button>`);
    rerender({ source: "b" });
    expect(document.activeElement).toBe(second.querySelectorAll("button")[1]);
  });

  it("falls back to the workspace element when the control no longer exists", () => {
    const first = inspector("Task", `<input />`);
    first.querySelector("input")!.focus();
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    const { result, rerender } = renderHook(({ source }) => useWorkspaceFocus(source, { current: main }), {
      initialProps: { source: "a" },
    });
    result.current.captureBeforeCommit();
    first.remove();
    rerender({ source: "b" });
    expect(document.activeElement).toBe(main);
  });

  it("does nothing when focus was outside any labelled inspector", () => {
    const unlabelled = inspector(null, `<input />`);
    unlabelled.querySelector("input")!.focus();
    const outside = document.createElement("input");
    document.body.append(outside);
    outside.focus();
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    const { result, rerender } = renderHook(({ source }) => useWorkspaceFocus(source, { current: main }), {
      initialProps: { source: "a" },
    });
    result.current.captureBeforeCommit();
    rerender({ source: "b" });
    expect(document.activeElement).toBe(outside);
    // An unlabelled inspector is ignored too.
    unlabelled.querySelector("input")!.focus();
    result.current.captureBeforeCommit();
    rerender({ source: "c" });
    expect(document.activeElement).toBe(unlabelled.querySelector("input"));
  });

  it("ignores a capture when focus is not on an element inside the inspector's controls", () => {
    const first = inspector("Task", `<input /><span tabindex="0">s</span>`);
    first.querySelector("span")!.focus();
    const main = document.createElement("main");
    main.tabIndex = -1;
    document.body.append(main);
    const { result, rerender } = renderHook(({ source }) => useWorkspaceFocus(source, { current: main }), {
      initialProps: { source: "a" },
    });
    result.current.captureBeforeCommit();
    rerender({ source: "b" });
    expect(document.activeElement).toBe(first.querySelector("span"));
  });
});
