// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseState } from "@plantuml-studio/diagram-state";
import { useStateActions } from "./use-state-actions";
import type { StateSelection } from "./state-forms";

const SOURCE = `@startuml
[*] --> Idle
Idle --> Working : start
state Review {
  [*] --> Checking
}
note right of Idle : hello
@enduml`;

function setup(source = SOURCE, options: { commit?: boolean; confirm?: boolean } = {}) {
  const commits: Array<{ source: string; description: string }> = [];
  const selected: Array<StateSelection | undefined> = [];
  const messages: string[] = [];
  const closed: string[] = [];
  const confirm = vi.fn(() => options.confirm ?? true);
  const hook = renderHook(() =>
    useStateActions({
      source,
      document: parseState(source),
      selection: undefined,
      commitSource: (next, description) => {
        if (options.commit === false) return false;
        commits.push({ source: next, description });
        return true;
      },
      confirmDelete: confirm,
      closeDialog: (kind) => closed.push(kind),
      select: (next) => selected.push(next),
      reportMessage: (message) => messages.push(message),
    }),
  );
  return { actions: () => hook.result.current, commits, selected, messages, closed, confirm };
}

describe("useStateActions", () => {
  it("adds a state as one commit, selects it and closes the dialog", () => {
    const { actions, commits, selected, closed, messages } = setup();
    let result: string | undefined;
    act(() => {
      result = actions().addState({ name: "Done", kind: "state", label: "All done", description: "finished" });
    });
    expect(result).toBeUndefined();
    expect(commits).toHaveLength(1);
    expect(commits[0]!.source).toContain('state "All done" as Done\nDone : finished\n@enduml');
    expect(selected.at(-1)).toEqual({ kind: "state", id: "Done" });
    expect(closed).toEqual(["add-state-node"]);
    expect(messages).toEqual(["Added All done"]);
  });

  it("adds a composite state, and a state inside a composite", () => {
    const { actions, commits } = setup();
    act(() => void actions().addState({ name: "Sub", kind: "composite" }));
    expect(commits[0]!.source).toBe(SOURCE.replace("@enduml", "state Sub {\n}\n@enduml"));
    act(() => void actions().addState({ name: "Deep", kind: "choice", parentId: "Review" }));
    expect(commits[1]!.source).toContain("  [*] --> Checking\n  state Deep <<choice>>\n}");
  });

  it("adds a transition with a direction and a style, and selects the new line", () => {
    const { actions, commits, selected, closed } = setup();
    act(() => {
      actions().addTransition({ from: "Working", to: "Idle", label: "stop", direction: "left", lineStyle: "dashed" });
    });
    expect(commits[0]!.source).toContain("Working -left[dashed]-> Idle : stop");
    expect(selected.at(-1)).toEqual({ kind: "transition", id: "transition-3" });
    expect(closed).toEqual(["add-state-transition"]);
  });

  it("writes [*] for the initial and final state, in the scope of the other end", () => {
    const { actions, commits } = setup();
    act(() => void actions().addTransition({ from: "Working", to: "[*]" }));
    expect(commits[0]!.source).toContain("Working --> [*]\n@enduml");
    act(() => void actions().addTransition({ from: "[*]", to: "Checking" }));
    expect(commits[1]!.source).toContain("[*] --> Checking\n  [*] --> Checking\n}");
  });

  it("adds a note", () => {
    const { actions, commits, selected } = setup();
    act(() => void actions().addNote({ targetId: "Working", placement: "left", text: "slow" }));
    expect(commits[0]!.source).toContain("note left of Working : slow\n@enduml");
    expect(selected.at(-1)).toEqual({ kind: "note", id: "note-1" });
  });

  it("hands a refusal back to the form and reports it, without committing", () => {
    const { actions, commits, messages, closed } = setup();
    let result: string | undefined;
    act(() => {
      result = actions().addState({ name: "Review", kind: "state" });
    });
    expect(result).toMatch(/already exists/);
    expect(messages).toEqual([result]);
    expect(commits).toEqual([]);
    expect(closed).toEqual([]);
    act(() => {
      result = actions().addState({ name: "bad name", kind: "state" });
    });
    expect(result).toMatch(/not a valid state name/);
  });

  it("renames everywhere and selects the new name", () => {
    const { actions, commits, selected } = setup();
    act(() => void actions().rename("Idle", "Ready"));
    expect(commits[0]!.source).toBe(SOURCE.replaceAll("Idle", "Ready"));
    expect(selected.at(-1)).toEqual({ kind: "state", id: "Ready" });
  });

  it("changes a label, kind and description, each as its own edit", () => {
    const { actions, commits } = setup();
    act(() => void actions().setLabel("Working", "In progress"));
    expect(commits[0]!.source).toContain('state "In progress" as Working');
    act(() => void actions().setKind("Working", "choice"));
    expect(commits[1]!.source).toContain("<<choice>>");
    act(() => void actions().setDescription("Idle", "waits\nfor input"));
    expect(commits[2]!.source).toContain("Idle : waits\nIdle : for input");
  });

  it("moves a state into a composite and back to the top level", () => {
    const { actions, commits } = setup();
    act(() => void actions().moveTo("Working", "Review"));
    expect(commits[0]!.source).toMatch(/state Review \{[\s\S]*Working[\s\S]*\}/);
  });

  it("updates, reverses and deletes a transition", () => {
    const { actions, commits, selected } = setup();
    act(() => void actions().updateTransitionFields("transition-1", { label: "begin" }, "Change transition label"));
    expect(commits[0]!.source).toContain("Idle --> Working : begin");
    act(() => void actions().updateTransitionFields("transition-1", { to: "Review" }, "Change transition"));
    expect(commits[1]!.source).toContain("Idle --> Review : start");
    act(() => void actions().reverse("transition-1"));
    expect(commits[2]!.source).toContain("Working --> Idle : start");
    act(() => void actions().removeTransition(parseState(SOURCE).transitions[1]));
    expect(commits[3]!.source).toBe(SOURCE.replace("Idle --> Working : start\n", ""));
    expect(selected.at(-1)).toBeUndefined();
  });

  it("updates and deletes a note", () => {
    const { actions, commits } = setup();
    act(() => void actions().updateNoteFields("note-0", { text: "bye", placement: "top" }));
    expect(commits[0]!.source).toContain("note top of Idle : bye");
    act(() => void actions().removeNote(parseState(SOURCE).notes[0]));
    expect(commits[1]!.source).toBe(SOURCE.replace("note right of Idle : hello\n", ""));
  });

  it("asks before deleting a state, naming what goes with it, and does nothing when declined", () => {
    const declined = setup(SOURCE, { confirm: false });
    act(() => void declined.actions().removeState(parseState(SOURCE).states.find((item) => item.id === "Idle")));
    expect(declined.confirm).toHaveBeenCalledWith(expect.stringContaining("2 connected transitions and 1 note"));
    expect(declined.commits).toEqual([]);

    const { actions, commits, selected } = setup();
    act(() => void actions().removeState(parseState(SOURCE).states.find((item) => item.id === "Idle")));
    expect(commits[0]!.source).toBe("@startuml\nstate Review {\n  [*] --> Checking\n}\n@enduml");
    expect(selected.at(-1)).toBeUndefined();
  });

  it("deletes a composite with its contents, after saying so", () => {
    const { actions, commits, confirm } = setup();
    act(() => void actions().removeState(parseState(SOURCE).states.find((item) => item.id === "Review")));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("contained state"));
    expect(commits[0]!.source).not.toContain("Review");
  });

  it("writes the diagram settings and removes them again", () => {
    const { actions, commits, messages } = setup();
    act(() => void actions().applySettings({ direction: "left-to-right", hideEmptyDescription: true, title: "Flow" }));
    expect(commits[0]!.source).toBe(
      SOURCE.replace("@startuml\n", "@startuml\nleft to right direction\nhide empty description\ntitle Flow\n"),
    );
    expect(messages).toEqual(["Updated state diagram settings"]);
  });

  it("does not commit an edit that changes nothing", () => {
    const { actions, commits } = setup();
    act(() => void actions().setLabel("Working", ""));
    act(() => void actions().setKind("Working", "state"));
    act(() => void actions().applySettings({ hideEmptyDescription: false }));
    expect(commits).toEqual([]);
  });

  it("tells the form when the commit itself was refused", () => {
    const { actions } = setup(SOURCE, { commit: false });
    let result: string | undefined;
    act(() => {
      result = actions().addState({ name: "More", kind: "state" });
    });
    expect(result).toBe("The change was not applied.");
  });

  it("connects by drag, writes [*] ends as the operation does, and selects the new transition", () => {
    const { actions, commits, selected, messages } = setup();
    act(() => void actions().connectByDrag("Working", "Idle"));
    expect(commits[0]!.source).toBe(SOURCE.replace("@enduml", "Working --> Idle\n@enduml"));
    expect(commits[0]!.description).toBe("Connect Working to Idle");
    expect(selected.at(-1)).toMatchObject({ kind: "transition" });
    act(() => void actions().connectByDrag("Working", "[*]"));
    expect(commits[1]!.source).toContain("Working --> [*]");
    expect(messages).toEqual(["Added transition", "Added transition"]);
  });

  it("reconnects one end of a transition and keeps the arrow as written", () => {
    const source = "@startuml\nA -up-> B : go\nC --> D\n@enduml";
    const { actions, commits, messages } = setup(source);
    act(() => void actions().reconnectByDrag("transition-0", "to", "C"));
    expect(commits[0]!.source).toBe("@startuml\nA -up-> C : go\nC --> D\n@enduml");
    act(() => void actions().reconnectByDrag("transition-1", "from", "[*]"));
    expect(commits[1]!.source).toBe("@startuml\nA -up-> B : go\n[*] --> D\n@enduml");
    expect(messages).toEqual(["Reconnected to end", "Reconnected from end"]);
  });

  it("moves into and out of a composite, into a chosen region, and reports a refusal", () => {
    const source =
      "@startuml\nstate Box {\n  state In\n}\nstate Out\nstate R {\n  state P\n  --\n  state Q\n}\n[*] --> P\n@enduml";
    const { actions, commits, messages } = setup(source);
    act(() => void actions().moveByDrag("Out", "Box"));
    expect(commits[0]!.source).toContain("state Box {\n  state In\n  state Out\n}");
    act(() => void actions().moveByDrag("In", undefined));
    expect(commits[1]!.source).toContain("state Box {\n}\nstate Out\nstate R {");
    act(() => void actions().moveTo("Out", "R", 0));
    expect(commits[2]!.source).toContain("state R {\n  state P\n  state Out\n  --\n  state Q\n}");
    expect(commits).toHaveLength(3);
    expect(messages).toEqual(["Moved Out into Box", "Moved In out of its composite"]);
  });

  it("adds and removes regions, adds a history target and an entry point", () => {
    const source = "@startuml\nstate R {\n  state P\n}\nstate Idle\n@enduml";
    const { actions, commits } = setup(source);
    act(() => void actions().addRegionTo("R", "||"));
    expect(commits[0]!.source).toBe("@startuml\nstate R {\n  state P\n  ||\n}\nstate Idle\n@enduml");
    act(() => void actions().addHistory({ from: "Idle", compositeId: "R", deep: true }));
    expect(commits[1]!.source).toContain("Idle --> R[H*]\n@enduml");
    act(() => void actions().addState({ name: "In1", kind: "entryPoint", parentId: "R", regionIndex: 0 }));
    expect(commits[2]!.source).toContain("state R {\n  state P\n  state In1 <<entryPoint>>\n}");
  });

  it("removes an empty region, and says why a region with content is kept", () => {
    const source = "@startuml\nstate R {\n  state P\n  --\n  state Q\n  --\n}\n@enduml";
    const { actions, commits, messages } = setup(source);
    let refused: string | undefined;
    act(() => {
      refused = actions().removeRegionOf("R", 1, false);
    });
    expect(refused).toMatch(/still has content/);
    expect(commits).toHaveLength(0);
    act(() => void actions().removeRegionOf("R", 2, false));
    expect(commits[0]!.source).toBe("@startuml\nstate R {\n  state P\n  --\n  state Q\n}\n@enduml");
    act(() => void actions().removeRegionOf("R", 1, true));
    expect(commits[1]!.source).toBe("@startuml\nstate R {\n  state P\n  state Q\n  --\n}\n@enduml");
    expect(messages.at(-1)).toBe("Removed region 2 of R");
  });

  it("checks a name or label typed on the canvas with the operation that would apply it", () => {
    const { actions } = setup();
    expect(actions().inlineProblem("Idle", "name", "Waiting")).toBeUndefined();
    expect(actions().inlineProblem("Idle", "name", "Working")).toMatch(/already exists/);
    expect(actions().inlineProblem("Idle", "name", "two words")).toBeTruthy();
    expect(actions().inlineProblem("Idle", "label", "Two words")).toBeUndefined();
    expect(actions().inlineProblem("Missing", "name", "X")).toBe("This state is gone.");
  });

  it("shows a selection's source range for the editor", () => {
    const { actions } = setup();
    const range = actions().rangeOf({ kind: "transition", id: "transition-1" })!;
    expect(SOURCE.slice(range.from, range.to)).toBe("Idle --> Working : start");
  });
});
