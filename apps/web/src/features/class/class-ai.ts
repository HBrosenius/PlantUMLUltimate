import type { ClassDocument } from "@plantuml-studio/diagram-class";
import type { TextRange } from "@plantuml-studio/language-core";

/** The selected Class object, by id; the AI edit focuses on its source lines (a class includes its members). */
export interface ClassAiSelection {
  entity?: { sourceRange: TextRange } | undefined;
  relationship?: { sourceRange: TextRange } | undefined;
  package?: { sourceRange: TextRange } | undefined;
  note?: { sourceRange: TextRange } | undefined;
}

export const classAiSelectionRange = (selection: ClassAiSelection): TextRange | undefined =>
  (selection.entity ?? selection.relationship ?? selection.package ?? selection.note)?.sourceRange;

/** The source lines of the entity or package a right-click on a Class symbol points at. Undefined when unknown. */
export function classAiEditRange(document: ClassDocument, key: string): TextRange | undefined {
  return (
    document.entities.find((item) => item.id === key)?.sourceRange ??
    document.packages.find((item) => item.id === key)?.sourceRange
  );
}
