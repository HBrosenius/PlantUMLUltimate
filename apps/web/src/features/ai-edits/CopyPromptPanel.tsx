import { useCallback, useRef, useState } from "react";
import { CopyImageActions } from "./CopyImageActions";
import { buildCopyPrompt } from "./copy-prompt";
import { hasRequestInput, imageOf, materialOf, materialSizeProblem, type AiEditRequest } from "./prompt";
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
  preparing = false,
}: {
  request: AiEditRequest;
  reply: string;
  onReplyChange(value: string): void;
  onCheck(): void;
  canCheck: boolean;
  create: boolean;
  /** An image is still being prepared. */
  preparing?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<"" | "done" | "manual">("");
  const ready = !preparing && hasRequestInput(request) && !materialSizeProblem(materialOf(request));
  const image = imageOf(request);
  const select = (textarea: HTMLTextAreaElement | null | undefined) => {
    textarea?.focus();
    textarea?.select();
    return Boolean(textarea);
  };
  // With long material the preview appears after a pause: select it then, if it was not there on failure.
  const unselected = useRef(false);
  const onPreview = useCallback((textarea: HTMLTextAreaElement | null) => {
    if (unselected.current && select(textarea)) unselected.current = false;
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildCopyPrompt(request));
      unselected.current = false;
      setCopied("done");
    } catch {
      unselected.current = !select(panel.current?.querySelector<HTMLTextAreaElement>("textarea.ai-copy-prompt"));
      setCopied("manual");
    }
  };
  return (
    <div ref={panel} className="ai-copy-path" role="group" aria-label="Use your own assistant">
      <p>
        No key needed. Copy the prompt into any assistant, then paste its reply below. The reply is checked and shown
        for review like any other proposal.
      </p>
      {ready && <WhatWillBeSent copy request={request} model="" copyTextRef={onPreview} />}
      <div className="semantic-review-actions">
        <button type="button" disabled={!ready} onClick={() => void copy()}>
          Copy prompt
        </button>
        <span role="status">
          {copied === "done" && "Prompt copied."}
          {copied === "manual" && "Could not copy automatically. The prompt is selected: copy it with Ctrl+C or Cmd+C."}
        </span>
      </div>
      {image && <CopyImageActions image={image} />}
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
