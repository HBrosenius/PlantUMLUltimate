import type { DiagramOutlineEntry } from "../../diagram-outline";
import { findUseCaseObjectAt } from "@plantuml-studio/diagram-usecase";
import { COMMON_MULTI_SELECT, kindWiring } from "../../kind-wiring-types";

export const usecaseWiring = kindWiring({
  outline: {
    extras: ({ useCaseDocument, entry, named }) => {
      const extras: DiagramOutlineEntry[] = [];
      useCaseDocument.relationships.forEach((item) =>
        extras.push(
          entry(
            `usecase:${item.id}`,
            "usecase-relationship",
            "Relationship",
            item.label || `${named(item.from)} → ${named(item.to)}`,
            item.sourceRange,
            { type: "usecase-object", id: item.id },
          ),
        ),
      );
      useCaseDocument.notes.forEach((item) =>
        extras.push(
          entry(`usecase:${item.id}`, "usecase-note", "Note", item.text, item.sourceRange, {
            type: "usecase-object",
            id: item.id,
          }),
        ),
      );
      return extras;
    },
    hierarchy: ({ useCaseDocument }) => [
      ...useCaseDocument.packages.map((item) => [item.id, item] as const),
      ...useCaseDocument.elements.map((item) => [item.id, { label: item.label, parentId: item.packageId }] as const),
    ],
  },
  editor: {
    onCursor: (c) => {
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.selectUseCaseFromSource(occurrence?.key, findUseCaseObjectAt(c.useCaseDocument, c.position)?.id);
    },
  },
  selection: {
    restore: (c, position) => {
      c.selectUseCaseFromSource(c.symbolAt(position)?.key, findUseCaseObjectAt(c.useCaseDocument, position)?.id);
    },
  },
  multiSelect: COMMON_MULTI_SELECT,
});
