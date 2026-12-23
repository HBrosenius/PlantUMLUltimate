import type { TreeDialect } from "@plantuml-studio/diagram-tree";

const CONTROL =
  /^(?:@start(?:wbs|kanban)|@end(?:wbs|kanban)|title\b|caption\b|header\b|footer\b|legend\b|endlegend\b|skinparam\b|style\b|<style>|<\/style>)\b/i;

/** The WBS flavour of the shared marker-tree syntax. Internal to this package. */
export const WBS_DIALECT: TreeDialect = {
  idPrefix: "wbs",
  label: "WBS",
  start: "@startwbs",
  end: "@endwbs",
  control: CONTROL,
  allowAliases: true,
  allowArrows: true,
  skipStyleBlocks: true,
  furniture: true,
};

/** A Kanban board's lines are WBS lines; its file says `@startkanban`. */
const KANBAN_DIALECT: TreeDialect = {
  ...WBS_DIALECT,
  label: "Kanban",
  start: "@startkanban",
  end: "@endkanban",
  allowEmptyRoot: true,
  // As in the engine, an end line ends the board even inside a `:...;` text.
  textEnd: /^[^\S\r\n]*@end(?:kanban|wbs)\b/i,
  // A WBS says so already: its end line becomes part of the text, and is reported missing.
  reportUnclosedText: true,
};

const named = (source: string, tag: RegExp) => {
  const name = tag.exec(source)?.[1];
  return name && (name.toLowerCase() === "kanban" ? KANBAN_DIALECT : WBS_DIALECT);
};

/** The dialect the source names: by its start line, else by `expected`, else by its end line. */
export const dialectFor = (source: string, expected?: "kanban"): TreeDialect =>
  named(source, /^[^\S\r\n]*@start(wbs|kanban)\b/im) ||
  (expected && KANBAN_DIALECT) ||
  named(source, /^[^\S\r\n]*@end(wbs|kanban)\b/im) ||
  WBS_DIALECT;
