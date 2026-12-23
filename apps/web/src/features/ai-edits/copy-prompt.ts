import { AiEditError } from "./errors";
import type { AiEditOutcome } from "./ai-edit-session";
import { checkProposal } from "./proposal-checks";
import { parseProposalText } from "./provider-types";
import { AI_OUTPUT_SCHEMA, buildProviderRequest, checkRequestSize, type AiEditRequest } from "./prompt";

/** Only for a draft with an image: the clipboard cannot carry it, so the user attaches it. */
export const ATTACHED_IMAGE_NOTE =
  "The image is attached to this message separately from this text. If you cannot see an attached image, ask for it in `questions` and leave `revisedSource` empty.";

const REPLY_FORMAT = [
  "How to answer: reply with one JSON object and nothing else, shaped like this schema.",
  "Put the whole PlantUML document in `revisedSource`.",
].join("\n");

/**
 * The text a user copies into their own assistant. It is the provider request's system prompt and user message,
 * built by the same function (`buildProviderRequest`), plus the reply format a provider would get from the schema.
 */
export function buildCopyPrompt(request: AiEditRequest): string {
  const { system, user, image } = buildProviderRequest(request);
  const note = image ? [ATTACHED_IMAGE_NOTE] : [];
  return [system, "----", user, "----", ...note, REPLY_FORMAT, JSON.stringify(AI_OUTPUT_SCHEMA, null, 2)].join("\n\n");
}

const NO_DIAGRAM = "That reply has no diagram in it. Paste the whole reply, including the @start and @end lines.";

/** Candidate texts of a pasted reply, most structured first: the text itself, fenced blocks, the outer braces. */
function candidates(reply: string): string[] {
  const found = [reply.trim()];
  for (const match of reply.matchAll(/```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g)) found.push(match[1]!.trim());
  const open = reply.indexOf("{");
  const close = reply.lastIndexOf("}");
  if (open >= 0 && close > open) found.push(reply.slice(open, close + 1));
  return found;
}

/**
 * Reads a pasted reply. The JSON the prompt asked for is preferred, also inside a code fence or after chatter.
 * Plain assistants often answer with only the diagram, so a `@start...@end` block is accepted as well.
 */
export function parsePastedReply(reply: string): { revisedSource: string; summary: string; questions: string[] } {
  if (!reply.trim()) throw new AiEditError("bad_response", "Paste the assistant's reply first.");
  for (const text of candidates(reply)) {
    try {
      return parseProposalText(text);
    } catch {
      // Not JSON in the expected shape: try the next candidate.
    }
  }
  const block = /^[ \t]*@start\w+[\s\S]*?^[ \t]*@end\w+[ \t]*$/m.exec(reply);
  if (block) return { revisedSource: block[0].trim(), summary: "From your pasted reply.", questions: [] };
  throw new AiEditError("bad_response", NO_DIAGRAM);
}

export interface PastedReplyOptions {
  request: AiEditRequest;
  reply: string;
  /** Read at check time: the document may have changed since the prompt was copied. */
  getCurrentSource(): string;
}

/**
 * A pasted reply takes the provider path from the checks on: the same `checkProposal` as a provider's answer,
 * and the same outcome the dialog reviews. There is no retry; the user pastes another reply. No network.
 */
export function checkPastedReply(options: PastedReplyOptions): AiEditOutcome {
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const { request } = options;
  const failed = (message: string, code: string, problems: string[] = []): AiEditOutcome => ({
    type: "failed",
    message,
    problems,
    code,
    usage,
    retried: false,
  });
  const size = checkRequestSize(request);
  if (!size.ok) return failed(size.message, "too_large");
  let parsed;
  try {
    parsed = parsePastedReply(options.reply);
  } catch (error) {
    return failed(error instanceof AiEditError ? error.message : "That reply could not be read.", "bad_response");
  }
  if (parsed.questions.length > 0 && !parsed.revisedSource.trim())
    return { type: "questions", questions: parsed.questions, usage };
  const result = checkProposal({
    kind: request.kind,
    original: request.source,
    current: options.getCurrentSource(),
    proposal: parsed.revisedSource,
    selection: request.selection,
  });
  if (!result.ok) return failed(result.message, result.reason, result.problems);
  return {
    type: "proposal",
    source: result.source,
    rebased: result.rebased,
    summary: parsed.summary,
    warnings: result.warnings,
    notices: result.notices,
    rewrite: result.rewrite,
    usage,
    model: "pasted reply",
    retried: false,
  };
}
