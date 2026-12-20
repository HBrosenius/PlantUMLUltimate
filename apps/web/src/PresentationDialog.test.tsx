// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { PresentationDialog } from "./PresentationDialog";
import { loadPresentationReview, type PresentationDocument } from "./presentation-review";
vi.mock("./render/use-renderer", () => ({
  rendererLayoutEngineForDiagramKind: () => "native",
  useRenderer: (source: string) => ({
    status: "idle",
    result: {
      source,
      svg: `<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="20">Build</text>${source.includes("[c]") ? '<text x="10" y="40">Build</text>' : ""}</svg>`,
    },
  }),
}));
const doc: PresentationDocument = {
  id: "one",
  name: "Plan",
  kind: "gantt",
  source: "@startgantt\nProject starts 2026-10-02\n[Build] as [b] lasts 2 days\n@endgantt",
};
beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  Object.defineProperty(SVGElement.prototype, "getBBox", {
    configurable: true,
    value: () => ({ x: 0, y: 0, width: 50, height: 20 }),
  });
});
afterEach(cleanup);
it("saves personal anchored notes and views and navigates only connected diagrams", async () => {
  const user = userEvent.setup();
  render(
    <PresentationDialog
      documents={[doc, { ...doc, id: "two", name: "Connected plan" }, { ...doc, id: "unrelated", name: "Unrelated" }]}
      connections={[{ from: "one", to: "two" }]}
      initialId="one"
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Views & local review" }));
  expect(screen.getByText(/Only you in this browser/)).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.click(screen.getByRole("button", { name: "Add highlight step" }));
  expect(document.querySelector(".presentation-highlight")).toBeTruthy();
  await user.type(screen.getByLabelText("View name"), "Build review");
  await user.click(screen.getByRole("button", { name: "Save named view" }));
  await user.type(screen.getByLabelText("Review note"), "Confirm estimate");
  await user.click(screen.getByRole("button", { name: "Add anchored note" }));
  expect(loadPresentationReview("one").notes[0]?.text).toBe("Confirm estimate");
  expect(loadPresentationReview("one").views[0]?.steps[0]?.stableAlias).toBe("b");
  await user.click(screen.getByRole("button", { name: "Resolve note" }));
  expect(loadPresentationReview("one").notes[0]?.resolved).toBe(true);
  expect(screen.queryByRole("option", { name: "Unrelated" })).toBeNull();
  await user.selectOptions(screen.getByLabelText("Connected diagrams"), "two");
  expect(screen.getByText("Connected plan", { selector: "strong" })).toBeTruthy();
  expect(screen.queryByText("Confirm estimate")).toBeNull();
});
it("preserves unreadable storage and blocks writes", async () => {
  localStorage.setItem("plantuml-presentation-review-v1:one", "invalid");
  const user = userEvent.setup();
  render(<PresentationDialog documents={[doc]} connections={[]} initialId="one" onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Views & local review" }));
  expect(screen.getByRole("alert").textContent).toContain("will not be overwritten");
  expect((screen.getByRole("button", { name: "Save named view" }) as HTMLButtonElement).disabled).toBe(true);
  expect(localStorage.getItem("plantuml-presentation-review-v1:one")).toBe("invalid");
});
it("closes review first and exits on the next Escape while isolating workspace shortcuts", async () => {
  const user = userEvent.setup(),
    onClose = vi.fn(),
    shortcut = vi.fn();
  render(<PresentationDialog documents={[doc]} connections={[]} initialId="one" onClose={onClose} />);
  window.addEventListener("keydown", shortcut);
  await user.click(screen.getByRole("button", { name: "Views & local review" }));
  await user.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(shortcut).not.toHaveBeenCalled();
  window.removeEventListener("keydown", shortcut);
});
it("retains a draft note when browser storage is full", async () => {
  const user = userEvent.setup();
  render(<PresentationDialog documents={[doc]} connections={[]} initialId="one" onClose={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Views & local review" }));
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.type(screen.getByLabelText("Review note"), "Keep my draft");
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  await user.click(screen.getByRole("button", { name: "Add anchored note" }));
  expect(screen.getByRole("alert").textContent).toContain("could not save");
  expect((screen.getByLabelText("Review note") as HTMLTextAreaElement).value).toBe("Keep my draft");
  expect(loadPresentationReview("one").notes).toEqual([]);
  write.mockRestore();
});

const mount = (onClose = vi.fn()) => {
  render(<PresentationDialog documents={[doc]} connections={[]} initialId="one" onClose={onClose} />);
  return onClose;
};
const openPanel = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Views & local review" }));

it("zooms within its limits and fits the diagram back", async () => {
  const user = userEvent.setup();
  mount();
  const stage = screen.getByRole("group", { name: "Read-only presentation diagram" });
  const canvas = stage.querySelector<HTMLElement>(".presentation-canvas")!;
  const out = screen.getByRole("button", { name: "Zoom out presentation" });
  const zoomIn = screen.getByRole("button", { name: "Zoom in presentation" });
  for (let i = 0; i < 3; i += 1) await user.click(out);
  expect(out).toBeDisabled();
  for (let i = 0; i < 12; i += 1) await user.click(zoomIn);
  expect(zoomIn).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Fit" }));
  expect(zoomIn).toBeEnabled();
  expect(out).toBeEnabled();
  expect(canvas.querySelector("svg")).toBeTruthy();
});

it("steps through highlights with the arrow keys and the footer, but not while typing in a field", async () => {
  const user = userEvent.setup();
  mount();
  await openPanel(user);
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.click(screen.getByRole("button", { name: "Add highlight step" }));
  await user.click(screen.getByRole("button", { name: "Add highlight step" }));
  expect(screen.getByText(/2 \/ 2/)).toBeTruthy();
  screen.getByRole("group", { name: "Read-only presentation diagram" }).focus();
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText(/1 \/ 2/)).toBeTruthy();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText(/2 \/ 2/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Previous highlight" }));
  expect(screen.getByText(/1 \/ 2/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Next highlight" }));
  expect(screen.getByText(/2 \/ 2/)).toBeTruthy();
  await user.click(screen.getByLabelText("View name"));
  await user.keyboard("{ArrowLeft}");
  expect(screen.getByText(/2 \/ 2/)).toBeTruthy();
});

it("removes a draft highlight step and returns to the whole diagram", async () => {
  const user = userEvent.setup();
  mount();
  await openPanel(user);
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.click(screen.getByRole("button", { name: "Add highlight step" }));
  expect(screen.getByText(/1 \/ 1/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Remove highlight step 1" }));
  expect(screen.getByText("Whole diagram", { selector: "span" })).toBeTruthy();
});

it("saves a named view, selects it again later and deletes it", async () => {
  const user = userEvent.setup();
  mount();
  await openPanel(user);
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.click(screen.getByRole("button", { name: "Add highlight step" }));
  await user.type(screen.getByLabelText("View name"), "Review");
  await user.click(screen.getByRole("button", { name: "Save named view" }));
  expect(screen.getByLabelText("Named view")).toHaveProperty("value", expect.not.stringMatching(/^$/));
  await user.type(screen.getByLabelText("View name"), "Review");
  expect(screen.getByRole("button", { name: "Save named view" })).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Named view"), "");
  expect(screen.getByText("Whole diagram", { selector: "span" })).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Named view"), screen.getByRole("option", { name: "Review" }));
  expect(screen.getByText(/1 \/ 1/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Delete named view" }));
  expect(loadPresentationReview("one").views).toEqual([]);
});

it("shows a note's anchor, reopens a resolved note and deletes it", async () => {
  const user = userEvent.setup();
  mount();
  await openPanel(user);
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.type(screen.getByLabelText("Review note"), "Check this");
  await user.click(screen.getByRole("button", { name: "Add anchored note" }));
  await user.click(screen.getByRole("button", { name: "Show note anchor" }));
  expect(screen.getByText(/1 \/ 1/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Resolve note" }));
  expect(screen.getByText(/Resolved/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Reopen note" }));
  expect(loadPresentationReview("one").notes[0]?.resolved).toBe(false);
  await user.click(screen.getByRole("button", { name: "Delete note" }));
  expect(loadPresentationReview("one").notes).toEqual([]);
});

it("keeps focus inside the page when tabbing past either end", async () => {
  const user = userEvent.setup();
  mount();
  const exit = screen.getByRole("button", { name: "Exit presentation" });
  expect(document.activeElement).toBe(exit);
  await user.tab({ shift: true });
  expect(document.activeElement).not.toBe(document.body);
  const focusable = [
    ...document.querySelectorAll<HTMLElement>(
      ".presentation-page button:not(:disabled), .presentation-page select, [tabindex='0']",
    ),
  ];
  focusable.at(-1)!.focus();
  await user.tab();
  expect(document.querySelector(".presentation-page")!.contains(document.activeElement)).toBe(true);
});

it("says so when the rendered label is not unique", async () => {
  const user = userEvent.setup();
  render(
    <PresentationDialog
      documents={[{ ...doc, source: doc.source.replace("@endgantt", "[Build] as [c] lasts 1 days\n@endgantt") }]}
      connections={[]}
      initialId="one"
      onClose={vi.fn()}
    />,
  );
  await openPanel(user);
  await user.selectOptions(screen.getByLabelText("Diagram object"), "task:b");
  await user.click(screen.getByRole("button", { name: "Add highlight step" }));
  expect(screen.getByText(/No unique rendered label/)).toBeTruthy();
  expect(document.querySelector(".presentation-highlight")).toBeNull();
});
