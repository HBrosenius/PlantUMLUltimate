// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import type { SequenceSettings } from "../../sequence-settings";
import { parseSequenceSettings } from "../../sequence-settings";
import { useSequenceActions } from "./use-sequence-actions";

const SOURCE = `@startuml
participant Alice
participant Bob as B
note over Alice, B : Hello
activate B
Alice -> B : hello
B --> Alice : hi
deactivate B
@enduml`;

interface Overrides {
  participant?: string;
  message?: number;
  structure?: string;
  confirm?: boolean;
  commitOk?: boolean;
}

function setup(over: Overrides = {}) {
  const document = parseSequence(SOURCE);
  const structures = [...document.fragments, ...document.activations, ...document.notes, ...document.references];
  const commits: Array<{ source: string; description: string }> = [];
  const fns = {
    mapProjectRename: vi.fn(() => Promise.resolve()),
    confirmDelete: vi.fn(() => over.confirm ?? true),
    closeDialog: vi.fn(),
    selectParticipant: vi.fn(),
    selectMessage: vi.fn(),
    selectStructure: vi.fn(),
    reportMessage: vi.fn(),
  };
  const hook = renderHook(() =>
    useSequenceActions({
      source: SOURCE,
      document,
      structures,
      selectedParticipant: over.participant
        ? document.participants.find((item) => (item.alias ?? item.label) === over.participant)
        : undefined,
      selectedMessage: over.message === undefined ? undefined : document.messages[over.message],
      selectedStructure: over.structure ? structures.find((item) => item.id === over.structure) : undefined,
      commitSource: (next, description) => {
        commits.push({ source: next, description });
        return over.commitOk ?? true;
      },
      ...fns,
    }),
  );
  return { actions: () => hook.result.current, commits, document, structures, ...fns };
}

describe("useSequenceActions: adding", () => {
  it("adds a participant, closes the dialog and reports", () => {
    const { actions, commits, closeDialog, reportMessage } = setup();
    act(() => actions().addSequenceParticipant({ kind: "database", label: " Store " }));
    expect(commits[0]!.source).toContain("database");
    expect(commits[0]!.source).toContain("Store");
    expect(commits[0]!.description).toBe("Add database Store");
    expect(closeDialog).toHaveBeenCalledWith("participant");
    expect(reportMessage).toHaveBeenCalledWith("Added database Store");
  });

  it("adds a message", () => {
    const { actions, commits, closeDialog, reportMessage } = setup();
    act(() => actions().addSequenceMessage({ from: "Alice", to: "B", arrow: "->", label: "ping" }));
    expect(commits[0]!.source).toContain("Alice -> B: ping");
    expect(commits[0]!.description).toBe("Add message Alice to B");
    expect(closeDialog).toHaveBeenCalledWith("message");
    expect(reportMessage).toHaveBeenCalledWith("Added message from Alice to B");
  });

  it("adds a structure, and wraps participants for a box", () => {
    const { actions, commits, closeDialog, reportMessage } = setup();
    act(() => actions().addSequenceStructure({ kind: "fragment", fragmentKind: "alt", label: "Ok", elseLabel: "Bad" }));
    expect(commits[0]!.source).toContain("alt Ok\nelse Bad\nend");
    expect(commits[0]!.description).toBe("Add Sequence fragment");
    act(() => actions().addSequenceStructure({ kind: "box", label: "Services", participants: ["B"] }));
    expect(commits[1]!.source).toContain("box Services\nparticipant Bob as B\nend box");
    expect(closeDialog).toHaveBeenCalledWith("structure");
    expect(reportMessage).toHaveBeenLastCalledWith("Added Sequence box");
  });

  it("adds a message by dragging between two participants, using aliases", () => {
    const { actions, commits, document, reportMessage } = setup();
    const id = (label: string) => document.participants.find((item) => item.label === label)!.id;
    act(() => actions().createSequenceMessageByDrag(id("Alice"), id("Bob")));
    expect(commits[0]!.source).toContain("Alice -> B: New message");
    expect(commits[0]!.description).toBe("Connect Alice to Bob");
    expect(reportMessage).toHaveBeenCalledWith("Added message from Alice to Bob");
  });

  it("ignores a drag that ends on nothing", () => {
    const { actions, commits, document } = setup();
    act(() => actions().createSequenceMessageByDrag(document.participants[0]!.id, "ghost"));
    act(() => actions().createSequenceMessageByDrag("ghost", document.participants[0]!.id));
    expect(commits).toEqual([]);
  });
});

