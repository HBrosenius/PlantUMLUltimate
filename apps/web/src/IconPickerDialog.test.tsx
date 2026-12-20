// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IconPickerDialog } from "./IconPickerDialog";

/** `z` data for a 2x2 sprite, made with the app's own encoder. */
async function spriteZ() {
  const { encodeZ } = await import("./render/tupadr3-icons");
  const { deflateSync } = await import("fflate");
  return encodeZ(deflateSync(new Uint8Array([0, 5, 10, 15])));
}

const libs = vi.hoisted(() => ({
  failIndexes: false,
  index: {
    "font-awesome-5": { user: "", users: "", "user-circle": "", cloud: "" },
    material: { cloud: "", account: "" },
    devicons: { docker: "" },
    devicons2: {},
  } as Record<string, Record<string, string>>,
}));

vi.mock("./render/tupadr3-library", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./render/tupadr3-library")>()),
  loadTupadr3Index: async (set: string) => {
    if (libs.failIndexes) throw new Error("offline");
    return libs.index[set] ?? {};
  },
  // Only the user icon has a drawable sprite: 2x2 levels.
  loadTupadr3Entry: async (_set: string, name: string) =>
    name === "user" ? { z: await spriteZ(), w: 2, h: 2 } : undefined,
}));
vi.mock("./render/kubernetes-sprites", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./render/kubernetes-sprites")>()),
  loadKubernetesSprites: async () => [
    { name: "pod", width: 2, height: 2, z: await spriteZ() },
    // Its data does not match its size, so it has no preview.
    { name: "svc", width: 3, height: 3, z: await spriteZ() },
  ],
}));
vi.mock("./render/bootstrap-library", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./render/bootstrap-library")>()),
  loadBootstrapDrawable: async () => ["alarm", "arrow-left"],
  loadBootstrapEntry: async (name: string) => (name === "alarm" ? { d: "M0 0" } : undefined),
}));
vi.mock("./render/sprite-canvas", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./render/sprite-canvas")>()),
  pngDataUrl: () => "data:image/png;base64,AAAA",
}));
vi.mock("./render/bootstrap-icons", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./render/bootstrap-icons")>()),
  bootstrapSvg: () => "<svg/>",
}));

const SOURCE = "@startuml\nAlice -> Bob\n@enduml\n";

