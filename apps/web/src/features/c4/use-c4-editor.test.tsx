// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useC4Editor, useC4Selection } from "./use-c4-editor";

const SOURCE = `@startuml
!include <C4/C4_Container>
Person(user, "User")
System_Boundary(shop, "Shop") {
  Container(web, "Web", "React")
}
Rel(user, web, "Uses")
@enduml`;

function setup(source = SOURCE, diagramKind: "c4" | "class" = "c4") {
  const commits: Array<{ source: string; description: string }> = [];
  const messages: string[] = [];
  const dialogs: unknown[] = [];
  const hook = renderHook(() => {
    const selection = useC4Selection(diagramKind, source);
    return useC4Editor(selection, {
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
  element.getBoundingClientRect = () => ({ left: 5, bottom: 9 }) as DOMRect;
  return element;
};

afterEach(() => vi.restoreAllMocks());

describe("useC4Editor", () => {
  it("parses the source only for a C4 diagram", () => {
    expect(setup().editor().document.elements.length).toBeGreaterThan(0);
    expect(setup(SOURCE, "class").editor().document.elements).toEqual([]);
  });

  it("selects from the canvas and returns the range of the shape", () => {
    const { editor } = setup();
    let range: unknown;
    act(() => {
      range = editor().selectFromCanvas({ kind: "element", alias: "web" });
    });
    expect(range).toBeDefined();
    expect(editor().selection).toEqual({ kind: "element", alias: "web" });
  });

  it("selects from an outline key", () => {
    const { editor } = setup();
    act(() => editor().selectFromOutline("web"));
    expect(editor().selection).toEqual({ kind: "element", alias: "web" });
    act(() => editor().selectFromOutline("rel:0"));
    expect(editor().selection).toEqual({ kind: "relationship", index: 0 });
  });

  it("opens the add dialogs", () => {
    const { editor, dialogs } = setup();
    act(() => editor().openAddElement("person"));
    act(() => editor().openAddBoundary());
    act(() => editor().openAddBoundary("Container_Boundary"));
    act(() => editor().openAddRelationship());
    expect(dialogs).toEqual([
      { kind: "add-c4-element", elementKind: "person" },
      { kind: "add-c4-boundary" },
      { kind: "add-c4-boundary", boundaryKind: "Container_Boundary" },
      { kind: "add-c4-relationship" },
    ]);
  });

  it("renames an element through the inline editor as one commit", () => {
    const { editor, commits } = setup();
    let started = false;
    act(() => {
      started = editor().startInlineRename("web", anchor());
    });
    expect(started).toBe(true);
    expect(editor().inlineRename).toMatchObject({ alias: "web", value: "Web", anchor: { left: 5, bottom: 9 } });
    let done = false;
    act(() => {
      done = editor().applyInlineRename("  Frontend ");
    });
    expect(done).toBe(true);
    expect(commits[0]!.source).toContain('Container(web, "Frontend", "React")');
  });

  it("refuses to rename something the source does not declare", () => {
    const { editor, messages } = setup();
    let started = true;
    act(() => {
      started = editor().startInlineRename("ghost", anchor());
    });
    expect(started).toBe(false);
    expect(messages.at(-1)).toContain("can't be edited here");
    expect(editor().inlineRename).toBeUndefined();
  });

  it("applies nothing and reports no problem when no rename is open", () => {
    const { editor, commits } = setup();
    let done = true;
    act(() => {
      done = editor().applyInlineRename("x");
    });
    expect(done).toBe(false);
    expect(commits).toEqual([]);
    expect(editor().validateInlineRename("x")).toBeUndefined();
  });

  it("validates the label while typing", () => {
    const { editor } = setup();
    act(() => void editor().startInlineRename("web", anchor()));
    expect(editor().validateInlineRename("  ")).toBe("The label is required.");
    expect(editor().validateInlineRename("Frontend")).toBeUndefined();
  });

  it("closes the rename and refocuses the shape after two frames", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "g");
    shape.setAttribute("data-c4-object-id", "web");
    shape.setAttribute("tabindex", "0");
    document.body.append(shape);
    const focus = vi.spyOn(shape, "focus");
    const { editor } = setup();
    act(() => void editor().startInlineRename("web", anchor()));
    act(() => editor().closeInlineRename());
    expect(editor().inlineRename).toBeUndefined();
    frames.shift()!(0);
    frames.shift()!(0);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    shape.remove();
  });

  it("does nothing on the second frame when no rename was open", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
    const { editor } = setup();
    act(() => editor().closeInlineRename());
    frames.shift()!(0);
    expect(() => frames.shift()!(0)).not.toThrow();
  });
});
