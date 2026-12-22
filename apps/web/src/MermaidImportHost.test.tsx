// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pendingMermaidReports } from "./mermaid-events";
import { MermaidImportHost } from "./MermaidImportHost";
import { useDialogFocus } from "./use-dialog-focus";

const SEQUENCE = "sequenceDiagram\n  Alice->>Bob: Hi";

function setup() {
  const onOpen = vi.fn(async () => true);
  const closeNewDocumentDialog = vi.fn();
  render(
    <>
      <div className="cm-editor">
        <div className="cm-content" data-testid="content" />
      </div>
      <MermaidImportHost onOpen={onOpen} closeNewDocumentDialog={closeNewDocumentDialog} />
    </>,
  );
  return { onOpen, closeNewDocumentDialog, content: screen.getByTestId("content") };
}

/** Drops on `target`; returns whether the page would still handle the event itself. */
function drop(target: Element, files: File[], seen = vi.fn()) {
  target.addEventListener("drop", seen, { once: true });
  return { passed: fireEvent.drop(target, { dataTransfer: { files } }), seen };
}

const mmd = (text = SEQUENCE, name = "talk.mmd") => new File([text], name);

beforeEach(() => void pendingMermaidReports.splice(0));
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

it("converts one dropped Mermaid file, keeping the editor from seeing the drop", async () => {
  const { onOpen, content } = setup();
  const dragend = vi.fn();
  content.addEventListener("dragend", dragend);
  const { passed, seen } = drop(content, [mmd()]);
  expect(passed).toBe(false);
  expect(seen).not.toHaveBeenCalled();
  await waitFor(() => expect(dragend).toHaveBeenCalled());
  await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ fileName: "talk.puml", importedSource: true }));
  expect(onOpen.mock.calls[0]).not.toContainEqual(expect.objectContaining({ handle: expect.anything() }));
  expect((await screen.findByTestId("mermaid-report")).textContent).toContain("talk.puml");
});

it.each([
  ["several files", [mmd(), mmd(SEQUENCE, "two.mermaid")], /one Mermaid \(\.mmd\) file at a time/],
  ["a mixed drop", [mmd(), new File(["x"], "a.png")], /one Mermaid \(\.mmd\) file at a time/],
  ["an empty file", [mmd("")], /talk\.mmd: The file is empty/],
  ["a file that is not Mermaid", [mmd("hello")], /not a Mermaid diagram/],
  ["an unsupported kind", [mmd('pie\n "a" : 1')], /pie diagram/],
  ["a file that is too large", [mmd("x".repeat(500_001))], /talk\.mmd: .*500 kB/],
  [
    "a file that is not text",
    [new File([new Uint8Array([0xff, 0xfe, 0xfd])], "talk.mmd")],
    /could not be read as text/,
  ],
])("says why nothing is opened for %s", async (_name, files, message) => {
  const { onOpen, closeNewDocumentDialog, content } = setup();
  expect(drop(content, files).passed).toBe(false);
  const failure = await screen.findByRole("alert");
  expect(failure.textContent).toMatch(message);
  expect(onOpen).not.toHaveBeenCalled();
  expect(closeNewDocumentDialog).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("alert")).toBeNull();
});

/** A modal dialog as the app has them; `startScreen` is the one that takes no files itself. */
function modal(startScreen = false) {
  const dialog = document.body.appendChild(document.createElement("div"));
  dialog.setAttribute("aria-modal", "true");
  if (startScreen) dialog.className = "new-document-dialog";
  return dialog;
}

