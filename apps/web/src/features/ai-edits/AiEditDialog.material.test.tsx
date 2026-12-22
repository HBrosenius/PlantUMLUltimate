// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiEditDialog } from "./AiEditDialog";
import { enableAiAssistant, forgetAiKey, resetAiAssistantForTests, saveAiKey } from "./ai-settings";
import { AiEditError } from "./errors";
import { DEFAULT_MATERIAL_INSTRUCTION } from "./prompt";
import type { RequestAiEditOptions } from "./provider";
import { SETTLE_DELAY_MS, SETTLE_MATERIAL_CHARS } from "./WhatWillBeSent";

const net = vi.hoisted(() => ({ requestAiEdit: vi.fn() }));
vi.mock("./provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./provider")>()),
  requestAiEdit: net.requestAiEdit,
}));
vi.mock("./use-proposal-render-check", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./use-proposal-render-check")>()),
  useProposalRenderCheck: () => ({ state: "ok", svg: "<svg></svg>" }),
}));

const STARTER = "@startuml\n@enduml";
const SQL = "CREATE TABLE users (id int primary key);";
const USAGE = { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 };

beforeEach(async () => {
  localStorage.clear();
  resetAiAssistantForTests();
  await forgetAiKey();
  localStorage.clear();
  resetAiAssistantForTests();
  net.requestAiEdit.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
      source={STARTER}
      readOnly={false}
      create={create ? { description: "" } : undefined}
      onApply={vi.fn(async () => true)}
      onClose={vi.fn()}
    />,
  );
}
const field = () => screen.getByLabelText("Material (optional)") as HTMLTextAreaElement;
const fill = (value: string) => fireEvent.change(field(), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const prompt = () => screen.queryByLabelText("Prompt to copy") as HTMLTextAreaElement | null;
const sentRequest = (call: number) => (net.requestAiEdit.mock.calls[call]![0] as RequestAiEditOptions).request;
function file(content: string) {
  const picked = new File([content], "secret-project-name.sql");
  if (!picked.arrayBuffer) picked.arrayBuffer = async () => new TextEncoder().encode(content).buffer as ArrayBuffer;
  fireEvent.change(screen.getByLabelText("Material file"), { target: { files: [picked] } });
}

describe("material in the draft dialog", () => {
  it("is not offered when changing a diagram", () => {
    open(false);
    expect(screen.queryByLabelText("Material (optional)")).toBeNull();
  });

  it("is labelled and described, and is enough on its own to copy the prompt", () => {
    open();
    const describedBy = field().getAttribute("aria-describedby")!.split(" ");
    expect(document.getElementById(describedBy[0]!)!.textContent).toContain("OpenAPI description or SQL");
    expect(button("Copy prompt").disabled).toBe(true);
    fill(SQL);
    expect(button("Copy prompt").disabled).toBe(false);
    expect(prompt()!.value).toContain(SQL);
    expect(prompt()!.value).toContain(DEFAULT_MATERIAL_INSTRUCTION);
    expect(screen.getByText(/Only this diagram and the material you added are included/)).toBeTruthy();
  });

  it("is shown as sent, and is enough on its own to send", async () => {
    await ready();
    net.requestAiEdit.mockRejectedValue(new AiEditError("unknown", "Broke."));
    open();
    expect(button("Send").disabled).toBe(true);
    fill(SQL);
    expect(screen.getByLabelText("Document and instruction").textContent).toContain(SQL);
    expect(screen.getByText(/Only this diagram and the material you added are sent/)).toBeTruthy();
    fireEvent.click(button("Send"));
    await screen.findByText("Broke.");
    expect(sentRequest(0).material).toBe(SQL);
    // Kept after a failure, through "Try again" and "Edit instruction".
    expect(field().value).toBe(SQL);
    fireEvent.click(button("Try again"));
    await waitFor(() => expect(net.requestAiEdit).toHaveBeenCalledTimes(2));
    expect(sentRequest(1).material).toBe(SQL);
    await screen.findByText("Broke.");
    fireEvent.click(button("Edit instruction"));
    expect(field().value).toBe(SQL);
  });

  it("is kept through the automatic retry and a questions round", async () => {
    await ready();
    const bad = { revisedSource: "not a diagram", summary: "", questions: [], usage: USAGE, model: "m" };
    const ask = { revisedSource: "", summary: "", questions: ["Which tables?"], usage: USAGE, model: "m" };
    net.requestAiEdit.mockResolvedValueOnce(bad).mockResolvedValue(ask);
    open();
    fill(SQL);
    fireEvent.click(button("Send"));
    await screen.findByLabelText("Which tables?");
    expect(sentRequest(1).previousProblems?.length).toBeGreaterThan(0);
    expect(sentRequest(1).material).toBe(SQL);
    fireEvent.change(screen.getByLabelText("Which tables?"), { target: { value: "All" } });
    fireEvent.click(button("Send answers"));
    await waitFor(() => expect(net.requestAiEdit).toHaveBeenCalledTimes(3));
    expect(sentRequest(2).material).toBe(SQL);
    expect(sentRequest(2).instruction.startsWith(`${DEFAULT_MATERIAL_INSTRUCTION}\n\nAnswers`)).toBe(true);
  });

  it("is kept when a pasted reply asks questions", async () => {
    open();
    fill(SQL);
    fireEvent.change(screen.getByLabelText("Pasted reply"), {
      target: { value: JSON.stringify({ revisedSource: "", summary: "", questions: ["Which tables?"] }) },
    });
    fireEvent.click(button("Check reply"));
    fireEvent.change(await screen.findByLabelText("Which tables?"), { target: { value: "All" } });
    fireEvent.click(button("Update prompt"));
    expect(field().value).toBe(SQL);
    expect(prompt()!.value).toContain("A: All");
    expect(prompt()!.value).toContain(SQL);
  });

  it("is gone after the dialog closes, and is not stored", () => {
    const view = open();
    fill("unmistakable-material");
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("unmistakable-material");
    view.unmount();
    open();
    expect(field().value).toBe("");
  });

  it("over the limit shows the size and the limit, and nothing can be sent or copied", async () => {
    await ready();
    open();
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "The shop" } });
    fill("x".repeat(100 * 1024 + 1));
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("101 KB");
    expect(screen.getByRole("alert").textContent).toContain("100 KB");
    expect(button("Send").disabled).toBe(true);
    expect(button("Copy prompt").disabled).toBe(true);
    expect(prompt()).toBeNull();
    expect(screen.queryByLabelText("Document and instruction")).toBeNull();
  });

  it("never shows or copies older text while long material changes", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    open();
    vi.useFakeTimers();
    const long = "a".repeat(SETTLE_MATERIAL_CHARS + 1);
    fill("a");
    fill(long);
    expect(prompt()).toBeNull();
    expect(screen.getByText("Updating the preview…")).toBeTruthy();
    act(() => void vi.advanceTimersByTime(SETTLE_DELAY_MS));
    expect(prompt()!.value).toContain(long);
    fill(`${long}b`);
    expect(prompt()).toBeNull();
    await act(async () => void fireEvent.click(button("Copy prompt")));
    expect(writeText.mock.calls[0]![0]).toContain(`${long}b`);
  });

  it("selects the prompt once it appears when copying failed before the preview was ready", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    open();
    vi.useFakeTimers();
    fill("a");
    fill("a".repeat(SETTLE_MATERIAL_CHARS + 1));
    expect(prompt()).toBeNull();
    await act(async () => void fireEvent.click(button("Copy prompt")));
    act(() => void vi.advanceTimersByTime(SETTLE_DELAY_MS));
    expect(document.activeElement).toBe(prompt());
  });

  it("warns about secrets without blocking, and never shows the value there", async () => {
    open();
    fill('x\npassword = "hunter2-value"');
    await waitFor(() => expect(screen.getByText(/may contain secrets/).textContent).toContain("line 2"));
    expect(screen.getByText(/may contain secrets/).textContent).not.toContain("hunter2");
    expect(button("Copy prompt").disabled).toBe(false);
  });

  it("loads a text file, appends the next one, and keeps the text when a file is refused", async () => {
    open();
    file("first");
    await waitFor(() => expect(field().value).toBe("first"));
    file("second");
    await waitFor(() => expect(field().value).toBe("first\n\nsecond"));
    expect(prompt()!.value).not.toContain("secret-project-name");
    file("bin\u0000ary");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("not a text file"));
    expect(field().value).toBe("first\n\nsecond");
  });
});
