import { selectedAiRange, symbolAiRange, type AiRangeContext } from "../../ai-ranges";
import type { DiagramKind } from "../../model";
import { useAiEditLauncher } from "./use-ai-edit-launcher";

/** The raw editor state the AI range context is built from. Selection groups are passed through as they are. */
export type AiRangeInputs = Omit<AiRangeContext, "selectedTaskRange"> & {
  selectedTask: { sourceRange: { from: number; to: number } } | undefined;
};

/** Builds the context the AI range lookups read. */
export function buildAiRangeContext(inputs: AiRangeInputs): AiRangeContext {
  const { selectedTask, ...rest } = inputs;
  return { selectedTaskRange: selectedTask?.sourceRange, ...rest };
}

interface UseAiRangeActionsOptions {
  /** The active document: its id lets a requested draft wait for the new document to become active. */
  document: { id: string; kind: DiagramKind; source: string };
  readOnly: boolean;
  ranges: AiRangeInputs;
  openAiSettings(): void;
  notify(message: string): void;
}

/** The "Ask AI" launcher wired to the selected diagram object, plus asking about a symbol occurrence. */
export function useAiRangeActions({
  document: { id: documentId, kind, source },
  readOnly,
  ranges,
  openAiSettings,
  notify,
}: UseAiRangeActionsOptions) {
  const context = buildAiRangeContext(ranges);
  const launcher = useAiEditLauncher({
    documentId,
    kind,
    source,
    readOnly,
    selectedObjectRange: selectedAiRange(kind, context),
    openAiSettings,
    notify,
  });
  const askAiAboutSymbol = (occurrence: { key: string; range: { from: number; to: number } }) =>
    launcher.askAiAt(symbolAiRange(kind, occurrence.key, context) ?? occurrence.range);
  return { ...launcher, askAiAboutSymbol };
}