it("converts a file dropped on the start screen and asks for the screen to close", async () => {
  const { onOpen, closeNewDocumentDialog } = setup();
  expect(drop(modal(true), [mmd()]).passed).toBe(false);
  await waitFor(() => expect(closeNewDocumentDialog).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalledTimes(1);
});

it("keeps a start screen holding typed text in front of the converted document", async () => {
  const { onOpen, closeNewDocumentDialog } = setup();
  const screenWithName = modal(true);
  screenWithName.innerHTML = '<input value="Roadmap">';
  drop(screenWithName, [mmd()]);
  await screen.findByTestId("mermaid-report");
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(closeNewDocumentDialog).not.toHaveBeenCalled();
});

it("keeps the start screen open for a refused file, with a message that can be dismissed", async () => {
  const { closeNewDocumentDialog } = setup();
  drop(modal(true), [mmd("hello")]);
  expect((await screen.findByRole("alert")).textContent).toContain("talk.mmd");
  expect(closeNewDocumentDialog).not.toHaveBeenCalled();
});

/** The app's own dialog focus handling: it makes the rest of the page inert and keeps Tab inside itself. */
function StartScreen() {
  const root = useRef<HTMLDivElement>(null);
  useDialogFocus(root, () => undefined);
  return (
    <div ref={root} className="new-document-dialog" role="dialog" aria-modal="true">
      <button type="button">Create</button>
    </div>
  );
}

const focused = () => document.activeElement?.textContent;

it("focuses Dismiss for a failure on the start screen and gives the focus back", async () => {
  render(<StartScreen />);
  const create = screen.getByRole("button", { name: "Create" });
  await waitFor(() => expect(document.activeElement).toBe(create));
  setup();
  drop(create, [mmd("hello")]);
  await waitFor(() => expect(focused()).toBe("Dismiss"));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(document.activeElement).toBe(create);
});

it("keeps the dialog's Tab trap: Tab from Dismiss returns into the start screen", async () => {
  render(<StartScreen />);
  setup();
  const create = screen.getByRole("button", { name: "Create" });
  // jsdom lays nothing out; the trap skips buttons without a box.
  create.getClientRects = () => [{}] as unknown as DOMRectList;
  drop(create, [mmd("hello")]);
  await waitFor(() => expect(focused()).toBe("Dismiss"));
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  expect(focused()).toBe("Create");
});

it("stays reachable when the start screen opens after the message, as on a cold start", async () => {
  pendingMermaidReports.push({ failure: "cold.mmd: refused" });
  setup();
  const alert = await screen.findByRole("alert");
  expect(focused()).not.toBe("Dismiss");
  render(<StartScreen />);
  await waitFor(() => expect(focused()).toBe("Dismiss"));
  expect(alert.hasAttribute("inert")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(focused()).toBe("Create");
});

it("leaves the focus alone when no dialog is open", async () => {
  const { content } = setup();
  drop(content, [mmd("hello")]);
  await screen.findByRole("alert");
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(document.activeElement).toBe(document.body);
});

it("shows every failure before the reports, then each report, as they are dismissed", async () => {
  pendingMermaidReports.push(
    { kind: "sequence", fileName: "one.puml", dropped: [] },
    { failure: "bad.mmd: refused" },
    { failure: "worse.mmd: refused" },
    { kind: "gantt", fileName: "two.puml", dropped: [] },
  );
  setup();
  await screen.findByRole("alert");
  for (const next of ["worse.mmd", "bad.mmd", "two.puml", "one.puml"]) {
    expect(screen.getByRole(next.endsWith(".mmd") ? "alert" : "status").textContent).toContain(next);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  }
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
});

it.each([
  ["PlantUML and image files", [new File(["x"], "a.puml"), new File(["x"], "a.png")]],
  ["dragged text or diagram elements", []],
])("leaves %s alone", (_name, files) => {
  const { content } = setup();
  const { passed, seen } = drop(content, files);
  expect(passed).toBe(true);
  expect(seen).toHaveBeenCalled();
});

it("leaves a drop to any other modal dialog, also one above the start screen", () => {
  const { content } = setup();
  modal(true);
  const dialog = modal();
  const { passed, seen } = drop(dialog, [mmd()]);
  expect(passed).toBe(true);
  expect(seen).toHaveBeenCalled();
  expect(drop(content, [mmd()]).passed).toBe(true);
});

it("shows reports announced before it mounted, newest first, until each is dismissed", async () => {
  pendingMermaidReports.push(
    { kind: "sequence", fileName: "one.puml", dropped: [] },
    { kind: "gantt", fileName: "two.puml", dropped: [] },
  );
  setup();
  const report = await screen.findByTestId("mermaid-report");
  expect(report.textContent).toContain("two.puml");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.getByTestId("mermaid-report").textContent).toContain("one.puml");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByTestId("mermaid-report")).toBeNull();
});

it("shows a report that arrives while the panel is already open", async () => {
  const { content } = setup();
  drop(content, [mmd()]);
  await screen.findByTestId("mermaid-report");
  drop(content, [mmd(SEQUENCE, "second.mmd")]);
  await waitFor(() => expect(screen.getByTestId("mermaid-report").textContent).toContain("second.puml"));
});
