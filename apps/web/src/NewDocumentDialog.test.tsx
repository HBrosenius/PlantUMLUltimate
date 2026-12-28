// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewDocumentDialog } from "./NewDocumentDialog";
import { STARTER_EXAMPLES } from "./starter-examples";

const bridge = vi.hoisted(() => ({ requestAiDraft: vi.fn(), cancelAiDraft: vi.fn() }));
vi.mock("./features/ai-edits/ai-edit-bridge", () => bridge);

beforeEach(() => {
  localStorage.clear();
  vi.setSystemTime(new Date(2026, 8, 7));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  bridge.requestAiDraft.mockReset();
  bridge.cancelAiDraft.mockReset();
});

function open(props: Partial<Parameters<typeof NewDocumentDialog>[0]> = {}) {
  const handlers = { onChoose: vi.fn(), onChooseExample: vi.fn(), onClose: vi.fn() };
  render(<NewDocumentDialog {...handlers} {...props} />);
  return handlers;
}
const kindButton = (title: string) => screen.getByRole("button", { name: title });
const create = () => screen.getByRole("button", { name: "Create diagram" });

describe("NewDocumentDialog create route", () => {
  it("is a named modal dialog with a Create tab selected and Sequence preselected", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Choose a diagram type" }).getAttribute("aria-modal")).toBe("true");
    // A file dropped on this screen is converted; the drop handler knows the screen by this class.
    expect(screen.getByRole("dialog", { name: "Choose a diagram type" }).className).toContain("new-document-dialog");
    expect(screen.getByRole("heading", { name: "Create a diagram" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Create" }).getAttribute("aria-selected")).toBe("true");
    expect(kindButton("Sequence diagram").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("tab", { name: "Open" })).toBeNull();
  });

  it("marks only the Kanban option as Unofficial, and describes it that way", () => {
    open();
    expect(screen.getAllByText("Unofficial")).toHaveLength(1);
    expect(kindButton("Kanban").getAttribute("aria-describedby")).toBe(screen.getByText("Unofficial").id);
    expect(kindButton("Gantt diagram").getAttribute("aria-describedby")).toBeNull();
  });

  it("creates the chosen kind with the simple starter source and the typed name", () => {
    const { onChoose } = open();
    fireEvent.click(kindButton("Gantt diagram"));
    expect(kindButton("Gantt diagram").getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText(/Diagram name/), { target: { value: "Plan" } });
    fireEvent.click(create());
    expect(onChoose).toHaveBeenCalledTimes(1);
    const [kind, name, source] = onChoose.mock.calls[0] as unknown as [string, string, string];
    expect(kind).toBe("gantt");
    expect(name).toBe("Plan");
    expect(source).toMatch(/^@startgantt/);
  });

  it.each([
    ["gantt", "@startgantt\nProject starts 2026-09-07\n@endgantt"],
    ["wbs", "@startwbs\n* Project\n@endwbs"],
    ["mindmap", "@startmindmap\n* Topic\n@endmindmap"],
    ["activity", "@startuml\nstart\nstop\n@enduml"],
    ["state", "@startuml\n[*] --> Idle\n@enduml"],
    ["sequence", "@startuml\n@enduml"],
    ["class", "@startuml\n@enduml"],
  ])("creates a blank %s diagram from minimal source", (kind, expected) => {
    const { onChoose } = open();
    const title = {
      gantt: "Gantt diagram",
      wbs: "WBS diagram",
      mindmap: "Mindmap",
      activity: "Activity diagram",
      state: "State diagram",
      sequence: "Sequence diagram",
      class: "Class diagram",
    }[kind]!;
    fireEvent.click(kindButton(title));
    fireEvent.change(screen.getByLabelText("Start with"), { target: { value: "blank" } });
    fireEvent.click(create());
    expect(onChoose).toHaveBeenCalledWith(kind, "", expected);
  });

  it("creates a blank C4 diagram for the chosen level", () => {
    const { onChoose } = open();
    fireEvent.click(kindButton("C4 diagram"));
    fireEvent.change(screen.getByLabelText("Start with"), { target: { value: "blank" } });
    fireEvent.change(screen.getByLabelText("C4 diagram type"), { target: { value: "component" } });
    fireEvent.click(create());
    expect(onChoose).toHaveBeenCalledWith("c4", "", "@startuml\n!include <C4/C4_Component>\n@enduml");
  });

  it("uses the C4 level's own starter, and a deliverable-bearing WBS starter", () => {
    const { onChoose } = open();
    fireEvent.click(kindButton("WBS diagram"));
    fireEvent.click(create());
    expect(onChoose).toHaveBeenLastCalledWith("wbs", "", "@startwbs\n* Project\n** Deliverable\n@endwbs");
    fireEvent.click(kindButton("C4 diagram"));
    fireEvent.change(screen.getByLabelText("C4 diagram type"), { target: { value: "context" } });
    fireEvent.click(create());
    expect(onChoose.mock.calls.at(-1)![0]).toBe("c4");
    expect(onChoose.mock.calls.at(-1)![2]).toContain("@startuml");
  });

  it("drafts with AI from a description: blank source, and the request goes to the AI flow", () => {
    const { onChoose } = open();
    const draft = screen.getByRole("button", { name: "Create and draft with AI" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(/Describe it/), { target: { value: "  customers order food  " } });
    fireEvent.click(draft);
    expect(bridge.requestAiDraft).toHaveBeenCalledWith({ description: "customers order food", kind: "sequence" });
    expect(onChoose).toHaveBeenCalledWith("sequence", "", "@startuml\n@enduml");
  });

  it("offers the AI draft without a description, for somebody who only has material", () => {
    const { onChoose } = open();
    expect(screen.getByText(/add code, an OpenAPI description, SQL or an image in the next/)).toBeTruthy();
    const draft = screen.getByRole("button", { name: "Create and draft with AI" }) as HTMLButtonElement;
    expect(draft.disabled).toBe(false);
    fireEvent.click(draft);
    expect(bridge.requestAiDraft).toHaveBeenCalledWith({ description: "", kind: "sequence" });
    // The starter is the blank one, not the sample content.
    expect(onChoose).toHaveBeenCalledWith("sequence", "", "@startuml\n@enduml");
  });

  it("does not ask for a draft from plain Create diagram", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Create diagram" }));
    expect(bridge.requestAiDraft).not.toHaveBeenCalled();
  });

  it("closes through Cancel, and on a press on the backdrop but not inside the dialog", () => {
    const { onClose } = open();
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("NewDocumentDialog tabs", () => {
  it("shows the Open tab only when there is something to open, and navigates tabs with the keyboard", () => {
    const onOpen = vi.fn();
    const onOpenRecent = vi.fn();
    open({ onOpen, onOpenRecent });
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(["Create", "Open", "Examples"]);
    const list = screen.getByRole("tablist", { name: "Start options" });
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Open" }).getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Open" }));
    fireEvent.click(screen.getByRole("button", { name: "Open file…" }));
    expect(onOpen).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Recent files & import…" }));
    expect(onOpenRecent).toHaveBeenCalled();
    fireEvent.keyDown(list, { key: "End" });
    expect(screen.getByRole("tab", { name: "Examples" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Create" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Examples" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(list, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Create" }).getAttribute("aria-selected")).toBe("true");
    const ignored = !fireEvent.keyDown(list, { key: "x" });
    expect(ignored).toBe(false);
  });

  it("cycles only between Create and Examples without an Open route", () => {
    open();
    const list = screen.getByRole("tablist");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Examples" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("NewDocumentDialog examples route", () => {
  it("lists the examples of a type, requires one to be picked, and creates it", () => {
    const { onChooseExample } = open();
    fireEvent.click(screen.getByRole("tab", { name: "Examples" }));
    expect((create() as HTMLButtonElement).disabled).toBe(true);
    const gantt = STARTER_EXAMPLES.filter((example) => example.kind === "gantt");
    const first = gantt[0]!;
    fireEvent.click(screen.getByRole("button", { name: new RegExp(first.title) }));
    expect(screen.getByRole("status").textContent).toBe(`Selected: ${first.title}`);
    fireEvent.change(screen.getByLabelText(/Diagram name/), { target: { value: "Mine" } });
    fireEvent.click(create());
    expect(onChooseExample).toHaveBeenCalledWith(first, "Mine");
  });

  it("clears the selected example when the example type changes, and previews every example kind", () => {
    open();
    fireEvent.click(screen.getByRole("tab", { name: "Examples" }));
    const picker = screen.getByLabelText(/Example diagram type/) as HTMLSelectElement;
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(STARTER_EXAMPLES.find((e) => e.kind === "gantt")!.title) }),
    );
    for (const option of Array.from(picker.options)) {
      fireEvent.change(picker, { target: { value: option.value } });
      expect(screen.queryByRole("status")).toBeNull();
      const examples = STARTER_EXAMPLES.filter((example) => example.kind === option.value);
      for (const example of examples)
        expect(screen.getByRole("button", { name: new RegExp(example.title) }).querySelector("svg")).toBeTruthy();
    }
  });

  it("creates from a personal starter chosen in the library", () => {
    localStorage.setItem(
      "plantuml-studio.personal-starters.v1",
      JSON.stringify({
        format: "plantuml-ultimate-starters",
        version: 1,
        starters: [
          {
            id: "p1",
            title: "Login",
            description: "Auth",
            kind: "sequence",
            source: "@startuml\nAlice -> Bob\n@enduml",
          },
        ],
      }),
    );
    const { onChooseExample } = open();
    fireEvent.click(screen.getByRole("tab", { name: "Examples" }));
    expect((create() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Review Login" }));
    fireEvent.click(screen.getByRole("button", { name: "Select starter" }));
    expect(screen.getByRole("status").textContent).toBe("Selected: Login");
    fireEvent.click(create());
    expect(onChooseExample).toHaveBeenCalledWith(
      expect.objectContaining({ id: "p1", kind: "sequence", personal: true }),
      "",
    );
  });
});

describe("NewDocumentDialog adding to the open document", () => {
  const withDocument = (onAddToDocument: Parameters<typeof NewDocumentDialog>[0]["onAddToDocument"]) =>
    open({ onAddToDocument, documentName: "Roadmap.puml" });

  it("defaults to adding to the document and passes name, source and the personal flag", async () => {
    const onAddToDocument = vi.fn(async (_kind: string, _name: string, _source?: string, _preserve?: boolean) => true);
    const { onClose, onChoose } = withDocument(onAddToDocument);
    expect(screen.getByText("Saved with Roadmap.puml.")).toBeTruthy();
    expect((screen.getByLabelText("Create in") as HTMLSelectElement).value).toBe("document");
    fireEvent.click(kindButton("Class diagram"));
    fireEvent.click(create());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAddToDocument).toHaveBeenCalledWith(
      "class",
      "Class diagram",
      expect.stringContaining("@startuml"),
      undefined,
    );
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("names a document diagram after the chosen example", async () => {
    const onAddToDocument = vi.fn(async (_kind: string, _name: string, _source?: string, _preserve?: boolean) => true);
    withDocument(onAddToDocument);
    fireEvent.click(screen.getByRole("tab", { name: "Examples" }));
    const example = STARTER_EXAMPLES.find((e) => e.kind === "gantt")!;
    fireEvent.click(screen.getByRole("button", { name: new RegExp(example.title) }));
    fireEvent.click(create());
    await waitFor(() => expect(onAddToDocument).toHaveBeenCalled());
    expect(onAddToDocument.mock.calls[0]![1]).toBe(example.title);
    expect(onAddToDocument.mock.calls[0]![2]).toBe(example.source);
  });

  it("can create a separate file instead", () => {
    const onAddToDocument = vi.fn(async (_kind: string, _name: string, _source?: string, _preserve?: boolean) => true);
    const { onChoose } = withDocument(onAddToDocument);
    fireEvent.change(screen.getByLabelText("Create in"), { target: { value: "separate" } });
    expect(screen.getByText(/Creates a separate diagram tab/)).toBeTruthy();
    fireEvent.click(create());
    expect(onChoose).toHaveBeenCalled();
    expect(onAddToDocument).not.toHaveBeenCalled();
  });

  it("stays open with a message and cancels a pending AI draft when the document refuses the diagram", async () => {
    const { onClose } = withDocument(vi.fn(async () => false));
    fireEvent.change(screen.getByLabelText(/Describe it/), { target: { value: "orders" } });
    fireEvent.click(screen.getByRole("button", { name: "Create and draft with AI" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The diagram could not be added. Check the document and try again.",
    );
    expect(bridge.cancelAiDraft).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect((create() as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the reason when adding throws, and ignores clicks while busy", async () => {
    let reject!: (error: unknown) => void;
    const onAddToDocument = vi.fn(() => new Promise<boolean>((_, fail) => (reject = fail)));
    const { onClose } = withDocument(onAddToDocument);
    fireEvent.click(create());
    expect((create() as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    fireEvent.click(create());
    expect(onAddToDocument).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => reject(new Error("Document is locked.")));
    expect((await screen.findByRole("alert")).textContent).toBe("Document is locked.");
    cleanup();
    withDocument(vi.fn(async () => Promise.reject("nope")));
    fireEvent.click(create());
    expect((await screen.findByRole("alert")).textContent).toBe("The diagram could not be added.");
  });
});
