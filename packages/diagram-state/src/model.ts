import type { LanguageDiagnostic, TextRange } from "@plantuml-studio/language-core";

export type StateNodeKind =
  | "state"
  | "initial"
  | "final"
  | "choice"
  | "fork"
  | "join"
  | "end"
  | "history"
  | "deepHistory"
  | "entryPoint"
  | "exitPoint"
  | "pin"
  | "other";

export interface StateDescription {
  text: string;
  /** The text after the colon. */
  range: TextRange;
  /** What removing this description deletes: a whole line, or (inline) the ` : text` tail of a declaration. */
  removeRange: TextRange;
  /** `state X : text`; otherwise a standalone `X : text` line. */
  inline: boolean;
}

export interface StateNode {
  /** The name used to refer to the state, or a synthetic id (`top:start`, `Comp:1:end`, `Comp:history`) for `[*]` and `[H]`. */
  id: string;
  name: string;
  label?: string;
  /** Set when declared as `state "Label" as Alias` or `state Alias as "Label"`. */
  alias?: string;
  kind: StateNodeKind;
  /** The enclosing composite. Simple names are global, but a state still lives in one scope. */
  parentId?: string;
  /** Concurrent region (0 is the first). Only set for children of a composite that has separators. */
  regionIndex?: number;
  composite: boolean;
  /** Only used in transitions, notes or descriptions; `sourceRange` is the first line that uses it. */
  implicit: boolean;
  /** `[*]` and `[H]` nodes made by the parser. */
  synthetic?: boolean;
  /** The identity is a quoted token: `state "Name"`. */
  quoted?: boolean;
  /** `state A.X` declares X inside A; this is `A`. */
  qualifier?: string;
  descriptions: StateDescription[];
  /** The text inside the first `<<…>>`. */
  stereotype?: string;
  /** Colour and line style tokens as written (`#red`, `##[dashed]blue`), kept on update. */
  style?: string;
  /** Other declarations of the same name that the engine merges into this one. */
  duplicates?: TextRange[];
  declarationRange?: TextRange;
  nameRange?: TextRange;
  /** The quoted label including its quotes. */
  labelRange?: TextRange;
  stereotypeRange?: TextRange;
  openRange?: TextRange;
  closeRange?: TextRange;
  sourceRange: TextRange;
}

export interface StateTransition {
  id: string;
  from: string;
  to: string;
  /** The endpoint token as written, for the source side of the arrow (`A`, `[*]`, `Comp[H]`). */
  fromRange: TextRange;
  toRange: TextRange;
  /** The arrow token as written. */
  arrow: string;
  arrowRange: TextRange;
  direction?: "left" | "right" | "up" | "down";
  color?: string;
  lineStyle?: "dashed" | "dotted" | "bold" | "hidden";
  label?: string;
  labelRange?: TextRange;
  scopeId?: string;
  /** Source order. */
  index: number;
  sourceRange: TextRange;
}

export interface StateNote {
  id: string;
  text: string;
  placement: "left" | "right" | "top" | "bottom";
  targetId: string;
  block: boolean;
  color?: string;
  sourceRange: TextRange;
}

export interface StateRegion {
  parentId: string;
  /** 1 for the first separator, which starts the second region. */
  index: number;
  separator: "--" | "||";
  range: TextRange;
}

export interface StateSettings {
  direction?: "left-to-right" | "top-to-bottom";
  hideEmptyDescription?: boolean;
  title?: string;
  directionRange?: TextRange;
  hideEmptyDescriptionRange?: TextRange;
  titleRange?: TextRange;
}

export interface StateDocument {
  states: StateNode[];
  transitions: StateTransition[];
  notes: StateNote[];
  regions: StateRegion[];
  settings: StateSettings;
  /** Constructs kept as written and never edited. */
  unknown: Array<{ text: string; range: TextRange }>;
  /** Outermost `!if`, `!procedure` and similar regions. Operations refuse to edit inside them. */
  protectedRanges: TextRange[];
  /** The source has `!include` lines, so a state may be declared in code this parser cannot see. */
  hasInclude: boolean;
  diagnostics: LanguageDiagnostic[];
}
