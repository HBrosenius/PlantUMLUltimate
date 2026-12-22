import { includeContextFor } from "../../render/include-environment";
import { expandIncludes, mayContainIncludes } from "../../render/includes";
import type { DiagramKind } from "../../model";
import { encodeAppLink, LONG_LINK_LENGTH } from "./app-link-format";
import type { CopyView } from "./AppLinkCopyDialog";
import type { AppLinkHostProps } from "./AppLinkHost";

export interface CopyInput {
  source: string;
  kind: DiagramKind;
  name: string;
  documentId: string;
}

export interface MadeLink {
  /** Absent when the diagram is too large for a link. */
  link: string | undefined;
  /** What the sender should know about this link. */
  warnings: string[];
}

export const COPIED_MESSAGE =
  "Copied app link. It contains the diagram's source, and anybody with the link can read it.";
export const TOO_LONG_MESSAGE =
  "The link would be longer than 32,000 characters, so it was not copied. Use File → Export → Snapshot (HTML) instead.";
export const INCLUDES_WARNING =
  "This diagram includes files from the document, a project or a repository. They are not in the link, so the diagram may not draw for others.";
export const longLinkWarning = (length: number) =>
  `The link is ${length.toLocaleString("en-US")} characters long, and some chat and email apps may cut it.`;

/** Whether the source includes anything that does not ship with the app (the C4 library, icons and themes do). */
function includesFiles(source: string, documentId: string): boolean {
  if (!mayContainIncludes(source)) return false;
  return expandIncludes(source, includeContextFor(documentId)).includes.some(
    (entry) => entry.origin !== "library" && entry.origin !== "theme",
  );
}

export function makeAppLink(input: CopyInput): MadeLink {
  const link = encodeAppLink(window.location.href, input);
  if (!link) return { link, warnings: [TOO_LONG_MESSAGE] };
  const warnings: string[] = [];
  if (link.length > LONG_LINK_LENGTH) warnings.push(longLinkWarning(link.length));
  if (includesFiles(input.source, input.documentId)) warnings.push(INCLUDES_WARNING);
  return { link, warnings };
}

/** A plain success is a status message; anything the sender has to read or do gets a dialog. */
export function reportCopy(
  made: MadeLink,
  copied: boolean,
  show: (view: CopyView) => void,
  notify: (message: string) => void,
): void {
  if (copied && made.link && made.warnings.length === 0) notify(COPIED_MESSAGE);
  else show({ type: "result", made, copied });
}

/** What happens once the chunk is here: returns the link for the waiting clipboard write, or asks to confirm. */
export function finishCopy(
  { activeDocument, workspace, tabs, notify }: AppLinkHostProps,
  written: Promise<boolean> | undefined,
  show: (view: CopyView) => void,
): string | undefined {
  const input = {
    source: workspace.source,
    kind: workspace.diagramKind,
    name: activeDocument.displayName || workspace.fileName.replace(/\.(pumlu|puml|plantuml)$/i, ""),
    documentId: tabs.activeId,
  };
  if (!written) {
    show({ type: "confirm", input });
    return undefined;
  }
  const made = makeAppLink(input);
  void written.then((copied) => reportCopy(made, copied, show, notify));
  return made.link;
}
