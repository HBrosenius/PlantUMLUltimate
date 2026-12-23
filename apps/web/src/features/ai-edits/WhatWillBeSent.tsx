import { useEffect, useState, type Ref } from "react";
import { buildProviderBody } from "./provider";
import { buildCopyPrompt } from "./copy-prompt";
import { describeImage, imageDataUrl, type AiImage } from "./image-prep";
import { buildProviderRequest, imageOf, materialOf, materialSizeProblem, type AiEditRequest } from "./prompt";
import { AI_PROVIDERS, DEFAULT_AI_PROVIDER, type AiProviderId } from "./providers";

/** Material longer than this is shown after a pause, so that typing stays responsive. */
export const SETTLE_MATERIAL_CHARS = 20_000;
export const SETTLE_DELAY_MS = 300;

const sameRequest = (a: AiEditRequest, b: AiEditRequest) =>
  a.kind === b.kind &&
  a.source === b.source &&
  a.instruction === b.instruction &&
  a.material === b.material &&
  a.image === b.image &&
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

/** What the user added to a new draft, for the sentence about what is included. */
const addedTo = (request: AiEditRequest) =>
  [materialOf(request) && "the material", imageOf(request) && "the image"].filter(Boolean).join(" and ");

/** The request body with the image's base64 data cut short. Everything else is exact. */
function bodyText(body: unknown, image: AiImage | undefined): string {
  return JSON.stringify(
    body,
    (_key, value: unknown) =>
      image && typeof value === "string" && value.includes(image.data)
        ? value.replace(
            image.data,
            `${image.data.slice(0, 32)}… [shortened here: ${image.data.length} base64 characters]`,
          )
        : value,
    2,
  );
}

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
  if (copy) return tooLong ? null : <CopiedPrompt request={settled} added={addedTo(request)} textRef={copyTextRef} />;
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
  const { system, user, image } = buildProviderRequest(request);
  const added = addedTo(request);
  return (
    <>
      <p>
        {image ? "This image and these texts go" : "These texts go"} to {info.recipient} ({info.host}) with your API
        key, as a request to {info.endpoint}.{" "}
        {added
          ? `Only this diagram and ${added} you added are sent: the app adds nothing from other tabs, project files or collaboration data.`
          : "Only this diagram is sent: no other tabs, project files or collaboration data."}
      </p>
      {image && (
        <>
          <h4>Your image</h4>
          <figure className="ai-sent-image">
            <img src={imageDataUrl(image)} alt="The image that will be sent" />
            <figcaption>
              {describeImage(image)}. It goes to {info.recipient} ({info.host}), before your text.
            </figcaption>
          </figure>
        </>
      )}
      <h4>Instructions to the model</h4>
      <pre aria-label="System prompt">{system}</pre>
      <h4>Your document and request</h4>
      <pre aria-label="Document and instruction">{user}</pre>
      <h4>{image ? "Full request body (the image data is shortened here)" : "Full request body"}</h4>
      <pre aria-label="Request body">{bodyText(body, image)}</pre>
    </>
  );
}

/** The copy path: exactly the text the copy button puts on the clipboard. Nothing is sent from here. */
function CopiedPrompt({
  request,
  added,
  textRef,
}: {
  request: AiEditRequest | undefined;
  added: string;
  textRef: Ref<HTMLTextAreaElement> | undefined;
}) {
  return (
    <details className="ai-what-will-be-sent" open>
      <summary>What will be copied</summary>
      <p>
        This text goes to your clipboard when you press Copy prompt. Nothing is sent from this app.{" "}
        {added.includes("image") && "The image is not part of this text. "}
        {added
          ? `Only this diagram and ${added} you added are included: the app adds nothing from other tabs, project files or collaboration data.`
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
