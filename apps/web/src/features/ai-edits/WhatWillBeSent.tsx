import { useEffect, useState, type Ref } from "react";
import { buildProviderBody } from "./provider";
import { buildCopyPrompt } from "./copy-prompt";
import { buildProviderRequest, materialOf, materialSizeProblem, type AiEditRequest } from "./prompt";
import { AI_PROVIDERS, DEFAULT_AI_PROVIDER, type AiProviderId } from "./providers";

/** Material longer than this is shown after a pause, so that typing stays responsive. */
export const SETTLE_MATERIAL_CHARS = 20_000;
export const SETTLE_DELAY_MS = 300;

const sameRequest = (a: AiEditRequest, b: AiEditRequest) =>
  a.kind === b.kind &&
  a.source === b.source &&
  a.instruction === b.instruction &&
  a.material === b.material &&
  a.mode === b.mode &&
  a.selection === b.selection;

/**
 * The request to show, or undefined while a long one is still changing. It is never an older request: what is
 * on screen is what would be sent, or nothing.
 */
function useSettledRequest(request: AiEditRequest): AiEditRequest | undefined {
  const [settled, setSettled] = useState(request);
  const long = (request.material?.length ?? 0) > SETTLE_MATERIAL_CHARS;
  const current = sameRequest(settled, request);
  useEffect(() => {
    if (!long || current) return;
    const timer = window.setTimeout(() => setSettled(request), SETTLE_DELAY_MS);
    return () => window.clearTimeout(timer);
  });
  if (!long) return request;
  return current ? settled : undefined;
}

const UPDATING = <p>Updating the preview…</p>;

/**
 * Shows the exact request body that would be sent, built by the same function the provider sends. The API
 * key is a request header and is deliberately not part of this view.
 */
export function WhatWillBeSent({
  request,
  model,
  provider = DEFAULT_AI_PROVIDER,
  copy = false,
  copyTextRef,
}: {
  request: AiEditRequest;
  model: string;
  provider?: AiProviderId;
  /** Show the text the user would copy into their own assistant instead of a provider request. */
  copy?: boolean;
  /** Set when the text to copy is on screen, which with long material is after a pause. */
  copyTextRef?: Ref<HTMLTextAreaElement> | undefined;
}) {
  const settled = useSettledRequest(request);
  const tooLong = Boolean(materialSizeProblem(materialOf(request)));
  if (copy)
    return tooLong ? null : (
      <CopiedPrompt request={settled} withMaterial={Boolean(materialOf(request))} textRef={copyTextRef} />
    );
  return (
    <details className="ai-what-will-be-sent">
      <summary>What will be sent</summary>
      {tooLong ? (
        <p>Nothing can be sent until the material is within the limit.</p>
      ) : settled ? (
        <SentRequest request={settled} model={model} provider={provider} />
      ) : (
        UPDATING
      )}
    </details>
  );
}

function SentRequest({ request, model, provider }: { request: AiEditRequest; model: string; provider: AiProviderId }) {
  const info = AI_PROVIDERS[provider];
  const body = buildProviderBody(provider, request, model);
  const { system, user } = buildProviderRequest(request);
  return (
    <>
      <p>
        These texts go to {info.recipient} ({info.host}) with your API key, as a request to {info.endpoint}.{" "}
        {materialOf(request)
          ? "Only this diagram and the material you added are sent: the app adds nothing from other tabs, project files or collaboration data."
          : "Only this diagram is sent: no other tabs, project files or collaboration data."}
      </p>
      <h4>Instructions to the model</h4>
      <pre aria-label="System prompt">{system}</pre>
      <h4>Your document and request</h4>
      <pre aria-label="Document and instruction">{user}</pre>
      <h4>Full request body</h4>
      <pre aria-label="Request body">{JSON.stringify(body, null, 2)}</pre>
    </>
  );
}

/** The copy path: exactly the text the copy button puts on the clipboard. Nothing is sent from here. */
function CopiedPrompt({
  request,
  withMaterial,
  textRef,
}: {
  request: AiEditRequest | undefined;
  withMaterial: boolean;
  textRef: Ref<HTMLTextAreaElement> | undefined;
}) {
  return (
    <details className="ai-what-will-be-sent" open>
      <summary>What will be copied</summary>
      <p>
        This text goes to your clipboard when you press Copy prompt. Nothing is sent from this app.{" "}
        {withMaterial
          ? "Only this diagram and the material you added are included: the app adds nothing from other tabs, project files or collaboration data."
          : "Only this diagram is included: no other tabs, project files or collaboration data."}
      </p>
      {request ? (
        <textarea
          ref={textRef}
          className="ai-copy-prompt"
          aria-label="Prompt to copy"
          readOnly
          rows={8}
          value={buildCopyPrompt(request)}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : (
        UPDATING
      )}
    </details>
  );
}
