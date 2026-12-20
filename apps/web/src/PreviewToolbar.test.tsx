// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreviewToolbar, type PreviewMenuItem } from "./PreviewToolbar";

const ai = vi.hoisted(() => ({ enabled: false, request: vi.fn() }));
vi.mock("./features/ai-edits/use-ai-edit-launcher", () => ({ useAiAssistantEnabled: () => ai.enabled }));
vi.mock("./features/ai-edits/ai-edit-bridge", () => ({ requestAiEditDialog: ai.request }));

let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  ai.enabled = false;
  ai.request.mockReset();
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const flush = () => {
  const pending = frames;
  frames = [];
  act(() => pending.forEach((callback) => callback(0)));
};

function toolbar(props: Partial<Parameters<typeof PreviewToolbar>[0]> = {}) {
  const handlers = { onZoomChange: vi.fn(), onFit: vi.fn() };
  render(<PreviewToolbar zoom={1} {...handlers} {...props} />);
  return handlers;
}
const more = () => screen.getByRole("button", { name: "More view options" });
const items: PreviewMenuItem[] = [
  { label: "Alpha", run: vi.fn() },
  { label: "Beta", run: vi.fn(), disabled: true },
  { label: "Gamma", run: vi.fn(), title: "The third" },
];

describe("PreviewToolbar zoom cluster", () => {
  it("fits, zooms in tenths, resets and reads out the percentage", () => {
    const { onFit, onZoomChange } = toolbar({ zoom: 1.25 });
    expect(screen.getByRole("group", { name: "Canvas zoom" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fit diagram" }));
    expect(onFit).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(onZoomChange).toHaveBeenLastCalledWith(1.15);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(onZoomChange).toHaveBeenLastCalledWith(1.35);
    const reset = screen.getByRole("button", { name: "Reset zoom, 125%" });
    expect(reset.textContent).toBe("125%");
    fireEvent.click(reset);
    expect(onZoomChange).toHaveBeenLastCalledWith(1);
  });

  it("hides and disables the zoom group when the view has its own canvas", () => {
    toolbar({ zoomHidden: true });
    const group = screen
      .getByRole("button", { name: "Fit diagram", hidden: true })
      .closest("[aria-label='Canvas zoom']")!;
    expect(group.getAttribute("aria-hidden")).toBe("true");
    expect(group.hasAttribute("inert")).toBe(true);
  });

  it("renders leading and trailing controls, the status over the hint, and children", () => {
    toolbar({
      leading: <button>Rename</button>,
      trailing: <button>Extra</button>,
      status: <span>Connecting…</span>,
      hint: "Drag to move",
      children: <div>Tray</div>,
    });
    expect(screen.getByRole("button", { name: "Rename" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Extra" })).toBeTruthy();
    expect(screen.getByText("Connecting…")).toBeTruthy();
    expect(screen.queryByText("Drag to move")).toBeNull();
    expect(screen.getByText("Tray")).toBeTruthy();
  });

  it("shows the hint when there is no live status, and no menu without items", () => {
    toolbar({ hint: "Drag to move" });
    expect(screen.getByText("Drag to move")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More view options" })).toBeNull();
  });
});

describe("PreviewToolbar More menu", () => {
  it("opens, moves focus to the first enabled item, runs an item and returns focus to the button", () => {
    toolbar({ items });
    expect(more().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more());
    expect(more().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu", { name: "More view options" })).toBeTruthy();
    flush();
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Alpha" }));
    expect((screen.getByRole("menuitem", { name: "Beta" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("menuitem", { name: "Gamma" }).title).toBe("The third");
    fireEvent.click(screen.getByRole("menuitem", { name: "Gamma" }));
    expect(items[2]!.run).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more());
  });

  it("opens with ArrowDown on the button and cycles through enabled items with the arrow keys", () => {
    toolbar({ items });
    fireEvent.keyDown(more(), { key: "ArrowDown" });
    flush();
    const menu = screen.getByRole("menu");
    const alpha = screen.getByRole("menuitem", { name: "Alpha" });
    const gamma = screen.getByRole("menuitem", { name: "Gamma" });
    expect(document.activeElement).toBe(alpha);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(gamma);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(alpha);
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(gamma);
    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(alpha);
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(gamma);
  });

  it("closes on Escape from the menu or the button without leaking the key to the page", () => {
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    toolbar({ items });
    fireEvent.click(more());
    flush();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(more());
    fireEvent.click(more());
    fireEvent.keyDown(more(), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(outside).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outside);
  });

  it("closes on Tab and on a pointer press outside, but not inside", () => {
    toolbar({ items });
    fireEvent.click(more());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(more());
    fireEvent.keyDown(more(), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(more());
    fireEvent.pointerDown(screen.getByRole("menu"));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("lets other keys pass through the menu", () => {
    toolbar({ items });
    fireEvent.click(more());
    const notPrevented = fireEvent.keyDown(screen.getByRole("menu"), { key: "a" });
    expect(notPrevented).toBe(true);
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("renders checkable commands as menuitemcheckbox with their state and controlled element", () => {
    toolbar({ items: [{ label: "Options", run: vi.fn(), checked: true, controls: "options-panel" }] });
    fireEvent.click(more());
    const item = screen.getByRole("menuitemcheckbox", { name: "Options" });
    expect(item.getAttribute("aria-checked")).toBe("true");
    expect(item.getAttribute("aria-controls")).toBe("options-panel");
  });

  it("offers Ask AI… only when asked for and the assistant is on", () => {
    toolbar({ items, askAi: true });
    expect(screen.queryByRole("menuitem", { name: "Ask AI…" })).toBeNull();
    cleanup();
    ai.enabled = true;
    toolbar({ items: [], askAi: true });
    fireEvent.click(more());
    fireEvent.click(screen.getByRole("menuitem", { name: "Ask AI…" }));
    expect(ai.request).toHaveBeenCalledWith();
    cleanup();
    toolbar({ items: [], askAi: false });
    expect(screen.queryByRole("button", { name: "More view options" })).toBeNull();
  });

  it("shows a dismissible tip and marks the button while it is unread", () => {
    const onDismiss = vi.fn();
    toolbar({
      note: { text: "Tip: drag with the middle button.", dismissLabel: "Got it", onDismiss },
      noteIndicator: true,
    });
    expect(more().getAttribute("data-more-indicator")).toBe("true");
    fireEvent.click(more());
    expect(screen.getByRole("note").textContent).toBe("Tip: drag with the middle button.");
    fireEvent.click(screen.getByRole("menuitem", { name: "Got it" }));
    expect(onDismiss).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