describe("useSequenceActions: participants", () => {
  const value = {
    kind: "participant" as const,
    label: "Robert",
    alias: "B",
    color: "",
    stereotype: "",
    spotCharacter: "",
    spotColor: "",
    order: undefined,
  };

  it("updates the selected participant, maps the rename and reselects it by key", () => {
    const { actions, commits, mapProjectRename, selectParticipant, reportMessage } = setup({ participant: "B" });
    act(() => actions().applySequenceParticipant(value));
    expect(commits[0]!.source).toContain("participant Robert as B");
    expect(commits[0]!.description).toBe("Update participant Bob");
    expect(mapProjectRename).toHaveBeenCalledWith(
      "sequence-participant",
      expect.any(Number),
      expect.objectContaining({ symbolKey: "B" }),
      commits[0]!.source,
    );
    expect(selectParticipant).toHaveBeenCalledWith("b");
    expect(reportMessage).toHaveBeenCalledWith("Updated participant Robert");
  });

  it("falls back to the label as the key when no alias is given", () => {
    const { actions, selectParticipant } = setup({ participant: "Alice" });
    act(() => actions().applySequenceParticipant({ ...value, label: "Alicia", alias: "" }));
    expect(selectParticipant).toHaveBeenCalledWith("alicia");
  });

  it("passes an explicit order through", () => {
    const { actions, commits } = setup({ participant: "B" });
    act(() => actions().applySequenceParticipant({ ...value, order: 5 }));
    expect(commits[0]!.source).toContain("order 5");
  });

  it("does nothing without a selected participant", () => {
    const { actions, commits } = setup();
    act(() => actions().applySequenceParticipant(value));
    act(() => actions().removeSequenceParticipant());
    expect(commits).toEqual([]);
  });

  it("deletes after confirmation, naming the connected messages", () => {
    const { actions, commits, confirmDelete, selectParticipant, reportMessage } = setup({ participant: "B" });
    act(() => actions().removeSequenceParticipant());
    expect(confirmDelete).toHaveBeenCalledWith("Delete “Bob” and 2 connected messages?");
    expect(commits[0]!.source).not.toContain("participant Bob");
    expect(commits[0]!.source).not.toContain("hello");
    expect(commits[0]!.description).toBe("Delete participant Bob");
    expect(selectParticipant).toHaveBeenCalledWith(undefined);
    expect(reportMessage).toHaveBeenCalledWith("Deleted participant Bob");
  });

  it("keeps the participant when the user declines", () => {
    const { actions, commits, selectParticipant } = setup({ participant: "B", confirm: false });
    act(() => actions().removeSequenceParticipant());
    expect(commits).toEqual([]);
    expect(selectParticipant).not.toHaveBeenCalled();
  });

  it("reorders a participant before or after another", () => {
    const { actions, commits, document, reportMessage } = setup();
    const [alice, bob] = document.participants;
    act(() => actions().reorderSequenceParticipant(bob!.id, alice!.id));
    expect(commits[0]!.source.indexOf("participant Bob")).toBeLessThan(commits[0]!.source.indexOf("participant Alice"));
    expect(reportMessage).toHaveBeenCalledWith("Moved Bob before Alice");
    act(() => actions().reorderSequenceParticipant(alice!.id, bob!.id, "after"));
    expect(reportMessage).toHaveBeenLastCalledWith("Moved Alice after Bob");
    expect(commits[1]!.description).toBe("Reorder participant Alice");
  });

  it("ignores a reorder with an unknown participant", () => {
    const { actions, commits, document } = setup();
    act(() => actions().reorderSequenceParticipant("ghost", document.participants[0]!.id));
    act(() => actions().reorderSequenceParticipant(document.participants[0]!.id, "ghost"));
    expect(commits).toEqual([]);
  });
});

