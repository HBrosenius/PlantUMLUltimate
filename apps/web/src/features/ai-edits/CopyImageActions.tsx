import { useState } from "react";
import { imageAsPng, imageDataUrl, type AiImage } from "./image-prep";

/** Text on the clipboard cannot carry a picture, so without a key the user attaches it themselves. */
export function CopyImageActions({ image }: { image: AiImage }) {
  // Kept with the picture it is about, so that it does not carry over to the next one.
  const [result, setResult] = useState<{ image: AiImage; copied: boolean }>();
  const shown = result?.image === image ? result : undefined;
  const canCopy = typeof ClipboardItem !== "undefined" && Boolean(navigator.clipboard?.write);
  const copy = async () => {
    try {
      // Called straight from the click, with the picture as a promise: WebKit refuses a write that waits first.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": imageAsPng(image) })]);
      setResult({ image, copied: true });
    } catch {
      setResult({ image, copied: false });
    }
  };
  return (
    <div className="ai-copy-image">
      <p>
        The prompt cannot carry the image: attach it to your assistant yourself, in the same message. Copying the image
        replaces the prompt on the clipboard, so paste the prompt first.
      </p>
      <div className="semantic-review-actions">
        {canCopy && (
          <button type="button" onClick={() => void copy()}>
            Copy image
          </button>
        )}
        <a href={imageDataUrl(image)} download={`diagram-image.${image.mediaType === "image/png" ? "png" : "jpg"}`}>
          Save image
        </a>
        <span role="status">
          {shown && (shown.copied ? "Image copied." : "Could not copy the image. Use Save image instead.")}
        </span>
      </div>
    </div>
  );
}
