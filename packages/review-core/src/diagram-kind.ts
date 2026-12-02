import { isC4Source } from "@plantuml-studio/diagram-c4";

export type DiagramKind =
  "gantt" | "sequence" | "usecase" | "class" | "component" | "activity" | "wbs" | "mindmap" | "c4" | "state";

const SEQUENCE_DECLARATION = /^\s*(?:participant|actor|boundary|control|entity|database|collections|queue)\b/im;
const SEQUENCE_STATEMENT =
  /^\s*(?:activate|deactivate|destroy|autoactivate|return|create\s+(?:participant|actor|boundary|control|entity|database|collections|queue)|alt|else|opt|loop|par|break|critical|group|partition|ref\s+over|note\s+(?:left|right|over|across)|hnote\b|rnote\b|==|\.\.\.|\|\|\d*\|\|)\b/im;
const SEQUENCE_MESSAGE =
  /^\s*(?:"[^"]+"|[\w.$:]+|\[|\?)[ \t]*(?:[ox<]?<?[-.\\/]+(?:\([^)]*\))?[ox>]+|[ox<]+[-.\\/]+(?:\([^)]*\))?>?)[ \t]*(?:"[^"]+"|[\w.$:]+|\]|\?)?(?:\s*(?:--|\+\+|\*\*|!!))*\s*(?::|$)/im;
const USECASE_DECLARATION = /^\s*(?:usecase\/?\b|\([^\n)]+\)\/?(?:\s+as\s+\S+)?\s*$)/im;
const USECASE_RELATION =
  /(?:<<\s*(?:include|extend)\s*>>|\([^\n)]+\)\s*(?:<?[-.]+|[-.]+>?)|(?:<?[-.]+|[-.]+>?)\s*\([^\n)]+\))/im;
const CLASS_DECLARATION = /^\s*(?:abstract\s+class|abstract|class|interface|enum|annotation)\b/im;
const COMPONENT_DECLARATION = /^\s*(?:component|cloud|node|artifact|file|folder)\b/im;
// Rectangles group both use cases and components, so they only indicate a component diagram
// when nothing identifies the source as a use-case diagram.
const RECTANGLE_DECLARATION = /^\s*rectangle\b/im;
// Bare `else`, `end` and `partition` are omitted: sequence diagrams use them for alt/group blocks.
const ACTIVITY_STATEMENT =
  /^\s*(?:(?:start|stop|detach|kill)\s*$|:[^;]+;|if\s*\(|elseif\s*\(|endif\b|switch\s*\(|case\s*\(|endswitch\b|fork\b|fork\s+again\b|end\s+fork\b|split\b|repeat\b|repeat\s+while\b|while\s*\(|endwhile\b)/im;

// A state declaration: `state Idle`, `state "Long name" as L`, `state Parent.Child`. A class field such as
// `state : String` has a colon straight after the keyword and does not match.
const STATE_DECLARATION = /^[ \t]*state[ \t]+(?:"[^"\n]+"|[\p{L}_][\p{L}\p{N}_.]*)/iu;

/**
 * The strong state signal: a transition with `[*]` on either side (`[*] --> A`, `A --> [*]`, `[*] <-- A`).
 * Scanned line by line with `indexOf` and anchored checks only.
 */
export function hasStateTransitionSignal(source: string): boolean {
  for (const line of source.split("\n")) {
    const text = line.trim();
    if (!text.includes("[*]") || text.startsWith("'")) continue;
    const at = text.indexOf("[*]");
    if (at === 0) {
      if (/^\[\*\][ \t]*[-.<]/.test(text)) return true;
      continue;
    }
    const before = text.slice(0, at).trimEnd();
    if (/[>\-.]$/.test(before) && !/^(?:note|title|header|footer|legend)\b/i.test(text)) return true;
  }
  return false;
}

function hasStateDeclaration(source: string): boolean {
  return source.split("\n").some((line) => STATE_DECLARATION.test(line));
}

export function detectDiagramKind(source: string): DiagramKind | undefined {
  if (/^\s*@startgantt\b/im.test(source)) return "gantt";
  if (/^\s*@startwbs\b/im.test(source)) return "wbs";
  if (/^\s*@startmindmap\b/im.test(source)) return "mindmap";
  if (!/^\s*@startuml\b/im.test(source)) return undefined;
  // C4 first: its macros (`Component(...)`) would otherwise read as component declarations.
  if (isC4Source(source)) return "c4";
  // State before activity. `[*]` transitions are decisive; `state X` lines only count when nothing else claims them.
  if (hasStateTransitionSignal(source)) return "state";
  if (
    hasStateDeclaration(source) &&
    !CLASS_DECLARATION.test(source) &&
    !COMPONENT_DECLARATION.test(source) &&
    !USECASE_DECLARATION.test(source)
  )
    return "state";
  if (ACTIVITY_STATEMENT.test(source)) return "activity";
  if (COMPONENT_DECLARATION.test(source)) return "component";
  if (CLASS_DECLARATION.test(source)) return "class";
  if (USECASE_DECLARATION.test(source) || USECASE_RELATION.test(source)) return "usecase";
  if (RECTANGLE_DECLARATION.test(source)) return "component";
  if (SEQUENCE_DECLARATION.test(source) || SEQUENCE_STATEMENT.test(source) || SEQUENCE_MESSAGE.test(source)) {
    return "sequence";
  }
  return undefined;
}

/**
 * State diagrams saved before State existed were stored as Sequence (`A --> B` reads as a message) or Gantt
 * (the fallback). Only the strong `[*]` transition signal moves them, so no other stored kind is second-guessed.
 */
export function reclassifyStoredKind<T extends string>(kind: T, source: string): T | "state" {
  if (
    (kind === "sequence" || kind === "gantt") &&
    hasStateTransitionSignal(source) &&
    detectDiagramKind(source) === "state"
  )
    return "state";
  return kind;
}

export function normalizeDiagramKind(value: unknown, source: string): DiagramKind {
  if (value === "sequence" || value === "gantt") return reclassifyStoredKind(value, source);
  if (
    value === "state" ||
    value === "gantt" ||
    value === "sequence" ||
    value === "usecase" ||
    value === "class" ||
    value === "component" ||
    value === "activity" ||
    value === "wbs" ||
    value === "mindmap" ||
    value === "c4"
  )
    return value;
  return detectDiagramKind(source) ?? "gantt";
}
