import { useRef, useState } from "react";
import { buildCopyPrompt } from "./copy-prompt";
import type { AiEditRequest } from "./prompt";
import { WhatWillBeSent } from "./WhatWillBeSent";

/**
 * The no-key path: copy the prompt, ask any assistant, paste the reply back. The reply is checked and reviewed
 * like a provider's answer. Copying never depends on clipboard permission: when it fails the prompt is selected.
 */
export function CopyPromptPanel({
  request,
  reply,
  onReplyChange,
  onCheck,
  canCheck,
  create,
}: {
  request: AiEditRequest;
  reply: string;
  onReplyChange(value: string): void;
  onCheck(): void;
  canCheck: boolean;
  create: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<"" | "done" | "manual">("");
  const ready = request.instruction.trim().length > 0;
  const copy = async () => {
    const textarea = panel.current?.querySelector<HTMLTextAreaElement>("textarea.ai-copy-prompt");
    try {
      await navigator.clipboard.writeText(buildCopyPrompt(request));
      setCopied("done");
    } catch {
      textarea?.focus();
      textarea?.select();
      setCopied("manual");
    }
  };
  return (
    <div ref={panel} className="ai-copy-path" role="group" aria-label="Use your own assistant">
      <p>
        No key needed. Copy the prompt into any assistant, then paste its reply below. The reply is checked and shown
        for review like any other proposal.
      </p>
      {ready && <WhatWillBeSent copy request={request} model="" />}
      <div className="semantic-review-actions">
        <button type="button" disabled={!ready} onClick={() => void copy()}>
          Copy prompt
        </button>
        <span role="status">
          {copied === "done" && "Prompt copied."}
          {copied === "manual" && "Could not copy automatically. The prompt is selected: copy it with Ctrl+C or Cmd+C."}
        </span>
      </div>
      <label>
        Pasted reply
        <textarea
          value={reply}
          rows={5}
          placeholder={create ? "Paste the assistant's reply with the new diagram" : "Paste the assistant's reply"}
          onChange={(event) => onReplyChange(event.target.value)}
        />
      </label>
      <button type="button" disabled={!canCheck || !reply.trim()} onClick={onCheck}>
        Check reply
      </button>
    </div>
  );
}
