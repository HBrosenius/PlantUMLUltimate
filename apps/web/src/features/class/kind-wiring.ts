import type { DiagramOutlineEntry } from "../../diagram-outline";
import { findClassObjectAt } from "@plantuml-studio/diagram-class";
import { COMMON_MULTI_SELECT, kindWiring } from "../../kind-wiring-types";

/** Class and component diagrams share this wiring (`component` uses the class model). */
export const classWiring = kindWiring({
  outline: {
    extras: ({ classDocument, entry, named }) => {
      const extras: DiagramOutlineEntry[] = [];
      classDocument.relationships.forEach((item) =>
        extras.push(
          entry(
            `class:${item.id}`,
            "class-relationship",
            "Relationship",
            item.label || `${named(item.from)} → ${named(item.to)}`,
            item.sourceRange,
            { type: "class-object", id: item.id },
          ),
        ),
      );
      classDocument.notes.forEach((item) =>
        extras.push(
          entry(`class:${item.id}`, "class-note", "Note", item.text, item.sourceRange, {
            type: "class-object",
            id: item.id,
          }),
        ),
      );
      return extras;
    },
    hierarchy: ({ classDocument }) => [
      ...classDocument.packages.map((item) => [item.id, item] as const),
      ...classDocument.entities.map((item) => [item.id, { label: item.label, parentId: item.packageId }] as const),
    ],
  },
  editor: {
    onCursor: (c) => {
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      const member = c.classDocument.entities
        .flatMap((entity) => entity.members.map((item) => ({ entity, item })))
        .find(({ item }) => c.position >= item.sourceRange.from && c.position <= item.sourceRange.to);
      c.selectClassFromSource(
        occurrence?.key ?? member?.entity.id,
        member?.item.id,
        findClassObjectAt(c.classDocument, c.position)?.id,
      );
    },
  },
  selection: {
    restore: (c, position) => {
      c.selectClassFromSource(c.symbolAt(position)?.key, undefined, findClassObjectAt(c.classDocument, position)?.id);
    },
  },
  multiSelect: COMMON_MULTI_SELECT,
});
