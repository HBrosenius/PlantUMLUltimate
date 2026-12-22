import { useEffect, useRef, useState } from "react";
import { lazyFeature } from "../../lazy-feature";
import type { AppDialog } from "../../use-app-dialog";
import type { DocumentSnapshot, WorkspaceSnapshot } from "../../workspace-storage";
import type { CopyView } from "./AppLinkCopyDialog";
import type { AppLinkPanelsProps } from "./app-link-chunk";
import { COPY_APP_LINK_EVENT, useAppLink } from "./app-link-store";

// Encoding, decoding and both dialogs are one chunk, loaded the first time a link is copied or opened.
const load = () => import("./app-link-chunk");
const Panels = lazyFeature<AppLinkPanelsProps>(
  () => load().then((module) => ({ default: module.AppLinkPanels })),
  "app link",
  { silent: true },
);

export interface AppLinkHostProps {
  activeDocument: DocumentSnapshot;
  workspace: WorkspaceSnapshot;
  tabs: { activeId: string; addDocument(input: Partial<Omit<DocumentSnapshot, "id">>): string };
  newDocumentOpen: boolean;
  openDialog(dialog: AppDialog): void;
  closeNewDocumentDialog(): void;
  notify(message: string): void;
}

/**
 * Puts a link that is still being made on the clipboard. WebKit only allows this from inside the click, so the write
 * starts at once and is handed a promise; this part therefore cannot wait for the lazy chunk. No link (too long)
 * rejects, which leaves the clipboard as it was.
 */
async function writeLater(link: Promise<string | undefined>): Promise<boolean> {
  const text = link.then((value) => value || Promise.reject(new Error("no link")));
  try {
    if (typeof ClipboardItem === "undefined") await navigator.clipboard.writeText(await text);
    else {
      const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
      blob.catch(() => undefined);
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    }
    return true;
  } catch {
    return false;
  }
}

export function AppLinkHost(props: AppLinkHostProps) {
  const { link } = useAppLink();
  const [copy, setCopy] = useState<CopyView>();
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    const onCopy = () => {
      // Both callbacks below run later, so each may name the other's promise.
      const made: Promise<string | undefined> = load().then((module) =>
        module.finishCopy(latest.current, written, setCopy),
      );
      // An encrypted document is only linked after a confirmation, whose own button does the copying.
      const written = latest.current.activeDocument.encrypted ? undefined : writeLater(made);
      made.catch(() => latest.current.notify("Could not copy the app link. Reload and try again."));
    };
    window.addEventListener(COPY_APP_LINK_EVENT, onCopy);
    return () => window.removeEventListener(COPY_APP_LINK_EVENT, onCopy);
  }, []);
  if (!copy && !link) return null;
  return <Panels {...props} copy={copy} closeCopy={() => setCopy(undefined)} />;
}
