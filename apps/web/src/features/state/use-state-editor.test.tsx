// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStateEditor, useStateSelection } from "./use-state-editor";

const SOURCE = `@startuml
[*] --> Idle
state "Waiting room" as Idle
Idle --> Working : start
state Plain
@enduml`;

function setup(source = SOURCE, diagramKind: "state" | "class" = "state") {
  const commits: Array<{ source: string; description: string }> = [];
  const messages: string[] = [];
  const dialogs: unknown[] = [];
  const hook = renderHook(() => {
    const selection = useStateSelection(diagramKind, source);
    return useStateEditor(selection, {
      source,
      commitSource: (next, description) => {
        commits.push({ source: next, description });
        return true;
      },
      setInteractionMessage: (message) => messages.push(message),
      openDialog: (dialog) => dialogs.push(dialog),
      closeDialog: () => undefined,
    });
  });
  return { editor: () => hook.result.current, commits, messages, dialogs };
}

const anchor = () => {
  const element = document.createElement("div");
  element.getBoundingClientRect = () => ({ left: 10, bottom: 20 }) as DOMRect;
  return element;
};

afterEach(() => vi.restoreAllMocks());

describe("useStateEditor", () => {
  it("parses the source only for a state diagram", () => {
    expect(setup().editor().document.states.length).toBeGreaterThan(0);
    expect(setup(SOURCE, "class").editor().document.states).toEqual([]);
  });

  it("selects from the canvas and returns the source range", () => {
    const { editor } = setup();
    let range: unknown;
    act(() => {
      range = editor().selectFromCanvas({ kind: "state", id: "Plain" });
    });
    expect(range).toBeDefined();
    expect(editor().selection).toEqual({ kind: "state", id: "Plain" });
  });

  it("selects from an outline key, and ignores a key that is not a state selection", () => {
    const { editor } = setup();
    act(() => editor().selectFromOutline("state:Plain"));
    const selected = editor().selection;
    act(() => editor().selectFromOutline("not-a-key"));
    expect(editor().selection).toEqual(selected);
  });

  it("opens the add dialogs with their presets", () => {
    const { editor, dialogs } = setup();
    act(() => editor().openAddNode("choice"));
    act(() => editor().openAddTransition());
    act(() => editor().openAddTransition({ from: "Idle", to: "[*]" }));
    act(() => editor().openAddNote());
    expect(dialogs).toEqual([
      { kind: "add-state-node", nodeKind: "choice" },
      { kind: "add-state-transition" },
      { kind: "add-state-transition", from: "Idle", to: "[*]" },
      { kind: "add-state-note" },
    ]);
  });

  it("renames the label of a state that has one, as one commit", () => {
    const { editor, commits } = setup();
    let started = false;
    act(() => {
      started = editor().startInlineRename("Idle", anchor());
    });
    expect(started).toBe(true);
    expect(editor().inlineRename).toMatchObject({
      id: "Idle",
      mode: "label",
      value: "Waiting room",
      anchor: { left: 10, bottom: 20 },
    });
    let done = false;
    act(() => {
      done = editor().applyInlineRename("  Lobby ");
    });
    expect(done).toBe(true);
    expect(commits[0]!.source).toContain('state "Lobby" as Idle');
  });

  it("renames a state without a label by name", () => {
    const { editor, commits } = setup();
    act(() => void editor().startInlineRename("Plain", anchor()));
    expect(editor().inlineRename).toMatchObject({ mode: "name", value: "Plain" });
    act(() => void editor().applyInlineRename("Simple"));
    expect(commits[0]!.source).toContain("state Simple");
    expect(commits[0]!.source).not.toContain("state Plain");
  });

  it("refuses to rename a missing or protected state and says why", () => {
    const { editor, messages } = setup();
    let started = true;
    act(() => {
      started = editor().startInlineRename("Nope", anchor());
    });
    expect(started).toBe(false);
    expect(messages.at(-1)).toBe("Select a state to rename it.");
    act(() => {
      started = editor().startInlineRename("[*]", anchor());
    });
    expect(started).toBe(false);
    expect(editor().inlineRename).toBeUndefined();
  });

  it("applies nothing when no rename is open", () => {
    const { editor, commits } = setup();
    let done = true;
    act(() => {
      done = editor().applyInlineRename("x");
    });
    expect(done).toBe(false);
    expect(commits).toEqual([]);
    expect(editor().validateInlineRename("x")).toBeUndefined();
  });

  it("validates the typed name against the source", () => {
    const { editor } = setup();
    act(() => void editor().startInlineRename("Plain", anchor()));
    expect(editor().validateInlineRename("Simple")).toBeUndefined();
    expect(editor().validateInlineRename("Working")).toEqual(expect.any(String));
  });

  it("closes the rename and puts focus back on the shape after two frames", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "g");
    shape.setAttribute("data-state-object-id", "state:Plain");
    shape.setAttribute("tabindex", "0");
    document.body.append(shape);
    const focus = vi.spyOn(shape, "focus");
    const { editor } = setup();
    act(() => void editor().startInlineRename("Plain", anchor()));
    act(() => editor().closeInlineRename());
    expect(editor().inlineRename).toBeUndefined();
    frames.shift()!(0);
    frames.shift()!(0);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    shape.remove();
  });

  it("does not look for a shape when closing without an open rename", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
    const { editor } = setup();
    act(() => editor().closeInlineRename());
    frames.shift()!(0);
    expect(() => frames.shift()!(0)).not.toThrow();
  });
});