describe("useSequenceActions: messages", () => {
  const edit = { from: "Alice", to: "B", arrow: "->>", modifiers: "", label: "changed", anchor: "" };

  it("updates the selected message and keeps it selected from the re-parsed source", () => {
    const { actions, commits, selectMessage, reportMessage, document } = setup({ message: 0 });
    act(() => actions().applySequenceMessage(edit));
    expect(commits[0]!.source).toContain("Alice ->> B: changed");
    expect(selectMessage).toHaveBeenCalledWith(
      document.messages[0]!.id,
      expect.objectContaining({ messages: expect.any(Array) }),
    );
    expect(reportMessage).toHaveBeenCalledWith("Updated message");
  });

  it("does not reselect when the commit is refused", () => {
    const { actions, selectMessage, reportMessage } = setup({ message: 0, commitOk: false });
    act(() => actions().applySequenceMessage(edit));
    expect(selectMessage).not.toHaveBeenCalled();
    expect(reportMessage).not.toHaveBeenCalled();
  });

  it("deletes the selected message after confirmation", () => {
    const { actions, commits, confirmDelete, selectMessage } = setup({ message: 0 });
    act(() => actions().removeSequenceMessage());
    expect(confirmDelete).toHaveBeenCalledWith("Delete this message?");
    expect(commits[0]!.source).not.toContain("hello");
    expect(selectMessage).toHaveBeenCalledWith(undefined);
  });

  it("keeps the message when declined or none is selected", () => {
    const declined = setup({ message: 0, confirm: false });
    act(() => declined.actions().removeSequenceMessage());
    const none = setup();
    act(() => none.actions().applySequenceMessage(edit));
    act(() => none.actions().removeSequenceMessage());
    expect(declined.commits).toEqual([]);
    expect(none.commits).toEqual([]);
  });

  it("reorders a message and clears the selection", () => {
    const { actions, commits, document, selectMessage, reportMessage } = setup();
    const [first, second] = document.messages;
    act(() => actions().reorderSequenceMessage(second!.id, first!.id));
    expect(commits[0]!.source.indexOf("hi")).toBeLessThan(commits[0]!.source.indexOf("hello"));
    expect(selectMessage).toHaveBeenCalledWith(undefined);
    expect(reportMessage).toHaveBeenCalledWith("Reordered message");
    act(() => actions().reorderSequenceMessage(first!.id, "ghost"));
    expect(commits).toHaveLength(1);
  });

  it("reorders across messages and structures, but skips a no-op", () => {
    const { actions, commits, document, structures, selectMessage, selectStructure, reportMessage } = setup();
    const note = structures.find((item) => item.id.startsWith("note-"))!;
    act(() => actions().reorderSequenceTimeline(note.id, document.messages[1]!.id, "after"));
    expect(commits[0]!.description).toBe("Reorder Sequence element");
    expect(selectMessage).toHaveBeenCalledWith(undefined);
    expect(selectStructure).toHaveBeenCalledWith(undefined);
    expect(reportMessage).toHaveBeenCalledWith("Moved Sequence element after target");
    act(() => actions().reorderSequenceTimeline(note.id, note.id));
    act(() => actions().reorderSequenceTimeline("ghost", note.id));
    expect(commits).toHaveLength(1);
  });

  it("changes the sender or recipient of a message", () => {
    const { actions, commits, document, reportMessage } = setup();
    const alice = document.participants[0]!;
    act(() => actions().reconnectSequenceMessage(document.messages[0]!.id, "to", alice.id));
    expect(commits[0]!.source).toContain("Alice -> Alice: hello");
    expect(commits[0]!.description).toBe("Reconnect message to");
    expect(reportMessage).toHaveBeenCalledWith("Changed message recipient to Alice");
    act(() => actions().reconnectSequenceMessage(document.messages[0]!.id, "from", document.participants[1]!.id));
    expect(reportMessage).toHaveBeenLastCalledWith("Changed message sender to Bob");
    act(() => actions().reconnectSequenceMessage("ghost", "to", alice.id));
    act(() => actions().reconnectSequenceMessage(document.messages[0]!.id, "to", "ghost"));
    expect(commits).toHaveLength(2);
  });

  it("connects a message end to the diagram edge or marks it lost", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().externalizeSequenceMessage(document.messages[0]!.id, "from", "["));
    expect(commits[0]!.source).toContain("[-> B: hello");
    expect(commits[0]!.description).toBe("Reconnect message to diagram edge");
    expect(reportMessage).toHaveBeenCalledWith("Connected message to diagram edge");
    act(() => actions().externalizeSequenceMessage(document.messages[0]!.id, "to", "?"));
    expect(reportMessage).toHaveBeenLastCalledWith("Marked message as lost");
    act(() => actions().externalizeSequenceMessage("ghost", "to", "]"));
    expect(commits).toHaveLength(2);
  });
});

