import { useEffect, useId, useRef } from "react";
import { describeImage, imageDataUrl } from "./image-prep";
import type { DraftImage } from "./use-draft-image";

/** One picture for a new draft: chosen, pasted while the field is on screen, or dropped onto it. */
export function ImageField({ draft }: { draft: DraftImage }) {
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const { image, busy, error, notice, load, remove } = draft;

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      const pasted = [...(data?.files ?? [])].find((item) => item.type.startsWith("image/"));
      if (!data || !pasted) return;
      // Some programs put both text and a picture of it on the clipboard: a text field then gets the text.
      const text = data.getData("text/plain").trim();
      const typing = event.target instanceof Element && event.target.closest("input, textarea");
      if (typing && text && text !== pasted.name) return;
      event.preventDefault();
      void load(pasted);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [load]);

  return (
    <div
      className="ai-image"
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-help`}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) event.preventDefault();
      }}
      onDrop={(event) => {
        const files = [...event.dataTransfer.files];
        if (!files.length) return;
        event.preventDefault();
        event.stopPropagation();
        const picked = files.find((item) => item.type.startsWith("image/")) ?? files[0]!;
        void load(picked, files.length > 1 ? "Only one image can be used, so one was added." : "");
      }}
    >
      <strong id={`${id}-label`}>Image (optional)</strong>
      <p id={`${id}-help`}>
        Choose, paste or drop one picture of a whiteboard, a screenshot or a diagram (PNG, JPEG, WebP or GIF, up to 20
        MB). The whole image goes to the assistant, including anything visible in it, such as names, faces or passwords:
        the app cannot check pictures for secrets. It is not saved.
      </p>
      {image && (
        <figure>
          <img src={imageDataUrl(image)} alt="The chosen image" />
          <figcaption>Size to be sent: {describeImage(image)}.</figcaption>
        </figure>
      )}
      <div className="ai-image-actions">
        <button ref={choose} type="button" aria-describedby={`${id}-error`} onClick={() => file.current?.click()}>
          Choose image…
        </button>
        {image && (
          <button
            type="button"
            onClick={() => {
              remove();
              choose.current?.focus();
            }}
          >
            Remove image
          </button>
        )}
      </div>
      <input
        ref={file}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif"
        aria-label="Image file"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          // Cleared so that choosing the same file again is a change.
          event.target.value = "";
          if (picked) void load(picked);
        }}
      />
      <div id={`${id}-error`} className="ai-image-error" aria-live="assertive">
        {error && <p>{error}</p>}
      </div>
      <div aria-live="polite">
        {busy && <p>Preparing the image…</p>}
        {notice && <p>{notice}</p>}
      </div>
    </div>
  );
}
