import type { DiagramKind } from "../../model";

/**
 * Two small channels between the app and the AI edit launcher, so entry points deep in the tree (the
 * source editor, the Sequence preview) need no prop drilling:
 * - the source editor reports its selection here;
 * - any entry point asks for the dialog to open with a character range.
 */
export interface AiEditRange {
  from: number;
  to: number;
}

let editorSelection: AiEditRange | undefined;

export function reportEditorSelection(anchor: number, head: number): void {
  editorSelection = anchor === head ? undefined : { from: Math.min(anchor, head), to: Math.max(anchor, head) };
}

/** The non-empty editor selection, valid for `sourceLength`, or undefined. */
export function currentEditorSelection(sourceLength: number): AiEditRange | undefined {
  return editorSelection && editorSelection.to <= sourceLength ? editorSelection : undefined;
}

type Listener = (range: AiEditRange | undefined) => void;
const listeners = new Set<Listener>();

/** Entry points call this; the launcher in the app listens. */
export function requestAiEditDialog(range?: AiEditRange): void {
  for (const listener of listeners) listener(range);
}

export function onAiEditDialogRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export interface AiDraftRequest {
  description: string;
  /** The kind of the document about to be created. */
  kind: DiagramKind;
}
type DraftListener = (request: AiDraftRequest | undefined) => void;
const draftListeners = new Set<DraftListener>();

/**
 * The new-diagram chooser calls this just before it creates the starter document. The launcher opens the draft
 * dialog once a different document has become active.
 */
export function requestAiDraft(request: AiDraftRequest): void {
  for (const listener of draftListeners) listener(request);
}

/** The starter could not be created: forget the request. */
export function cancelAiDraft(): void {
  for (const listener of draftListeners) listener(undefined);
}

export function onAiDraftRequest(listener: DraftListener): () => void {
  draftListeners.add(listener);
  return () => draftListeners.delete(listener);
}
