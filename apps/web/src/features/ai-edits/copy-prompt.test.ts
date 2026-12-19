import { describe, expect, it } from "vitest";
import { checkPastedReply, buildCopyPrompt, parsePastedReply } from "./copy-prompt";
import { buildProviderRequest, systemPromptFor, type AiEditRequest } from "./prompt";
import { buildProviderBody } from "./provider";

const STARTER = "@startuml\n@enduml";
const DRAFT = ["@startuml", "participant Web", "participant Orders", "Web -> Orders : Create order", "@enduml"].join(
  "\n",
);
const create = (instruction = "A web app creates an order"): AiEditRequest => ({
  kind: "sequence",
  source: STARTER,
  instruction,
  mode: "create",
});
const check = (reply: string, request = create()) =>
  checkPastedReply({ request, reply, getCurrentSource: () => request.source });

describe("copy prompt", () => {
  it("contains exactly the system prompt and user message a provider gets", () => {
    for (const request of [
      create(),
      {
        kind: "sequence" as const,
        source: "@startuml\nA -> B\n@enduml",
        instruction: "Add a timeout",
        selection: { startLine: 2, endLine: 2 },
      },
    ]) {
      const { system, user } = buildProviderRequest(request);
      const prompt = buildCopyPrompt(request);
      expect(prompt).toContain(system);
      expect(prompt).toContain(user);
      const body = buildProviderBody("anthropic", request, "m") as {
        system: Array<{ text: string }>;
        messages: Array<{ content: string }>;
      };
      expect(prompt).toContain(body.system[0]!.text);
      expect(prompt).toContain(body.messages[0]!.content);
    }
  });

  it("asks for the JSON reply format", () => {
    expect(buildCopyPrompt(create())).toContain('"revisedSource"');
  });
});

describe("create mode", () => {
  it("uses the create rules and a description, and the kind syntax rules", () => {
    const system = systemPromptFor("sequence", "create");
    expect(system).toContain("empty starter");
    expect(system).toContain("Sequence diagram rules");
    expect(system).not.toBe(systemPromptFor("sequence"));
    const { user } = buildProviderRequest(create());
    expect(user).toContain("Empty starter:");
    expect(user).toContain("Description:\nA web app creates an order");
  });

  it("covers every kind that supports AI edits", () => {
    for (const kind of [
      "wbs",
      "gantt",
      "activity",
      "sequence",
      "usecase",
      "class",
      "component",
      "mindmap",
      "state",
      "c4",
    ] as const)
      expect(systemPromptFor(kind, "create")).toContain("Replace the starter");
  });
});

describe("pasted reply", () => {
  it("reads the JSON the prompt asked for, plain, fenced, or after chatter", () => {
    const json = JSON.stringify({ revisedSource: DRAFT, summary: "Drafted.", questions: [] });
    expect(parsePastedReply(json).revisedSource).toBe(DRAFT);
    expect(parsePastedReply("```json\n" + json + "\n```").summary).toBe("Drafted.");
    expect(parsePastedReply(`Sure! Here you go:\n${json}\nAnything else?`).revisedSource).toBe(DRAFT);
  });

  it("accepts a bare diagram, with or without a code fence", () => {
    expect(parsePastedReply("Here:\n```plantuml\n" + DRAFT + "\n```\nDone.").revisedSource).toBe(DRAFT);
    expect(parsePastedReply(DRAFT).revisedSource).toBe(DRAFT);
  });

  it("refuses an empty reply and a reply without a diagram", () => {
    expect(() => parsePastedReply("  ")).toThrow(/Paste/);
    expect(() => parsePastedReply("I cannot help with that.")).toThrow(/no diagram/);
  });

  it("goes through the same checks as a provider reply", () => {
    const ok = check(DRAFT);
    expect(ok.type).toBe("proposal");
    if (ok.type === "proposal") expect(ok.source).toBe(DRAFT);
    // A missing @enduml is refused by checkProposal, as it is for a provider.
    expect(check("@startuml\nA -> B\n").type).toBe("failed");
    // Unbalanced fragments are refused too.
    expect(check("@startuml\nA -> B\nalt x\n@enduml").type).toBe("failed");
  });

  it("returns the assistant's questions instead of a proposal", () => {
    const reply = JSON.stringify({ revisedSource: "", summary: "", questions: ["Which services?"] });
    expect(check(reply)).toMatchObject({ type: "questions", questions: ["Which services?"] });
  });

  it("refuses an empty description before looking at the reply", () => {
    expect(check(DRAFT, create("  ")).type).toBe("failed");
  });
});
