import { describeKindsWith, supportsAiEdit } from "@plantuml-studio/review-core";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DiagramKind } from "../../model";
import {
  onAiDraftRequest,
  type AiDraftRequest,
  onAiEditDialogRequest,
  currentEditorSelection,
  type AiEditRange,
} from "./ai-edit-bridge";
import { getAiAssistantState, loadRememberedAiKey, subscribeAiAssistant } from "./ai-settings";

/** Whether the assistant can change this kind. The list lives in the capability table (`aiEdit`). */
export function aiEditSupports(kind: DiagramKind): boolean {
  return supportsAiEdit(kind);
}

/** What the assistant says when asked to change a kind it does not support. */
export function unsupportedAiEditMessage(): string {
  return `The AI assistant can change ${describeKindsWith("aiEdit")} diagrams for now.`;
}

/** True when the user has turned the assistant on. Menus that are otherwise unchanged use this to stay quiet. */
export function useAiAssistantEnabled(): boolean {
  return useSyncExternalStore(subscribeAiAssistant, () => getAiAssistantState().enabled);
}

/**
 * Picks what "the selection" means when no range is passed explicitly. Selecting an object in the
 * diagram also highlights part of it in the source, so an editor selection that lies inside the selected
 * object is that highlight, not a choice: use the whole object then. An editor selection elsewhere wins.
 */
export function chooseSelection(
  editor: AiEditRange | undefined,
  diagramObject: AiEditRange | undefined,
): AiEditRange | undefined {
  const object = diagramObject ? { from: diagramObject.from, to: diagramObject.to } : undefined;
  if (!editor) return object;
  if (object && editor.from >= object.from && editor.to <= object.to) return object;
  return editor;
}

export interface AiEditLauncherInput {
  /** The active document. A requested draft opens when this differs from the one at request time. */
  documentId: string;
  kind: DiagramKind;
  source: string;
  readOnly: boolean;
  /** Source range of the diagram object selected in the preview (a message, participant or task). */
  selectedObjectRange: AiEditRange | undefined;
  /** Opens Settings on the AI assistant page. */
  openAiSettings(): void;
  notify(message: string): void;
}

/** A requested draft is dropped when its document has not become active by then. */
export const DRAFT_REQUEST_TIMEOUT_MS = 5000;

/**
 * What to do with a pending draft request: keep waiting while the document from before the request is still
 * active, open when a different document of the requested kind is, and drop it for anything else.
 */
export function draftDecision(
  pending: { kind: DiagramKind; fromId: string },
  active: { documentId: string; kind: DiagramKind; readOnly: boolean },
): "wait" | "open" | "drop" {
  if (active.documentId === pending.fromId) return "wait";
  return active.kind === pending.kind && !active.readOnly && aiEditSupports(active.kind) ? "open" : "drop";
}

/**
 * Owns the "Ask AI to change the selection…" flow for the app: where the selection comes from, the
 * feature-off redirect to Settings, and whether the dialog is open. The dialog itself is rendered by the
 * document dialogs.
 */
export function useAiEditLauncher(input: AiEditLauncherInput) {
  const [open, setOpen] = useState<
    { selection: AiEditRange | undefined; create?: { description: string } } | undefined
  >();
  const latest = useRef(input);
  latest.current = input;

  const askAi = useCallback(async (explicit?: AiEditRange) => {
    const current = latest.current;
    if (current.readOnly) return current.notify("This document is read-only, so the AI assistant cannot change it.");
    if (!aiEditSupports(current.kind)) return current.notify(unsupportedAiEditMessage());
    // Without a key the dialog offers "copy the prompt" instead of sending, so it opens either way.
    await loadRememberedAiKey();
    setOpen({
      selection:
        explicit ?? chooseSelection(currentEditorSelection(current.source.length), current.selectedObjectRange),
    });
  }, []);

  useEffect(() => onAiEditDialogRequest((range) => void askAi(range)), [askAi]);

  // "Describe it" in the new-diagram chooser: open only once the document it creates is the active one.
  const [pending, setPending] = useState<(AiDraftRequest & { fromId: string }) | undefined>();
  useEffect(
    () => onAiDraftRequest((request) => setPending(request && { ...request, fromId: latest.current.documentId })),
    [],
  );
  useEffect(() => {
    if (!pending) return;
    const expire = window.setTimeout(() => setPending(undefined), DRAFT_REQUEST_TIMEOUT_MS);
    return () => window.clearTimeout(expire);
  }, [pending]);
  const { documentId, kind, readOnly } = input;
  useEffect(() => {
    if (!pending || draftDecision(pending, { documentId, kind, readOnly }) === "wait") return;
    setPending(undefined);
    if (draftDecision(pending, { documentId, kind, readOnly }) === "open")
      void loadRememberedAiKey().then(() =>
        setOpen({ selection: undefined, create: { description: pending.description } }),
      );
  }, [pending, documentId, kind, readOnly]);

  return {
    aiEdit: open,
    askAi: () => void askAi(),
    askAiAt: (range: AiEditRange | undefined) => void askAi(range),
    closeAiEdit: () => setOpen(undefined),
  };
}
