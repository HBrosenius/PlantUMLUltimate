// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiEditDialog } from "./AiEditDialog";
import { enableAiAssistant, forgetAiKey, resetAiAssistantForTests, saveAiKey } from "./ai-settings";
import { AiEditError } from "./errors";
import type { AiImage, ImagePreparation } from "./image-prep";
import { DEFAULT_IMAGE_INSTRUCTION } from "./prompt";
import type { RequestAiEditOptions } from "./provider";

const net = vi.hoisted(() => ({ requestAiEdit: vi.fn() }));
vi.mock("./provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./provider")>()),
  requestAiEdit: net.requestAiEdit,
}));
// jsdom can neither decode nor draw: the preparation itself is covered in image-prep.test.ts.
const prep = vi.hoisted(() => ({ prepareImage: vi.fn(), imageAsPng: vi.fn() }));
vi.mock("./image-prep", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./image-prep")>()),
  ...prep,
}));

const DATA = "A".repeat(400);
const IMAGE: AiImage = { mediaType: "image/png", data: DATA, width: 640, height: 480, bytes: 2048 };
const picture = (name = "board.png", type = "image/png") => new File(["x"], name, { type });

beforeEach(async () => {
  localStorage.clear();
  resetAiAssistantForTests();
  await forgetAiKey();
  localStorage.clear();
  resetAiAssistantForTests();
  net.requestAiEdit.mockReset();
  prep.prepareImage.mockReset().mockResolvedValue({ ok: true, image: IMAGE });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ready() {
  await act(async () => {
    enableAiAssistant();
    await saveAiKey("sk-ant-test-key", false);
  });
}
function open(create = true) {
  return render(
    <AiEditDialog
      kind="class"
      source={"@startuml\n@enduml"}
      readOnly={false}
      create={create ? { description: "" } : undefined}
      onApply={vi.fn(async () => true)}
      onClose={vi.fn()}
    />,
  );
}
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const choose = async (file = picture()) => {
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Image file"), { target: { files: [file] } });
  });
};
const thumbnail = () => screen.queryByAltText("The chosen image") as HTMLImageElement | null;
function paste(target: Element, files: File[], text = "") {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files, getData: () => text } });
  act(() => void target.dispatchEvent(event));
  return event;
}

