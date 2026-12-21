// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VersionHistoryDialog } from "./VersionHistoryDialog";
import type { DocumentVersion } from "./workspace-storage";

const renderer = vi.hoisted(() => ({
  state: { status: "idle" } as { status: string; result?: { svg?: string; error?: string } },
}));
vi.mock("./render/use-renderer", () => ({ useRenderer: () => renderer.state }));

const BEFORE = "@startgantt\n[A] lasts 2 days\n\n[A] is 0% complete\n@endgantt";
const AFTER = BEFORE.replace("2 days", "3 days").replace("0%", "20%");

const version = (id: string, patch: Partial<DocumentVersion> = {}): DocumentVersion => ({
  id,
  historyId: "history",
  source: BEFORE,
  sourceHash: id,
  fileName: "plan.pumlu",
  diagramKind: "gantt",
  createdAt: "2026-10-10T00:00:00Z",
  reason: "manual",
  label: id,
  pinned: false,
  ...patch,
});

function setup(
  extra: Record<string, unknown> = {},
  versions = [version("base"), version("proposal", { source: AFTER })],
) {
  const props = {
    versions,
    currentSource: BEFORE,
    diagramKind: "gantt" as const,
    fileName: "plan.pumlu",
    onCreate: vi.fn(async (label: string) => version("created", { label })),
    onRestore: vi.fn(async () => {}),
    onUpdate: vi.fn(async () => {}),
    onDelete: vi.fn(async () => {}),
    onSetBaseline: vi.fn(async () => {}),
    onApplyReview: vi.fn(async () => true),
    onClose: vi.fn(),
    ...extra,
  };
  const view = render(<VersionHistoryDialog {...props} />);
  return { props, view };
}

const pick = (name: string) => fireEvent.change(screen.getByLabelText("Compare with"), { target: { value: name } });
const view = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

function upload(label: string, content: string | Error, size?: number, name = "other.puml") {
  const file = new File([typeof content === "string" ? content : ""], name, { type: "text/plain" });
  Object.defineProperty(file, "text", {
    value: async () => {
      if (content instanceof Error) throw content;
      return content;
    },
  });
  if (size !== undefined) Object.defineProperty(file, "size", { value: size });
  fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { files: [file] } });
}

