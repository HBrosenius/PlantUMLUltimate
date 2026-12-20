// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiEditDialog } from "./AiEditDialog";
import { enableAiAssistant, forgetAiKey, resetAiAssistantForTests, saveAiKey } from "./ai-settings";
import { AiEditError } from "./errors";
import type { AiEditProposal } from "./provider";

// The provider call is the network boundary; the proposal render is a worker.
const net = vi.hoisted(() => ({ requestAiEdit: vi.fn() }));
vi.mock("./provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./provider")>()),
  requestAiEdit: net.requestAiEdit,
}));
const render_ = vi.hoisted(() => ({ state: { state: "ok", svg: "<svg><title>proposal</title></svg>" } as unknown }));
vi.mock("./use-proposal-render-check", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./use-proposal-render-check")>()),
  useProposalRenderCheck: () => render_.state,
}));

const SOURCE = "@startuml\nAlice -> Bob : hello\nBob -> Carol : there\nCarol -> Dave : bye\n@enduml\n";
const EDITED = SOURCE.replace("hello", "hi");
const USAGE = { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 };
const proposal = (revisedSource: string, extra: Partial<AiEditProposal> = {}): AiEditProposal => ({
  revisedSource,
  summary: "Shortened the greeting.",
  questions: [],
  usage: USAGE,
  model: "claude-sonnet-5-5",
  ...extra,
});
const selectionOfLine2 = { from: SOURCE.indexOf("Alice"), to: SOURCE.indexOf("\nBob") + 1 };

beforeEach(async () => {
  localStorage.clear();
  resetAiAssistantForTests();
  await forgetAiKey();
  localStorage.clear();
  resetAiAssistantForTests();
  net.requestAiEdit.mockReset();
  render_.state = { state: "ok", svg: "<svg><title>proposal</title></svg>" };
});
afterEach(cleanup);

async function ready() {
  await act(async () => {
    enableAiAssistant();
    await saveAiKey("sk-ant-test-key", false);
  });
}

function open(props: Partial<Parameters<typeof AiEditDialog>[0]> = {}) {
  const onApply = vi.fn(async () => true);
  const onClose = vi.fn();
  const view = render(
    <AiEditDialog
      kind="sequence"
      source={SOURCE}
      selection={selectionOfLine2}
      readOnly={false}
      onApply={onApply}
      onClose={onClose}
      {...props}
    />,
  );
  return { onApply, onClose, view };
}
const instruction = (text: string) =>
  fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: text } });
const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;

