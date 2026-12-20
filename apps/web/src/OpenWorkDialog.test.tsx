// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

const files = vi.hoisted(() => ({
  recent: [{ id: "file", fileName: "missing.puml", destination: "diagram" }] as Array<Record<string, unknown>>,
  removeRecentFile: vi.fn(async (_id: string) => {}),
  readRecentHandle: vi.fn(async (_entry: unknown): Promise<unknown> => ({})),
  readDocumentBytes: vi.fn(async (_handle: unknown): Promise<unknown> => {
    throw new DOMException("Missing", "NotFoundError");
  }),
  openDocumentFile: vi.fn(async (): Promise<unknown> => undefined),
  readDocumentFile: vi.fn(async (_file: File): Promise<unknown> => undefined),
}));
vi.mock("./recent-files", () => ({
  loadRecentFiles: async () => files.recent,
  readRecentHandle: files.readRecentHandle,
  removeRecentFile: files.removeRecentFile,
}));
vi.mock("./file-service", () => ({
  readDocumentBytes: files.readDocumentBytes,
  openDocumentFile: files.openDocumentFile,
  readDocumentFile: files.readDocumentFile,
}));
// The link decoder is tested on its own and needs real stream decompression, which jsdom lacks.
const link = vi.hoisted(() => ({ decode: vi.fn() }));
vi.mock("./render/diagram-link-decode", () => ({ decodeDiagramLink: link.decode }));
import { OpenWorkDialog } from "./OpenWorkDialog";

const PUML = "@startuml\nAlice -> Bob\n@enduml\n";
const legacy = (source: string, fileName = "a.puml") => ({
  kind: "legacy" as const,
  source,
  bytes: new TextEncoder().encode(source),
  fileName,
  size: source.length,
  lastModified: 0,
});