beforeEach(() => {
  renderer.state = { status: "idle" };
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("VersionHistoryDialog version management", () => {
  it("saves a named checkpoint, selects it and clears the name", async () => {
    const { props } = setup();
    fireEvent.change(screen.getByLabelText("New version name"), { target: { value: "Before launch" } });
    fireEvent.click(screen.getByRole("button", { name: "Create version" }));
    expect(screen.getByRole("button", { name: "Create version" })).toHaveTextContent("Saving…");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create version" })).toHaveTextContent("Save checkpoint"),
    );
    expect(props.onCreate).toHaveBeenCalledWith("Before launch");
    expect(screen.getByLabelText("New version name")).toHaveValue("");
  });

  it("renames, pins, sets a baseline for and deletes the selected version, and restores it", () => {
    const { props } = setup();
    fireEvent.change(screen.getByLabelText("Selected version name"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(props.onUpdate).toHaveBeenCalledWith(props.versions[0], { label: "Renamed" });
    fireEvent.click(screen.getByRole("button", { name: "Pin" }));
    expect(props.onUpdate).toHaveBeenCalledWith(props.versions[0], { pinned: true });
    fireEvent.click(screen.getByRole("button", { name: "Pin base" }));
    expect(props.onUpdate).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button", { name: "Set as baseline" }));
    expect(props.onSetBaseline).toHaveBeenCalledWith(props.versions[0]);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(props.onDelete).toHaveBeenCalledWith(props.versions[0]);
    fireEvent.click(screen.getByRole("button", { name: "Restore this version" }));
    expect(props.onRestore).toHaveBeenCalledWith(props.versions[0]);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("marks the baseline and pinned versions, lets the baseline be cleared, and blocks unpinning it", () => {
    const { props } = setup({ baselineVersionId: "base" }, [
      version("base", { pinned: true }),
      version("star", { pinned: true, label: "Starred" }),
      version("plain"),
    ]);
    const list = screen.getByRole("complementary", { name: "Versions" });
    expect(within(list).getByText(/baseline/)).toBeInTheDocument();
    expect(within(list).getByText(/pinned/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unpin base" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Unpin Starred" }));
    expect(props.onUpdate).toHaveBeenCalledWith(props.versions[1], { pinned: false });
    fireEvent.click(screen.getByRole("button", { name: "Clear baseline" }));
    expect(props.onSetBaseline).toHaveBeenCalledWith(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Unpin" }));
    expect(props.onUpdate).toHaveBeenCalledWith(props.versions[0], { pinned: false });
  });

  it("titles unnamed versions by reason and collaborator, and shows their author", () => {
    setup({}, [
      version("c", { label: "", reason: "collaboration", author: { id: "u", name: "Ada", color: "#336699" } }),
      version("d", { label: "  ", reason: "before-restore" }),
    ]);
    expect(screen.getByRole("button", { name: /Select version Changes by Ada/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Select version before restore/ })).toBeInTheDocument();
    expect(screen.getByText("Changes by Ada", { selector: ".version-author" })).toBeInTheDocument();
  });

  it("selecting another version switches the base and shows an empty list message", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Select version proposal" }));
    expect(screen.getByLabelText("Selected version name")).toHaveValue("proposal");
    cleanup();
    setup({}, []);
    expect(screen.getByText("No checkpoints yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore this version" })).toBeDisabled();
  });
});

describe("VersionHistoryDialog source view", () => {
  it("lists differences, filters to changes, and steps through changes and groups", () => {
    vi.useFakeTimers();
    setup();
    pick("proposal");
    view("Source");
    const table = screen.getByRole("table", { name: "Source differences" });
    const all = within(table).getAllByRole("row").length;
    expect(screen.getByText(/\d+ changed lines/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Changes only/ }));
    expect(within(table).getAllByRole("row").length).toBeLessThan(all);
    fireEvent.click(screen.getByRole("button", { name: "Next change" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous change" }));
    fireEvent.click(screen.getByRole("button", { name: "Next group" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous group" }));
    act(() => void vi.runAllTimers());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.querySelector(".version-active-review-group")?.textContent).not.toBe("No active group");
  });

  it("has nothing to step through when the versions are identical", () => {
    setup();
    view("Source");
    expect(screen.getByText("0 changed lines")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next change" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next group" })).toBeDisabled();
    expect(screen.getByText("No active group")).toBeInTheDocument();
  });
});

describe("VersionHistoryDialog review exports and applying", () => {
  it("exports the selected patch and the review report as downloads", () => {
    setup();
    pick("proposal");
    const patch = screen.getByRole("button", { name: "Export selected patch" });
    expect(patch).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Change A duration from 2 to 3 days" }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(patch);
    fireEvent.click(screen.getByRole("button", { name: "Export review report" }));
    expect(click).toHaveBeenCalledTimes(2);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    click.mockRestore();
  });

  it("explains when the selection could not be applied, and when applying throws", async () => {
    const { props } = setup();
    pick("proposal");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Change A duration from 2 to 3 days" }));
    props.onApplyReview.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: "Apply selected (1)" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/was not applied/);
    props.onApplyReview.mockRejectedValueOnce(new Error("x"));
    fireEvent.click(screen.getByRole("button", { name: "Apply selected (1)" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Could not apply the selection/));
  });

  it("shows why applying is disabled in read-only mode", () => {
    setup({ readOnly: true });
    pick("proposal");
    expect(screen.getByRole("status").textContent).toMatch(/Applying is disabled/);
  });
});

describe("VersionHistoryDialog imports", () => {
  it("uses an imported file as the base and as the comparison", async () => {
    setup();
    upload("PlantUML base file", AFTER, undefined, "base.puml");
    expect(await screen.findByText("Imported: base.puml")).toBeInTheDocument();
    expect(screen.queryByLabelText("Selected version name")).not.toBeInTheDocument();
    upload("PlantUML comparison file", BEFORE.replace("[A]", "[B]"), undefined, "cmp.puml");
    expect(await screen.findByRole("option", { name: "Imported: cmp.puml" })).toBeInTheDocument();
    expect(screen.getByLabelText("Compare with")).toHaveValue("imported");
    // Choosing a saved version again drops the imported base.
    fireEvent.click(screen.getByRole("button", { name: "Select version base" }));
    expect(screen.getByLabelText("Selected version name")).toBeInTheDocument();
  });

  it.each([
    ["too large", "@startgantt\n@endgantt", 6 * 1024 * 1024, /smaller than 5 MB/],
    ["not PlantUML", "hello world", undefined, /does not contain a recognized PlantUML diagram/],
    ["another kind", "@startuml\nclass A\n@enduml", undefined, /cannot be reviewed against the current gantt diagram/],
    ["unreadable", new Error("nope"), undefined, /could not be read/],
  ] as const)("rejects a file that is %s", async (_name, content, size, message) => {
    setup();
    upload("PlantUML comparison file", content, size);
    expect((await screen.findByRole("alert")).textContent).toMatch(message);
  });
});

describe("VersionHistoryDialog rendered view", () => {
  const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg"><rect data-visual-task-id="a" width="10" height="5"/><text>A</text></svg>';

  it("shows rendering and error states", () => {
    renderer.state = { status: "rendering" };
    setup();
    pick("proposal");
    view("Rendered");
    expect(screen.getAllByText("Rendering…").length).toBe(2);
    cleanup();
    renderer.state = { status: "error", result: { error: "Syntax error" } };
    setup();
    view("Rendered");
    expect(screen.getAllByText("Syntax error").length).toBe(2);
  });

  it("highlights changed tasks, toggles highlights and resets zoom", async () => {
    renderer.state = { status: "idle", result: { svg: SVG } };
    setup();
    pick("proposal");
    view("Rendered");
    expect(screen.getByText("0 changes highlighted")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset zoom for base" }));
    view("Review");
    fireEvent.click(screen.getByRole("button", { name: "Show all in diagram" }));
    expect(await screen.findByText(/changes? highlighted/)).toBeInTheDocument();
    const clear = screen.getByRole("button", { name: "Clear highlights" });
    fireEvent.click(clear);
    expect(screen.getByRole("button", { name: "Show highlights" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Show highlights" }));
    expect(screen.getByRole("button", { name: "Clear highlights" })).toBeInTheDocument();
    expect(document.querySelectorAll(".semantic-render-highlight").length).toBeGreaterThan(0);
  });

  it("says when the rendered output has no unambiguous match for a change", () => {
    renderer.state = { status: "idle", result: { svg: '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>' } };
    setup();
    pick("proposal");
    view("Review");
    fireEvent.click(screen.getByRole("button", { name: "Show all in diagram" }));
    expect(screen.getAllByText(/No unambiguous rendered match/).length).toBeGreaterThan(0);
  });
});

describe("VersionHistoryDialog per-change inspection", () => {
  const CLASS_BEFORE = "@startuml\nclass Order\nclass Customer\n@enduml";
  const CLASS_AFTER = "@startuml\nclass Order\nclass Customer\nclass Invoice\nOrder --> Invoice : bills\n@enduml";
  const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg"><text>Order</text><text>Customer</text><text>Invoice</text><text>bills</text></svg>';

  const mount = () =>
    setup({ currentSource: CLASS_BEFORE, diagramKind: "class" as const }, [
      version("base", { source: CLASS_BEFORE, diagramKind: "class" }),
      version("next", { source: CLASS_AFTER, diagramKind: "class" }),
    ]);

  it("jumps from a change to its source lines and highlights it in the rendered diagram", () => {
    vi.useFakeTimers();
    renderer.state = { status: "idle", result: { svg: SVG } };
    mount();
    pick("next");
    const inSource = screen.getAllByRole("button", { name: /in source$/ })[0]!;
    fireEvent.click(inSource);
    act(() => void vi.runAllTimers());
    expect(screen.getByRole("table", { name: "Source differences" })).toBeInTheDocument();
    view("Review");
    const inDiagram = screen
      .getAllByRole("button", { name: /in diagram|diagram/i })
      .filter((b) => b.hasAttribute("aria-pressed") && !b.hasAttribute("disabled"));
    expect(inDiagram.length).toBeGreaterThan(0);
    fireEvent.click(inDiagram[0]!);
    expect(screen.getByRole("group", { name: "Rendered differences" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    fireEvent.click(screen.getByRole("button", { name: "Show all in diagram" }));
    expect(document.querySelectorAll(".semantic-render-highlight").length).toBeGreaterThan(0);
    // A single highlighted change is toggled off, and on again, by its own button (which also opens the rendered view).
    const pressedToggle = () =>
      screen
        .getAllByRole("button")
        .filter((b) => b.hasAttribute("aria-pressed") && /diagram/i.test(b.getAttribute("aria-label") ?? ""));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(pressedToggle()).toHaveLength(1);
    expect(pressedToggle()[0]!.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(pressedToggle()[0]!);
    expect(screen.getByText("0 changes highlighted")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(pressedToggle()[0]!.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pressedToggle()[0]!);
    expect(screen.getByText("1 change highlighted")).toBeInTheDocument();
  });
});
