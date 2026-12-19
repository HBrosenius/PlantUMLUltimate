import { describeKindsWith, supportsAiEdit } from "@plantuml-studio/review-core";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DiagramKind } from "../../model";
import { onAiDraftRequest, onAiEditDialogRequest, currentEditorSelection, type AiEditRange } from "./ai-edit-bridge";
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
  kind: DiagramKind;
  source: string;
  readOnly: boolean;
  /** Source range of the diagram object selected in the preview (a message, participant or task). */
  selectedObjectRange: AiEditRange | undefined;
  /** Opens Settings on the AI assistant page. */
  openAiSettings(): void;
  notify(message: string): void;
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

  // "Describe it" in the new-diagram chooser: the new document becomes the active one a moment after the request.
  useEffect(
    () =>
      onAiDraftRequest((description) => {
        window.setTimeout(() => {
          const current = latest.current;
          if (current.readOnly || !aiEditSupports(current.kind)) return;
          void loadRememberedAiKey().then(() => setOpen({ selection: undefined, create: { description } }));
        }, 60);
      }),
    [],
  );

  return {
    aiEdit: open,
    askAi: () => void askAi(),
    askAiAt: (range: AiEditRange | undefined) => void askAi(range),
    closeAiEdit: () => setOpen(undefined),
  };
}
