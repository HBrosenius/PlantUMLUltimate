import type { UseCaseDocument } from "@plantuml-studio/diagram-usecase";
import type { TextRange } from "@plantuml-studio/language-core";

/** The selected Use Case object; the AI edit focuses on its source lines. */
export interface UseCaseAiSelection {
  element?: { sourceRange: TextRange } | undefined;
  relationship?: { sourceRange: TextRange } | undefined;
  package?: { sourceRange: TextRange } | undefined;
  note?: { sourceRange: TextRange } | undefined;
}

export const usecaseAiSelectionRange = (selection: UseCaseAiSelection): TextRange | undefined =>
  (selection.element ?? selection.relationship ?? selection.package ?? selection.note)?.sourceRange;

/** The source lines of the actor, use case or package a right-click on a symbol points at. Undefined when unknown. */
export function usecaseAiEditRange(document: UseCaseDocument, key: string): TextRange | undefined {
  return (
    document.elements.find((item) => item.id === key)?.sourceRange ??
    document.packages.find((item) => item.id === key)?.sourceRange
  );
}
