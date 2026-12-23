import { parseTree, type TreeDialect } from "@plantuml-studio/diagram-tree";
import { dialectFor } from "./dialect";
import type { WbsDocument, WbsNode } from "./model";

let lastSource: string | undefined;
let lastDialect: TreeDialect | undefined;
let lastDocument: WbsDocument | undefined;

/** An end line of the other kind (`@startwbs` closed by `@endkanban`) is named, instead of only "missing". */
function mismatchedEnd(source: string, dialect: TreeDialect, document: WbsDocument): WbsDocument {
  if (!document.diagnostics.some((item) => item.code === "missing-end")) return document;
  const found = /^([^\S\r\n]*)(@end(?:wbs|kanban))\b/im.exec(source);
  if (!found) return document;
  const from = found.index + found[1]!.length;
  return {
    ...document,
    diagnostics: document.diagnostics.map((item) =>
      item.code === "missing-end"
        ? {
            ...item,
            message: `${found[2]} does not close ${dialect.start}. Write ${dialect.end}`,
            range: { from, to: from + found[2]!.length },
          }
        : item,
    ),
  };
}

/** Reads a WBS source, or a Kanban source. `expected` names the kind of a source that has no start line. */
export function parseWbs(source: string, expected?: "kanban"): WbsDocument {
  const dialect = dialectFor(source, expected);
  if (source === lastSource && dialect === lastDialect && lastDocument) return lastDocument;
  const document = mismatchedEnd(source, dialect, parseTree<WbsNode>(source, dialect));
  lastSource = source;
  lastDialect = dialect;
  lastDocument = document;
  return document;
}

export function findWbsNodeAt(document: WbsDocument, position: number): WbsNode | undefined {
  return document.nodes.find((node) => position >= node.sourceRange.from && position <= node.sourceRange.to);
}
