import { useMemo, useRef, useState } from "react";
import { useDialogFocus } from "../../use-dialog-focus";
import { COPIED_MESSAGE, makeAppLink, reportCopy, type CopyInput, type MadeLink } from "./app-link-copy";

export type CopyView = { type: "confirm"; input: CopyInput } | { type: "result"; made: MadeLink; copied: boolean };

export const ENCRYPTED_WARNING =
  "This diagram is in a password-protected document. The link is not encrypted: anybody who has it can read the diagram without the password.";
export const REFUSED_MESSAGE = "The browser did not allow copying. Select the link below and copy it yourself.";
export const LINK_NOTE = "The link contains the diagram's source, and anybody with the link can read it.";

export function AppLinkCopyDialog(props: { view: CopyView; onClose(): void; notify(message: string): void }) {
  const dialog = useRef<HTMLElement>(null);
  useDialogFocus(dialog, props.onClose);
  const [next, setNext] = useState<CopyView>();
  const view = next ?? props.view;
  // Made before the button is pressed, so the press itself can write it.
  const confirmed = useMemo(
    () => (props.view.type === "confirm" ? makeAppLink(props.view.input) : undefined),
    [props.view],
  );
  const title =
    view.type === "confirm" ? "Copy app link?" : view.copied ? "App link copied" : "The app link was not copied";
  const copy = () => {
    if (!confirmed) return;
    if (!confirmed.link) return setNext({ type: "result", made: confirmed, copied: false });
    const report = (copied: boolean) =>
      reportCopy(confirmed, copied, setNext, (message) => {
        props.notify(message);
        props.onClose();
      });
    // Written straight from the press: the link is ready.
    navigator.clipboard.writeText(confirmed.link).then(
      () => report(true),
      () => report(false),
    );
  };
  return (
    <div className="modal-backdrop">
      <section
        ref={dialog}
        className="document-settings-dialog app-link-copy"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-link-copy-title"
      >
        <h2 id="app-link-copy-title">{title}</h2>
        {view.type === "confirm" ? (
          <p>{ENCRYPTED_WARNING}</p>
        ) : (
          <>
            {view.copied && <p role="status">{COPIED_MESSAGE}</p>}
            {view.made.warnings.map((warning) => (
              <p key={warning} role="alert">
                {warning}
              </p>
            ))}
            {view.made.link && (
              <>
                {!view.copied && <p role="alert">{REFUSED_MESSAGE}</p>}
                {!view.copied && <p>{LINK_NOTE}</p>}
                <label>
                  App link
                  <input readOnly value={view.made.link} onFocus={(event) => event.currentTarget.select()} />
                </label>
              </>
            )}
          </>
        )}
        <div className="app-link-actions">
          {view.type === "confirm" && (
            <button type="button" className="secondary-action primary" onClick={copy}>
              Copy link
            </button>
          )}
          <button type="button" className="secondary-action" data-dialog-autofocus onClick={props.onClose}>
            {view.type === "confirm" ? "Cancel" : "Close"}
          </button>
        </div>
      </section>
    </div>
  );
}