beforeEach(() => {
  files.recent = [{ id: "file", fileName: "missing.puml", destination: "diagram" }];
  files.removeRecentFile.mockClear();
  files.readRecentHandle.mockClear();
  files.readDocumentBytes.mockImplementation(async () => {
    throw new DOMException("Missing", "NotFoundError");
  });
  files.openDocumentFile.mockReset().mockResolvedValue(undefined);
  files.readDocumentFile.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

it("offers recovery for moved files without opening or altering work", async () => {
  const open = vi.fn();
  const close = vi.fn();
  render(<OpenWorkDialog onOpen={open} onClose={close} />);
  fireEvent.click(await screen.findByRole("button", { name: "missing.puml" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("file was moved");
  expect(screen.getByRole("button", { name: "Locate file…" })).toBeVisible();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
});
it("validates source before calling the shared opening route", async () => {
  const open = vi.fn();
  render(<OpenWorkDialog onOpen={open} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("PlantUML source"), { target: { value: "missing envelope" } });
  fireEvent.click(screen.getByRole("button", { name: "Import source" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Import one PlantUML diagram");
  expect(open).not.toHaveBeenCalled();
});

it("is a named modal dialog; Import stays disabled until there is source, then detects its kind", () => {
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  expect(screen.getByRole("dialog", { name: "Open existing work" })).toHaveAttribute("aria-modal", "true");
  const submit = screen.getByRole("button", { name: "Import source" });
  expect(submit).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Paste a complete diagram");
  fireEvent.change(screen.getByLabelText("PlantUML source"), { target: { value: PUML } });
  expect(submit).toBeEnabled();
  expect(screen.getByRole("status")).toHaveTextContent("Detected sequence diagram");
});

it("imports pasted source as a diagram tab, or as a document when asked", async () => {
  const onOpen = vi.fn(async () => true);
  const onClose = vi.fn();
  render(<OpenWorkDialog onOpen={onOpen} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("PlantUML source"), { target: { value: PUML } });
  fireEvent.change(screen.getByLabelText("Open as"), { target: { value: "document" } });
  fireEvent.click(screen.getByRole("button", { name: "Import source" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "legacy", source: PUML, fileName: "imported.puml", importedSource: true }),
    "document",
  );
});

it("keeps the dialog open and says so when opening is cancelled", async () => {
  const onClose = vi.fn();
  render(<OpenWorkDialog onOpen={async () => false} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("PlantUML source"), { target: { value: PUML } });
  fireEvent.click(screen.getByRole("button", { name: "Import source" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Opening was cancelled or could not finish");
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Import source" })).toBeEnabled();
});

it("opens a chosen file, and says nothing when the picker is dismissed", async () => {
  const onOpen = vi.fn(async () => true);
  const onClose = vi.fn();
  render(<OpenWorkDialog onOpen={onOpen} onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  await waitFor(() => expect(files.openDocumentFile).toHaveBeenCalled());
  expect(onOpen).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
  files.openDocumentFile.mockResolvedValue({ ...legacy(PUML), fileName: "x.puml" });
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ fileName: "x.puml" }), "diagram");
});

it("explains denied access and other failures", async () => {
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  files.openDocumentFile.mockRejectedValueOnce(new DOMException("no", "NotAllowedError"));
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("File access was denied");
  files.openDocumentFile.mockRejectedValueOnce(new Error("The file is too big."));
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The file is too big."));
  files.openDocumentFile.mockRejectedValueOnce("odd");
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Could not open this file"));
});

it("rejects a legacy file that is not a diagram, but offers conversion for a Mermaid one", async () => {
  const onOpen = vi.fn(async () => true);
  render(<OpenWorkDialog onOpen={onOpen} onClose={vi.fn()} />);
  files.openDocumentFile.mockResolvedValueOnce(legacy("just some text", "notes.puml"));
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Import one PlantUML diagram");
  files.openDocumentFile.mockResolvedValueOnce(legacy("flowchart TD\n  A --> B\n", "chart.mmd"));
  fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
  expect(await screen.findByText(/This is a Mermaid/)).toBeInTheDocument();
  expect(screen.getByLabelText("PlantUML source")).toHaveValue("flowchart TD\n  A --> B\n");
  expect(onOpen).not.toHaveBeenCalled();
});

it("reopens a recent file to its remembered destination", async () => {
  files.recent = [{ id: "r1", fileName: "plan.pumlu", destination: "document", handle: {} }];
  files.readDocumentBytes.mockResolvedValue({ ...legacy(PUML), fileName: "plan.pumlu" });
  const onOpen = vi.fn(async () => true);
  const onClose = vi.fn();
  render(<OpenWorkDialog onOpen={onOpen} onClose={onClose} />);
  expect(await screen.findByText(/Document · File reference/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "plan.pumlu" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ fileName: "plan.pumlu" }), "document");
});

it("says when a recent file has no reference, and removes entries from the list", async () => {
  files.recent = [{ id: "r1", fileName: "old.puml", destination: "diagram" }];
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  expect(await screen.findByText(/Diagram · Locate file to reopen/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove old.puml from recent files" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "old.puml" })).toBeNull());
  expect(files.removeRecentFile).toHaveBeenCalledWith("r1");
  expect(screen.getByText(/No recent files yet/)).toBeInTheDocument();
});

it("forgets a failed recovery when its entry is removed", async () => {
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "missing.puml" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Remove missing.puml from recent files" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Locate file…" })).toBeNull());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("locates a file again for the remembered destination", async () => {
  files.recent = [{ id: "r1", fileName: "moved.pumlu", destination: "document" }];
  files.readDocumentBytes.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
  const onOpen = vi.fn(async () => true);
  render(<OpenWorkDialog onOpen={onOpen} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "moved.pumlu" }));
  await screen.findByRole("alert");
  files.openDocumentFile.mockResolvedValue({ ...legacy(PUML), fileName: "moved.pumlu" });
  fireEvent.click(screen.getByRole("button", { name: "Locate file…" }));
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith(expect.anything(), "document"));
});

it("accepts one dropped diagram file, and refuses anything else", async () => {
  const onOpen = vi.fn(async () => true);
  render(<OpenWorkDialog onOpen={onOpen} onClose={vi.fn()} />);
  const area = screen.getByRole("region", { name: "Drop PlantUML files" });
  const drop = (names: string[]) =>
    fireEvent.drop(area, { dataTransfer: { files: names.map((name) => new File(["x"], name)) } });
  drop(["a.txt"]);
  expect(await screen.findByRole("alert")).toHaveTextContent("Drop one .puml");
  drop(["a.puml", "b.puml"]);
  expect(files.readDocumentFile).not.toHaveBeenCalled();
  files.readDocumentFile.mockResolvedValue(legacy(PUML, "a.puml"));
  drop(["a.puml"]);
  await waitFor(() => expect(onOpen).toHaveBeenCalled());
  const dragOver = { dataTransfer: { dropEffect: "" } };
  fireEvent.dragOver(area, dragOver);
  expect(dragOver.dataTransfer.dropEffect).toBe("copy");
});

it("decodes a pasted plantuml.com link in the browser, without fetching it", async () => {
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);
  link.decode.mockResolvedValue({ service: "plantuml.com", source: "@startuml\nBob -> Alice : hello\n@enduml\n" });
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  await act(async () => {
    fireEvent.change(screen.getByLabelText("PlantUML source"), {
      target: { value: "https://www.plantuml.com/plantuml/uml/SyfFKj2rKt3CoKnELR1Io4ZDoSa70000" },
    });
  });
  await waitFor(() =>
    expect(screen.getByLabelText("PlantUML source")).toHaveValue("@startuml\nBob -> Alice : hello\n@enduml\n"),
  );
  expect(screen.getByRole("status")).toHaveTextContent("Detected a plantuml.com link");
  expect(fetchSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("reports a link that cannot be decoded", async () => {
  link.decode.mockRejectedValue(new Error("The link has characters PlantUML never produces."));
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  await act(async () => {
    fireEvent.change(screen.getByLabelText("PlantUML source"), {
      target: { value: "https://www.plantuml.com/plantuml/svg/!!!notencoded!!!" },
    });
  });
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("characters PlantUML never produces"));
});

it("says which pasted Mermaid diagrams cannot be converted yet", async () => {
  render(<OpenWorkDialog onOpen={vi.fn()} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("PlantUML source"), { target: { value: "flowchart TD\n  A --> B\n" } });
  expect(await screen.findByText(/This is a Mermaid/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Convert from Mermaid" })).toBeNull();
});

it("offers to convert pasted Mermaid source", async () => {
  const onOpen = vi.fn(async () => true);
  const onClose = vi.fn();
  render(<OpenWorkDialog onOpen={onOpen} onClose={onClose} />);
  fireEvent.change(screen.getByLabelText("PlantUML source"), {
    target: { value: "sequenceDiagram\n  Alice->>Bob: hi\n" },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Convert from Mermaid" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalled();
});