describe("AiEditDialog without a key", () => {
  it("is a named dialog showing the selection, and offers the copy-and-paste path instead of Send", () => {
    open();
    expect(screen.getByRole("dialog", { name: "Ask AI to change the selection" })).toBeTruthy();
    expect(screen.getByText("Selected lines 2–2")).toBeTruthy();
    expect(screen.getByLabelText("Selection").textContent).toContain("Alice -> Bob : hello");
    expect(screen.getByRole("group", { name: "Use your own assistant" })).toBeTruthy();
    expect(screen.getByText(/add your own API key in Settings/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("says when nothing is selected, and closes", () => {
    const { onClose } = open({ selection: undefined });
    expect(screen.getByText("No selection")).toBeTruthy();
    expect(screen.getByText("The whole diagram is sent and may be changed.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("checks a pasted reply and reviews it like a provider's answer, then applies it", async () => {
    const { onApply, onClose } = open();
    instruction("Shorten the greeting");
    const reply = JSON.stringify({ revisedSource: EDITED, summary: "Shortened.", questions: [] });
    fireEvent.change(screen.getByLabelText(/pasted reply|Paste/i), { target: { value: reply } });
    fireEvent.click(screen.getByRole("button", { name: /Check/ }));
    const review = await screen.findByRole("region", { name: "Proposal review" });
    expect(within(review).getByText("Shortened.")).toBeTruthy();
    fireEvent.click(within(review).getByRole("button", { name: "Apply all changes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onApply).toHaveBeenCalledWith(EDITED, SOURCE);
  });

  it("explains a reply that holds no diagram, and returns to composing", async () => {
    open();
    instruction("Do it");
    fireEvent.change(screen.getByLabelText(/pasted reply|Paste/i), { target: { value: "Sure, I can help." } });
    fireEvent.click(screen.getByRole("button", { name: /Check/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toBe("");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit instruction" }));
    expect(screen.getByLabelText("Instruction")).toBeTruthy();
  });
});

describe("AiEditDialog with a key", () => {
  it("names the model and keeps Send disabled until there is an instruction", async () => {
    await ready();
    open();
    expect(screen.getByText(/Model: Anthropic/)).toBeTruthy();
    expect(send().disabled).toBe(true);
    instruction("   ");
    expect(send().disabled).toBe(true);
    instruction("Shorten the greeting");
    expect(send().disabled).toBe(false);
  });

  it("is read-only: says so and never sends", async () => {
    await ready();
    open({ readOnly: true });
    instruction("Shorten the greeting");
    expect(screen.getByRole("alert").textContent).toBe("This document is read-only.");
    expect(send().disabled).toBe(true);
  });

  it("sends the instruction, shows progress, reviews the proposal and applies the selected changes", async () => {
    await ready();
    net.requestAiEdit.mockImplementation(async (options: { onProgress?: (p: unknown) => void }) => {
      options.onProgress?.({ phase: "drafting", receivedCharacters: 42 });
      return proposal(EDITED);
    });
    const { onApply, onClose } = open();
    instruction("Shorten the greeting");
    fireEvent.click(send());
    const review = await screen.findByRole("region", { name: "Proposal review" });
    const call = net.requestAiEdit.mock.calls[0]![0] as {
      apiKey: string;
      request: { instruction: string; mode: string };
    };
    expect(call.apiKey).toBe("sk-ant-test-key");
    expect(call.request).toMatchObject({ instruction: "Shorten the greeting", mode: "edit" });
    expect(within(review).getByText("Shortened the greeting.")).toBeTruthy();
    expect(screen.getByText(/Used 1200 input and 300 output tokens/)).toBeTruthy();
    expect(within(review).getByRole("figure", { name: "Before" })).toBeTruthy();
    expect(within(review).getByRole("figure", { name: "After (proposal)" })).toBeTruthy();
    await waitFor(() =>
      expect(
        (within(review).getByRole("button", { name: /Apply selected \(\d+\)/ }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(within(review).getByRole("button", { name: /Apply selected/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onApply).toHaveBeenCalledWith(EDITED, SOURCE);
  });

  it("shows the checking phase and lets the user cancel a running request", async () => {
    await ready();
    let rejectRequest!: (error: unknown) => void;
    net.requestAiEdit.mockImplementation((options: { onProgress?: (p: unknown) => void }) => {
      options.onProgress?.({ phase: "drafting", receivedCharacters: 120 });
      return new Promise((_, reject) => (rejectRequest = reject));
    });
    open();
    instruction("Shorten the greeting");
    fireEvent.click(send());
    expect((await screen.findByRole("status")).textContent).toBe("Drafting… 120 characters received.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    await act(async () => rejectRequest(new AiEditError("cancelled", "cancelled")));
    await screen.findByLabelText("Instruction");
    expect(screen.queryByText(/Drafting/)).toBeNull();
  });

  it("shows a failure from the provider, and offers to try again or edit the instruction", async () => {
    await ready();
    net.requestAiEdit.mockRejectedValueOnce(new AiEditError("rate_limited", "Too many requests. Try again later."));
    open();
    instruction("Shorten the greeting");
    fireEvent.click(send());
    expect((await screen.findByRole("alert")).textContent).toContain("Too many requests. Try again later.");
    net.requestAiEdit.mockResolvedValueOnce(proposal(EDITED));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("region", { name: "Proposal review" });
    expect(net.requestAiEdit).toHaveBeenCalledTimes(2);
  });

  it("asks the assistant's questions, and resends with the answers", async () => {
    await ready();
    net.requestAiEdit.mockResolvedValueOnce(proposal("", { questions: ["Which greeting do you want?"] }));
    open();
    instruction("Shorten the greeting");
    fireEvent.click(send());
    const questions = await screen.findByRole("region", { name: "Questions from the assistant" });
    fireEvent.change(within(questions).getByLabelText("Which greeting do you want?"), { target: { value: "hi" } });
    net.requestAiEdit.mockResolvedValueOnce(proposal(EDITED));
    fireEvent.click(screen.getByRole("button", { name: "Send answers" }));
    await screen.findByRole("region", { name: "Proposal review" });
    const resent = net.requestAiEdit.mock.calls[1]![0] as { request: { instruction: string } };
    expect(resent.request.instruction).toContain("Shorten the greeting");
    expect(resent.request.instruction).toContain("hi");
  });

  it("lets the user discard a proposal or go back to edit the instruction", async () => {
    await ready();
    net.requestAiEdit.mockResolvedValue(proposal(EDITED));
    const { onClose } = open();
    instruction("Shorten the greeting");
    fireEvent.click(send());
    await screen.findByRole("region", { name: "Proposal review" });
    fireEvent.click(screen.getByRole("button", { name: "Edit instruction" }));
    expect((screen.getByLabelText("Instruction") as HTMLTextAreaElement).value).toBe("Shorten the greeting");
    fireEvent.click(send());
    await screen.findByRole("region", { name: "Proposal review" });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the document and says so when applying is refused or throws", async () => {
    await ready();
    net.requestAiEdit.mockResolvedValue(proposal(EDITED));
    const onApply = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("boom"));
    const { onClose } = open({ onApply });
    instruction("Shorten the greeting");
    fireEvent.click(send());
    const review = await screen.findByRole("region", { name: "Proposal review" });
    fireEvent.click(within(review).getByRole("button", { name: "Apply all changes" }));
    await waitFor(() => expect(screen.getByText(/The change was not applied/)).toBeTruthy());
    fireEvent.click(within(review).getByRole("button", { name: "Apply all changes" }));
    await waitFor(() => expect(screen.getByText("Could not apply the change. Your document was kept.")).toBeTruthy());
    expect(onClose).not.toHaveBeenCalled();
  });

  it("disables Apply and returns to a failure when the proposal cannot be rendered", async () => {
    await ready();
    net.requestAiEdit.mockResolvedValue(proposal(EDITED));
    render_.state = { state: "failed", message: "The proposal could not be rendered." };
    open();
    instruction("Shorten the greeting");
    fireEvent.click(send());
    expect((await screen.findByRole("alert")).textContent).toContain("The proposal could not be rendered.");
  });

  it("asks to confirm a proposal that rewrites much outside the selection", async () => {
    await ready();
    const rewritten =
      "@startuml\nAlice -> Bob : hi\nBob -> Erin : one\nErin -> Frank : two\nFrank -> Gina : three\n@enduml\n";
    net.requestAiEdit.mockResolvedValue(proposal(rewritten));
    open();
    instruction("Rework everything");
    fireEvent.click(send());
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /changes about 40% of the lines outside your selection \(2 lines\)/,
    );
    fireEvent.click(screen.getByRole("button", { name: "Discard proposal" }));
    expect(screen.getByLabelText("Instruction")).toBeTruthy();
    fireEvent.click(send());
    await screen.findByRole("button", { name: "Review anyway" });
    fireEvent.click(screen.getByRole("button", { name: "Review anyway" }));
    const review = await screen.findByRole("region", { name: "Proposal review" });
    const applyAll = within(review).getByRole("button", { name: "Apply all changes" }) as HTMLButtonElement;
    expect(applyAll.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/reviewed the changes outside my selection/));
    expect(applyAll.disabled).toBe(false);
  });
});

describe("AiEditDialog creating a diagram", () => {
  it("is titled for drafting, prefilled with the description, and has no selection section", async () => {
    await ready();
    open({ create: { description: "customers order food" }, selection: undefined, source: "@startuml\n@enduml\n" });
    expect(screen.getByRole("dialog", { name: "Draft a diagram with AI" })).toBeTruthy();
    expect((screen.getByLabelText("Description") as HTMLTextAreaElement).value).toBe("customers order food");
    expect(screen.getByText("The draft replaces the empty starter only after you review it.")).toBeTruthy();
    expect(screen.queryByLabelText("Selection")).toBeNull();
    net.requestAiEdit.mockResolvedValue(proposal("@startuml\nAlice -> Bob : order\n@enduml\n"));
    fireEvent.click(send());
    await screen.findByRole("region", { name: "Proposal review" });
    expect((net.requestAiEdit.mock.calls[0]![0] as { request: { mode: string } }).request.mode).toBe("create");
  });
});
