/**
 * Delimiting untrusted text in the AI prompt.
 *
 * Diagram source can contain text from collaborators or from Git, so it must not be able to end the block that
 * quotes it. We use a Markdown backtick fence that is one backtick longer than the longest run of backticks in the
 * text (minimum three). A closing fence needs at least as many backticks as the opening one, so nothing inside the
 * text can close it. Unlike a random nonce this is deterministic, which keeps "What will be sent" identical to the
 * request and keeps the prompt cacheable and testable.
 */
export function fenceFor(text: string): string {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  return "`".repeat(Math.max(3, longest + 1));
}

/** `text` inside a fence that it cannot close, labelled with `info` (for example `plantuml`). */
export function fencedBlock(text: string, info: string): string {
  const fence = fenceFor(text);
  return [`${fence}${info}`, text, fence].join("\n");
}