beforeEach(() => {
  libs.failIndexes = false;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

function open(props: Partial<Parameters<typeof IconPickerDialog>[0]> = {}) {
  const onInsert = vi.fn(() => true);
  const onClose = vi.fn();
  render(
    <IconPickerDialog
      source={SOURCE}
      cursorOffset={SOURCE.indexOf("Alice")}
      readOnly={false}
      onInsert={onInsert}
      onClose={onClose}
      {...props}
    />,
  );
  return { onInsert, onClose };
}
const search = () => screen.getByRole("combobox", { name: "Search icons" }) as HTMLInputElement;
const options = () => within(screen.getByRole("listbox", { name: "Icons" })).queryAllByRole("option");
const loaded = () => screen.findByText(/Showing \d+ of \d+ icons/);

describe("IconPickerDialog", () => {
  it("is a named modal dialog that loads icons and focuses the search field", async () => {
    open();
    expect(screen.getByRole("dialog", { name: "Insert icon" }).getAttribute("aria-modal")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Loading icons…");
    await loaded();
    expect(screen.getByRole("status").textContent).toBe("Showing 11 of 11 icons.");
    await waitFor(() => expect(document.activeElement).toBe(search()));
  });

  it("says when the icon lists cannot be loaded", async () => {
    libs.failIndexes = true;
    open();
    expect(await screen.findByText("The icon lists could not be loaded.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Insert" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("filters by name, best match first, and by icon set", async () => {
    open();
    await loaded();
    fireEvent.change(search(), { target: { value: "user" } });
    expect(options().map((o) => within(o).getByText(/^[a-z-]+$/).textContent)).toEqual([
      "user",
      "user-circle",
      "users",
    ]);
    fireEvent.change(search(), { target: { value: "zzz" } });
    expect(screen.getByRole("status").textContent).toBe("No icons match.");
    fireEvent.change(search(), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Icon set"), { target: { value: "kubernetes" } });
    expect(options().map((o) => o.title)).toEqual(["pod (<$pod>)", "svc (<$svc>)"]);
    fireEvent.change(screen.getByLabelText("Icon set"), { target: { value: "bootstrap" } });
    expect(options()).toHaveLength(2);
  });

  it("credits each icon's set in its accessible name", async () => {
    open();
    await loaded();
    fireEvent.change(search(), { target: { value: "cloud" } });
    expect(options().map((o) => o.getAttribute("aria-label"))).toEqual([
      "cloud, Font Awesome 5 Free, CC BY 4.0",
      "cloud, Material Design Icons, Apache 2.0",
    ]);
    fireEvent.change(search(), { target: { value: "pod" } });
    expect(options()[0]!.getAttribute("aria-label")).toBe("pod, Kubernetes icons, Apache 2.0");
    fireEvent.change(search(), { target: { value: "alarm" } });
    expect(options()[0]!.getAttribute("aria-label")).toBe("alarm, Bootstrap Icons, MIT");
  });

  it("draws previews for icons that have a sprite", async () => {
    open();
    await loaded();
    fireEvent.change(search(), { target: { value: "user" } });
    await waitFor(() => expect(document.querySelectorAll(".icon-picker-preview[data-ready=true]").length).toBe(1));
    fireEvent.change(search(), { target: { value: "alarm" } });
    await waitFor(() => expect(document.querySelectorAll(".icon-picker-preview[data-ready=true]").length).toBe(1));
    fireEvent.change(search(), { target: { value: "pod" } });
    await waitFor(() => expect(document.querySelectorAll(".icon-picker-preview[data-ready=true]").length).toBe(1));
  });

  it("limits what is drawn and tells the user to narrow the search", async () => {
    libs.index["devicons2"] = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`icon${i}`, ""]));
    open();
    await screen.findByText(/Showing 60 of 9\d icons\. Type more to narrow the list\./);
    expect(options()).toHaveLength(60);
    libs.index["devicons2"] = {};
  });

  it("moves the active option with the arrow keys, wrapping around, and inserts it with Enter", async () => {
    const { onInsert, onClose } = open();
    await loaded();
    fireEvent.change(search(), { target: { value: "user" } });
    const selected = () => options().find((o) => o.getAttribute("aria-selected") === "true")!.title;
    expect(selected()).toMatch(/^user /);
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    expect(selected()).toMatch(/^user-circle /);
    expect(search().getAttribute("aria-activedescendant")).toContain("user-circle");
    fireEvent.keyDown(search(), { key: "ArrowUp" });
    fireEvent.keyDown(search(), { key: "ArrowUp" });
    expect(selected()).toMatch(/^users /);
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onInsert).toHaveBeenCalledTimes(1);
    const [source, description] = onInsert.mock.calls[0] as unknown as [string, string];
    expect(description).toBe("Insert icon");
    expect(source).toContain("FA5_USERS");
    expect(source).toContain("!include <tupadr3/font-awesome-5/users>");
    expect(onClose).toHaveBeenCalled();
  });

  it("does not move or insert when nothing matches", async () => {
    const { onInsert } = open();
    await loaded();
    fireEvent.change(search(), { target: { value: "zzz" } });
    fireEvent.keyDown(search(), { key: "ArrowDown" });
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(onInsert).not.toHaveBeenCalled();
  });

  it("selects on click and inserts on double click or the Insert button", async () => {
    const { onInsert } = open();
    await loaded();
    fireEvent.change(search(), { target: { value: "cloud" } });
    fireEvent.click(options()[1]!);
    expect(options()[1]!.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Insert cloud" })).toBeTruthy();
    fireEvent.doubleClick(options()[0]!);
    expect(onInsert).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Insert cloud" }));
    expect(onInsert).toHaveBeenCalledTimes(2);
  });

  it("keeps Enter on a button from also inserting", async () => {
    const { onInsert, onClose } = open();
    await loaded();
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Enter" });
    expect(onInsert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the dialog open and explains when the insert is refused", async () => {
    const onInsert = vi.fn(() => false);
    const onClose = vi.fn();
    open({ onInsert, onClose });
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: /^Insert / }));
    expect(screen.getByRole("alert").textContent).toMatch(/could not be inserted/);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("is read-only: says so and never inserts", async () => {
    const { onInsert } = open({ readOnly: true });
    await loaded();
    expect(screen.getByRole("alert").textContent).toBe("This diagram is read-only.");
    expect((screen.getByRole("button", { name: /^Insert / }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(search(), { key: "Enter" });
    fireEvent.doubleClick(options()[0]!);
    expect(onInsert).not.toHaveBeenCalled();
  });

  it("closes on Escape", async () => {
    const { onClose } = open();
    await loaded();
    await act(async () => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(onClose).toHaveBeenCalled();
  });
});