describe("an image in the draft dialog", () => {
  it("is not offered when changing a diagram", () => {
    open(false);
    expect(screen.queryByRole("button", { name: "Choose image…" })).toBeNull();
    paste(document.body, [picture()]);
    expect(prep.prepareImage).not.toHaveBeenCalled();
  });

  it("shows a thumbnail and size, warns about secrets, and is enough to send", async () => {
    await ready();
    net.requestAiEdit.mockRejectedValue(new AiEditError("unknown", "Broke."));
    open();
    expect(screen.getByRole("group", { name: "Image (optional)" }).textContent).toContain(
      "cannot check pictures for secrets",
    );
    expect(button("Send").disabled).toBe(true);
    await choose();
    expect(thumbnail()!.src).toBe(`data:image/png;base64,${DATA}`);
    expect(screen.getByText("Size to be sent: PNG, 640 × 480 pixels, 2 KB.")).toBeTruthy();
    expect(screen.getByAltText("The image that will be sent")).toBeTruthy();
    expect(screen.getByText(/It goes to Anthropic \(api\.anthropic\.com\), before your text\./)).toBeTruthy();
    const body = screen.getByLabelText("Request body").textContent!;
    expect(body).toContain(`${DATA.slice(0, 32)}… [shortened here: 400 base64 characters]`);
    expect(body).not.toContain(DATA);
    expect(screen.getByLabelText("Document and instruction").textContent).toContain(DEFAULT_IMAGE_INSTRUCTION);
    expect(screen.getByText(/Only this diagram and the image you added are sent/)).toBeTruthy();
    fireEvent.click(button("Send"));
    await screen.findByText("Broke.");
    expect((net.requestAiEdit.mock.calls[0]![0] as RequestAiEditOptions).request.image).toBe(IMAGE);
    expect(thumbnail()).toBeTruthy();
    expect(JSON.stringify(localStorage)).not.toContain(DATA);
  });

  it("sends the image again after questions", async () => {
    await ready();
    const usage = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };
    net.requestAiEdit.mockResolvedValueOnce({ revisedSource: "", summary: "", questions: ["Which one?"], usage });
    net.requestAiEdit.mockRejectedValue(new AiEditError("unknown", "Broke."));
    open();
    await choose();
    fireEvent.click(button("Send"));
    fireEvent.change(await screen.findByLabelText("Which one?"), { target: { value: "The left" } });
    fireEvent.click(button("Send answers"));
    await screen.findByText("Broke.");
    const second = (net.requestAiEdit.mock.calls[1]![0] as RequestAiEditOptions).request;
    expect(second.image).toBe(IMAGE);
    expect(second.instruction).toContain(DEFAULT_IMAGE_INSTRUCTION);
  });

  it("waits while the image is prepared", async () => {
    await ready();
    let finish!: (value: ImagePreparation) => void;
    prep.prepareImage.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    open();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A shop" } });
    await choose();
    expect(screen.getByText("Preparing the image…")).toBeTruthy();
    expect(button("Send").disabled).toBe(true);
    expect(button("Copy prompt").disabled).toBe(true);
    await act(async () => finish({ ok: true, image: IMAGE }));
    expect(button("Send").disabled).toBe(false);
  });

  it("says why a file was refused and adds nothing", async () => {
    prep.prepareImage.mockResolvedValue({ ok: false, message: "PDF files are not supported." });
    open();
    await choose(picture("a.pdf", "application/pdf"));
    expect(screen.getByText("PDF files are not supported.")).toBeTruthy();
    expect(thumbnail()).toBeNull();
  });

  it("takes a pasted image but leaves pasted text alone", async () => {
    open();
    const description = screen.getByLabelText("Description");
    expect(paste(description, [], "hello").defaultPrevented).toBe(false);
    // A spreadsheet puts text and a picture of it on the clipboard: the text field gets the text.
    expect(paste(description, [picture("image.png")], "a\tb").defaultPrevented).toBe(false);
    expect(prep.prepareImage).not.toHaveBeenCalled();
    expect(paste(description, [picture()]).defaultPrevented).toBe(true);
    await waitFor(() => expect(thumbnail()).toBeTruthy());
    expect(prep.prepareImage).toHaveBeenCalledOnce();
  });

  it("takes a dropped file, one only", async () => {
    open();
    const field = screen.getByRole("group", { name: "Image (optional)" });
    const dataTransfer = { types: ["Files"], files: [picture("a.txt", "text/plain"), picture()] };
    expect(fireEvent.dragOver(field, { dataTransfer })).toBe(false);
    await act(async () => void fireEvent.drop(field, { dataTransfer }));
    expect((prep.prepareImage.mock.calls[0]![0] as File).name).toBe("board.png");
    expect(screen.getByText("Only one image can be used, so one was added.")).toBeTruthy();
    expect(fireEvent.drop(field, { dataTransfer: { types: ["text/plain"], files: [] } })).toBe(true);
  });

  it("removes the image and moves focus to the choose button", async () => {
    open();
    await choose();
    fireEvent.click(button("Remove image"));
    expect(thumbnail()).toBeNull();
    expect(document.activeElement).toBe(button("Choose image…"));
    expect(screen.getByText("Image removed.")).toBeTruthy();
    expect(button("Copy prompt").disabled).toBe(true);
  });

  it("drops the image on closing, also one still being prepared", async () => {
    const view = open();
    await choose();
    view.unmount();
    let finish!: (value: ImagePreparation) => void;
    prep.prepareImage.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const second = open();
    expect(thumbnail()).toBeNull();
    await choose();
    second.unmount();
    await act(async () => finish({ ok: true, image: IMAGE }));
    open();
    expect(thumbnail()).toBeNull();
  });

  it("without a key, asks the user to attach it and offers copy and save", async () => {
    const write = vi.fn(async () => undefined);
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(readonly items: Record<string, unknown>) {}
      },
    );
    vi.stubGlobal("navigator", { clipboard: { write, writeText: vi.fn(async () => undefined) } });
    open();
    await choose();
    expect(screen.getByText(/attach it to your assistant yourself/)).toBeTruthy();
    expect(screen.getByText(/The image is not part of this text\./)).toBeTruthy();
    expect((screen.getByLabelText("Prompt to copy") as HTMLTextAreaElement).value).toContain("image is attached");
    const save = screen.getByRole("link", { name: "Save image" });
    expect(save.getAttribute("download")).toBe("diagram-image.png");
    await act(async () => void fireEvent.click(button("Copy image")));
    expect(write).toHaveBeenCalledOnce();
    expect(screen.getByText("Image copied.")).toBeTruthy();
    write.mockRejectedValueOnce(new Error("denied"));
    await act(async () => void fireEvent.click(button("Copy image")));
    expect(screen.getByText("Could not copy the image. Use Save image instead.")).toBeTruthy();
  });

  it("offers only saving where images cannot be copied", async () => {
    vi.stubGlobal("ClipboardItem", undefined);
    open();
    await choose();
    expect(screen.queryByRole("button", { name: "Copy image" })).toBeNull();
    expect(screen.getByRole("link", { name: "Save image" })).toBeTruthy();
  });
});