describe("useSequenceActions: structures", () => {
  it("updates the selected structure", () => {
    const { actions, commits, structures, reportMessage } = setup({ structure: "note-0" });
    expect(structures.some((item) => item.id === "note-0")).toBe(true);
    act(() =>
      actions().applySequenceStructure({ kind: "note", placement: "over", participants: ["Alice"], text: "Edited" }),
    );
    expect(commits[0]!.source).toContain("note over Alice: Edited");
    expect(commits[0]!.description).toBe("Update Sequence note");
    expect(reportMessage).toHaveBeenCalledWith("Updated Sequence note");
  });

  it("deletes the selected structure after confirmation", () => {
    const { actions, commits, confirmDelete, selectStructure, reportMessage } = setup({ structure: "note-0" });
    act(() => actions().removeSequenceStructure());
    expect(confirmDelete).toHaveBeenCalledWith("Delete this Sequence structure?");
    expect(commits[0]!.source).not.toContain("Hello");
    expect(selectStructure).toHaveBeenCalledWith(undefined);
    expect(reportMessage).toHaveBeenCalledWith("Deleted Sequence structure");
  });

  it("does nothing without a selection, or when declined", () => {
    const none = setup();
    act(() => none.actions().applySequenceStructure({ kind: "return", label: "x" }));
    act(() => none.actions().removeSequenceStructure());
    const declined = setup({ structure: "note-0", confirm: false });
    act(() => declined.actions().removeSequenceStructure());
    expect(none.commits).toEqual([]);
    expect(declined.commits).toEqual([]);
  });

  it("attaches a note end to another participant", () => {
    const { actions, commits, document, reportMessage } = setup();
    act(() => actions().reconnectSequenceElement("note-0", 0, document.participants[1]!.id));
    expect(commits[0]!.source).toContain("note over B, B: Hello");
    expect(commits[0]!.description).toBe("Reconnect Sequence element");
    expect(reportMessage).toHaveBeenCalledWith("Attached Sequence element to Bob");
  });

  it("skips a reconnect that names something unknown", () => {
    const { actions, commits, document } = setup();
    act(() => actions().reconnectSequenceElement("ghost", 0, document.participants[0]!.id));
    act(() => actions().reconnectSequenceElement("note-0", 0, "ghost"));
    expect(commits).toEqual([]);
  });
});

describe("useSequenceActions: settings", () => {
  it("writes changed settings as one commit", () => {
    const { actions, commits, reportMessage } = setup();
    const settings: SequenceSettings = { ...parseSequenceSettings(SOURCE), title: "Login flow" };
    act(() => actions().applySequenceSettings(settings));
    expect(commits[0]!.source).toContain("title Login flow");
    expect(commits[0]!.description).toBe("Update Sequence settings");
    expect(reportMessage).toHaveBeenCalledWith("Updated Sequence settings");
  });

  it("commits nothing when the settings are unchanged", () => {
    const { actions, commits } = setup();
    act(() => actions().applySequenceSettings(parseSequenceSettings(SOURCE)));
    expect(commits).toEqual([]);
  });
});
