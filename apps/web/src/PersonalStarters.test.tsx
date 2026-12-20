// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonalStarterLibrary, SaveStarterDialog } from "./PersonalStarters";
import { PERSONAL_STARTERS_KEY, loadPersonalStarters } from "./personal-starters";

const download = vi.hoisted(() => vi.fn());
vi.mock("./file-service", () => ({ downloadText: download }));

const GANTT = `@startgantt
Project starts 2026-09-01
[Build] as [build] on {Morgan} starts 2026-09-02
[Build] lasts 3 days
[Build] links to [[https://example.com Details]]
@endgantt`;
const SEQUENCE = "@startuml\nAlice -> Bob : hi\n@enduml";

const scrollIntoView = vi.fn();
beforeEach(() => {
  localStorage.clear();
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  download.mockReset();
});

const dialog = (onClose = vi.fn()) => {
  render(<SaveStarterDialog kind="sequence" source={SEQUENCE} name="Login flow" onClose={onClose} />);
  return onClose;
};

describe("SaveStarterDialog", () => {
  it("is a named modal dialog prefilled with the diagram name", () => {
    dialog();
    expect(screen.getByRole("dialog", { name: "Save as personal starter" }).getAttribute("aria-modal")).toBe("true");
    expect((screen.getByLabelText("Starter name") as HTMLInputElement).value).toBe("Login flow");
  });

  it("saves the reviewed source under the typed name and closes", () => {
    const onClose = dialog();
    fireEvent.change(screen.getByLabelText("Starter name"), { target: { value: "  My starter " } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Reusable" } });
    fireEvent.click(screen.getByRole("button", { name: "Save starter" }));
    expect(onClose).toHaveBeenCalled();
    expect(loadPersonalStarters()).toEqual([
      expect.objectContaining({ title: "My starter", description: "Reusable", kind: "sequence", source: SEQUENCE }),
    ]);
  });

  it("shows why a starter cannot be saved and keeps the dialog open", () => {
    const onClose = dialog();
    fireEvent.change(screen.getByLabelText("Starter name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save starter" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Invalid starter name/);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("lists what carries over and disables saving while the edited source is invalid", () => {
    dialog();
    fireEvent.change(screen.getByLabelText("Editable starter source"), {
      target: { value: "@startuml\nAlice -> Bob [[https://example.com Docs]] on 2026-01-02\n@enduml" },
    });
    expect(screen.getByText("2026-01-02")).toBeTruthy();
    expect(screen.getByText("[[https://example.com Docs]]")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Editable starter source"), {
      target: { value: "@startgantt\nProject starts 2026-01-01\n@endgantt" },
    });
    expect(screen.getByRole("alert").textContent).toMatch(/does not match/);
    expect((screen.getByRole("button", { name: "Save starter" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Correct the source to see the result.")).toBeTruthy();
  });

  it("closes through Cancel and on a press outside the dialog, but not inside it", () => {
    const onClose = dialog();
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("offers Gantt reuse options that change the source to use", () => {
    render(<SaveStarterDialog kind="gantt" source={GANTT} name="Plan" onClose={vi.fn()} />);
    expect(screen.getByText("Morgan")).toBeTruthy();
    const keepResources = screen.getByRole("checkbox", { name: "Keep task resource assignments" }) as HTMLInputElement;
    expect(keepResources.checked).toBe(true);
    fireEvent.click(keepResources);
    fireEvent.click(screen.getByRole("checkbox", { name: "Keep task links" }));
    fireEvent.change(screen.getByLabelText(/New project start/), { target: { value: "2027-01-04" } });
    const prepared = screen.getByText("Source to use").closest("details")!.querySelector("pre")!.textContent!;
    expect(prepared).toContain("Project starts 2027-01-04");
    expect(prepared).not.toContain("Morgan");
    expect(prepared).not.toContain("example.com");
  });
});

describe("PersonalStarterLibrary", () => {
  const seed = () => {
    localStorage.setItem(
      PERSONAL_STARTERS_KEY,
      JSON.stringify({
        format: "plantuml-ultimate-starters",
        version: 1,
        starters: [{ id: "one", title: "Login", description: "Auth flow", kind: "sequence", source: SEQUENCE }],
      }),
    );
  };

  it("says when nothing is saved and disables export", () => {
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    expect(screen.getByText("No personal starters saved yet.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Export starters" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("lists saved starters, reviews one and chooses it as a personal example", () => {
    seed();
    const onChoose = vi.fn();
    render(<PersonalStarterLibrary onChoose={onChoose} busy={false} />);
    expect(screen.getByText("sequence · Auth flow")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review Login" }));
    expect(screen.getByRole("region", { name: "Review starter content" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Select starter" }));
    expect(onChoose).toHaveBeenCalledWith(
      expect.objectContaining({ id: "one", title: "Login", personal: true, source: SEQUENCE }),
    );
  });

  it("removes a starter and closes its review", () => {
    seed();
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Review Login" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove starter Login" }));
    expect(screen.queryByRole("region", { name: "Review starter content" })).toBeNull();
    expect(screen.getByText("No personal starters saved yet.")).toBeTruthy();
    expect(loadPersonalStarters()).toEqual([]);
  });

  it("disables every action while busy", () => {
    seed();
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy />);
    for (const name of ["Import starters…", "Export starters", "Review Login", "Remove starter Login"])
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("exports the library as a JSON download", () => {
    seed();
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Export starters" }));
    expect(download).toHaveBeenCalledWith(
      expect.stringContaining('"plantuml-ultimate-starters"'),
      "personal-starters.json",
      "application/json",
    );
  });

  it("opens the file chooser from Import starters", () => {
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    const input = screen.getByLabelText("Import starter library") as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Import starters…" }));
    expect(click).toHaveBeenCalled();
  });

  const importFile = (content: string, size?: number) => {
    const file = new File([content], "starters.json", { type: "application/json" });
    if (size !== undefined) Object.defineProperty(file, "size", { value: size });
    fireEvent.change(screen.getByLabelText("Import starter library"), { target: { files: [file] } });
  };
  const library = JSON.stringify({
    format: "plantuml-ultimate-starters",
    version: 1,
    starters: [{ title: "Imported", description: "d", kind: "sequence", source: SEQUENCE }],
  });

  it("imports a starter library and shows its entries", async () => {
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    importFile(library);
    await screen.findByText("Imported");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(loadPersonalStarters()).toHaveLength(1);
  });

  it("reports an invalid file, an oversized file and an unreadable one", async () => {
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    importFile("{}");
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/version 1 PlantUML Ultimate starter library/),
    );
    importFile(library, 3_000_000);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Starter library exceeds the 2 MB limit."));
    importFile("not json");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/JSON/));
  });

  it("shows a corrupt stored library instead of crashing", () => {
    localStorage.setItem(PERSONAL_STARTERS_KEY, "not json");
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("reports a failed removal", () => {
    seed();
    render(<PersonalStarterLibrary onChoose={vi.fn()} busy={false} />);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove starter Login" }));
    expect(screen.getByRole("alert").textContent).toMatch(/could not save the starter library/);
    expect(screen.getByText("Login")).toBeTruthy();
  });
});
