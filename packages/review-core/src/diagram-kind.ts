import { isC4Source } from "@plantuml-studio/diagram-c4";
import { isDiagramKind, type DiagramKind } from "@plantuml-studio/document-format/diagram-kinds";

export type { DiagramKind };

const SEQUENCE_DECLARATION = /^\s*(?:participant|actor|boundary|control|entity|database|collections|queue)\b/im;
const SEQUENCE_STATEMENT =
  /^\s*(?:activate|deactivate|destroy|autoactivate|return|create\s+(?:participant|actor|boundary|control|entity|database|collections|queue)|alt|else|opt|loop|par|break|critical|group|partition|ref\s+over|note\s+(?:left|right|over|across)|hnote\b|rnote\b|==|\.\.\.|\|\|\d*\|\|)\b/im;
// No two neighbouring parts may match the same characters, or a crafted line (a shared document) takes quadratic time:
// names cannot end in `.`, a leading `o`/`x` only decorates an arrow after a space, the arrow head takes every `o`/`x`
// next to it, spaces between parts are matched once, and an activation suffix (`++`, `--`...) ends the check.
const SEQUENCE_MESSAGE =
  /^[ \t]*(?:"[^"\n]+"|[\w$:]+(?:\.+[\w$:]+)*|\[|\?)[ \t]*(?:(?:<|(?<![\w$:])[ox])[ox<]*[-.\\/]+(?:\([^)\n]*\))?[ox>]*|[-.\\/]+(?:\([^)\n]*\))?[ox>]+)(?:[ \t]*(?:"[^"\n]+"|\]|\?|(?:(?<=\s)|(?![ox.]))[\w.$:]+))?[ \t]*(?::|$|--|\+\+|\*\*|!!)/im;
const USECASE_DECLARATION = /^\s*(?:usecase\/?\b|\([^\n)]+\)\/?(?:\s+as\s+\S+)?\s*$)/im;
// An arrow is matched from the start of its run of `-`/`.` and a use case name holds no parentheses, so a line of
// dashes or brackets is scanned once.
const USECASE_RELATION = /<<\s*(?:include|extend)\s*>>|\([^\n()]+\)\s*<?[-.]|(?<![-.])[-.]+>?\s*\([^\n()]+\)/im;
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

// Families the app has no editor for. Tier A is decisive wherever it appears in an `@startuml` document; tier B only
// counts once none of the ten kinds claimed the source (a class diagram may also declare `object`s, any diagram may
// embed `json` or `salt` blocks).
const TIMING_DECLARATION =
  /^[ \t]*(?:robust|concise|clock|binary|analog)[ \t]+(?:"[^"\n]+"|[\w.]+)(?:[ \t]+(?:as|with)\b|[ \t]*$)/im;
const TIMING_MARKER = /^[ \t]*@[ \t]*[+-]?\d/m;
const ARCHIMATE_DECLARATION = /^[ \t]*archimate\b|!include\s+<archimate\//im;
const NWDIAG_BLOCK = /^[ \t]*(?:nwdiag|network)[ \t]*\{|^[ \t]*(?:nwdiag|network)[ \t]+\S+[ \t]*\{/im;
const SALT_BLOCK = /^[ \t]*salt\b/im;
const DATA_BLOCK = /^[ \t]*(?:json|yaml)[ \t]+(?:"[^"\n]+"|[\w.]+)[ \t]*(?:\{|$)/im;
const ER_ENTITY =
  /^[ \t]*entity[ \t]+(?:"[^"\n]+"|[\w.]+)(?:[ \t]+as[ \t]+\w+)?[ \t]*(?:<<[^>\n]*>>[ \t]*)?(?:#\w+[ \t]*)?\{/im;
const CROWS_FOOT = /(?:\|\||\|o|o\||\}o|\}\|)[ \t]*[-.]{2}|[-.]{2}[ \t]*(?:\|\||o\||\|o|o\{|\|\{)/;
// Class keywords that no other family uses (`entity` is also a Sequence participant). With a body they are decisive;
// a bare `struct Foo` only counts when nothing says Sequence, since the words also start ordinary prose.
const NEW_CLASS_DECLARATION = String.raw`^[ \t]*[+~#-]?(?:struct|record|exception|protocol|dataclass|metaclass|stereotype|static[ \t]+class)[ \t]+(?:"[^"\n]+"|[\p{L}\p{N}_][\p{L}\p{N}_.$-]*)(?:[ \t]+as[ \t]+(?:"[^"\n]+"|[\p{L}\p{N}_.$]+))?(?:[ \t]*<[^<>{}\n]*>)?(?:[ \t]*<<[^>\n]*>>)?(?:[ \t]*#[^\s{]+)?(?:[ \t]+(?:extends|implements)[ \t][^{\n]*|[ \t]*)`;
const NEW_CLASS_BLOCK = new RegExp(`${NEW_CLASS_DECLARATION}\\{`, "imu");
const NEW_CLASS_LINE = new RegExp(`${NEW_CLASS_DECLARATION}\r?$`, "imu");
const TEXT_BLOCK_START =
  /^(?:note\b(?![^\n]*(?::|"))|(?:title|legend|header|footer)(?:[ \t]+(?:left|right|center|top|bottom))*$)/i;
const TEXT_BLOCK_END = /^end[ \t]?(?:note|title|legend|header|footer)$/i;
const OBJECT_DECLARATION = /^[ \t]*(?:object|map)[ \t]+(?:"[^"\n]+"|[\w.]+)/im;
// Deployment shapes that are neither component nor sequence declarations. `rectangle` is handled by the chain below.
const DEPLOYMENT_DECLARATION = /^[ \t]*(?:storage|frame|card|agent|stack|hexagon)[ \t]+(?:"[^"\n]+"|[\w.]+)/im;

/** Strong evidence of a PlantUML family without its own editor (Timing, Archimate, Network). */
function hasGenericFamilySignal(source: string): boolean {
  return (
    TIMING_DECLARATION.test(source) ||
    TIMING_MARKER.test(source) ||
    ARCHIMATE_DECLARATION.test(source) ||
    NWDIAG_BLOCK.test(source)
  );
}

/** Entity-relationship evidence: the Class editor reads it, unless the source also belongs to another family. */
const hasErSignal = (source: string) => ER_ENTITY.test(source) || CROWS_FOOT.test(source);

/** Declarations that an ER source cannot have if the Class editor is to own it. */
function hasNonErDeclaration(source: string): boolean {
  return (
    COMPONENT_DECLARATION.test(source) ||
    USECASE_DECLARATION.test(source) ||
    ACTIVITY_STATEMENT.test(source) ||
    hasStateTransitionSignal(source) ||
    hasStateDeclaration(source) ||
    OBJECT_DECLARATION.test(source) ||
    DEPLOYMENT_DECLARATION.test(source) ||
    SALT_BLOCK.test(source) ||
    DATA_BLOCK.test(source)
  );
}

/** The source without multi-line notes and titles, whose prose may start with any word. */
function withoutTextBlocks(source: string): string {
  let inside = false;
  return source
    .split("\n")
    .filter((line) => {
      const text = line.trim();
      if (inside) {
        inside = !TEXT_BLOCK_END.test(text);
        return false;
      }
      inside = TEXT_BLOCK_START.test(text);
      return !inside;
    })
    .join("\n");
}

/** A document with no statement beyond the `@start`/`@end` lines, comments and blanks. */
function isEmptyBody(source: string): boolean {
  return source.split("\n").every((line) => {
    const text = line.trim();
    return !text || text.startsWith("'") || /^@(?:start|end)\w+\b/i.test(text);
  });
}

function hasStateDeclaration(source: string): boolean {
  return source.split("\n").some((line) => STATE_DECLARATION.test(line));
}

// Blocks whose lines may start with `*`, `+` or `-` without being nodes, and the line that closes each.
const MARK_BLOCKS: ReadonlyArray<readonly [start: RegExp, end: RegExp]> = [
  [/^<style>(?!.*<\/style>)/i, /<\/style>/i],
  [/^title$/i, /^end\s*title\b/i],
  [/^caption$/i, /^end\s*caption\b/i],
  [/^(?:(?:left|right|center)\s+)?header$/i, /^end\s*header\b/i],
  [/^(?:(?:left|right|center)\s+)?footer$/i, /^end\s*footer\b/i],
  [/^legend(?:\s+(?:top|bottom|left|right|center))*$/i, /^end\s*legend\b/i],
  [/^skinparam\b[^{]*\{$/i, /^\}$/],
  [/^!(?:unquoted\s+)?(?:procedure|function)\b(?!.*\breturn\b)/i, /^!end\s*(?:procedure|function)\b/i],
];
const MARKED_NODE = /\s<<\s*kanban\s*>>$/i;
const BREAKDOWN_START = /^[^\S\r\n]*@start(wbs|kanban)\b/im;
const NODE_COLOR = /^\s*(?:\([A-Za-z_][\w-]*\)\s*)?(?:\[#[\w-]+\]\s*)?/;
const NODE_CLOSED = /;\s*(?:<<[^<>]*>>\s*)?(?:#[\w-]+\s*)?$/;

/**
 * The first node of a WBS or Kanban source: its line and everything after the marker, with the further lines of a `:...;`
 * text. Skips comments and the blocks whose lines may look like nodes, and calls `onStatement` for every other line
 * above the node. Undefined when there is no start line or no single root before the end line.
 */
export function firstWbsNode(
  lines: readonly string[],
  onStatement?: (index: number) => void,
): { index: number; content: string } | undefined {
  let started = false;
  let end: RegExp | undefined;
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index]!.trim();
    if (!started) {
      started = /^@start(?:wbs|kanban)\b/i.test(text);
      continue;
    }
    if (end) {
      if (end.test(text)) end = undefined;
      continue;
    }
    if (!text || text.startsWith("'")) continue;
    if (text.startsWith("/'")) {
      if (!text.includes("'/", 2)) end = /'\//;
      continue;
    }
    if (/^@end(?:wbs|kanban)\b/i.test(text)) return undefined;
    const node = /^(\*+|\++|-+)_?([\s\S]*)$/.exec(text);
    if (!node) {
      onStatement?.(index);
      end = MARK_BLOCKS.find(([start]) => start.test(text))?.[1];
      continue;
    }
    if (node[1]!.length !== 1) return undefined;
    let content = node[2]!;
    if (content.replace(NODE_COLOR, "").startsWith(":")) {
      // Each line is tested once, so a long unclosed text stays cheap.
      const parts = [content];
      let last = content;
      let at = index;
      while (!NODE_CLOSED.test(last.trim()) && at + 1 < lines.length) parts.push((last = lines[(at += 1)]!));
      content = parts.join("\n");
    }
    return { index, content };
  }
  return undefined;
}

/**
 * The kind the first `@startwbs` or `@startkanban` line names. A Kanban board is its own diagram type in the file
 * (docs/kanban-diagram-plan.md); its lines are those of a WBS.
 */
export function breakdownStartKind(source: string): "wbs" | "kanban" | undefined {
  return BREAKDOWN_START.exec(source)?.[1]?.toLowerCase() as "wbs" | "kanban" | undefined;
}

/**
 * The kind of an open WBS or Kanban tab after its source changed: the start line decides. Other kinds, and a source
 * that has lost its start line while being typed, keep their kind.
 */
export function followStartLine<T extends string>(kind: T, source: string): T | "wbs" | "kanban" {
  if (kind !== "wbs" && kind !== "kanban") return kind;
  return breakdownStartKind(source) ?? kind;
}

/**
 * Whether this is an `@startwbs` text with `<<kanban>>` at the end of its first node: how a board was written
 * before `@startkanban`, and how "Copy with board look" writes one. It is a WBS; the editor offers to turn it
 * into a board. Only the first node counts.
 */
export function isMarkedWbs(source: string): boolean {
  if (!/<<\s*kanban\s*>>/i.test(source) || breakdownStartKind(source) !== "wbs") return false;
  const root = firstWbsNode(source.split("\n"));
  return root !== undefined && MARKED_NODE.test(root.content.trimEnd());
}

/**
 * The kind of a PlantUML document: one of the ten with an editor, `"plantuml"` for any other family (`@startjson`,
 * `@startsalt`, Timing, Object, Archimate, ER... inside `@startuml`), or undefined when there is no `@start` line.
 */
export function detectDiagramKind(source: string): DiagramKind | undefined {
  if (/^\s*@startgantt\b/im.test(source)) return "gantt";
  const breakdown = breakdownStartKind(source);
  if (breakdown) return breakdown;
  if (/^\s*@startmindmap\b/im.test(source)) return "mindmap";
  if (!/^\s*@startuml\b/im.test(source)) return /^\s*@start[a-z][a-z0-9]*\b/im.test(source) ? "plantuml" : undefined;
  // C4 first: its macros (`Component(...)`) would otherwise read as component declarations.
  if (isC4Source(source)) return "c4";
  if (hasGenericFamilySignal(source)) return "plantuml";
  if (hasErSignal(source)) return hasNonErDeclaration(source) ? "plantuml" : "class";
  // State before activity. `[*]` transitions are decisive; `state X` lines only count when nothing else claims them.
  if (hasStateTransitionSignal(source)) return "state";
  const classBlock = () => NEW_CLASS_BLOCK.test(withoutTextBlocks(source));
  if (
    hasStateDeclaration(source) &&
    !CLASS_DECLARATION.test(source) &&
    !classBlock() &&
    !COMPONENT_DECLARATION.test(source) &&
    !USECASE_DECLARATION.test(source)
  )
    return "state";
  if (ACTIVITY_STATEMENT.test(source)) return "activity";
  if (COMPONENT_DECLARATION.test(source)) return "component";
  if (CLASS_DECLARATION.test(source) || classBlock()) return "class";
  if (USECASE_DECLARATION.test(source) || USECASE_RELATION.test(source)) return "usecase";
  if (RECTANGLE_DECLARATION.test(source)) return "component";
  if (
    !SEQUENCE_DECLARATION.test(source) &&
    !SEQUENCE_STATEMENT.test(source) &&
    NEW_CLASS_LINE.test(withoutTextBlocks(source))
  )
    return "class";
  if (
    OBJECT_DECLARATION.test(source) ||
    DEPLOYMENT_DECLARATION.test(source) ||
    SALT_BLOCK.test(source) ||
    DATA_BLOCK.test(source)
  )
    return "plantuml";
  if (SEQUENCE_DECLARATION.test(source) || SEQUENCE_STATEMENT.test(source) || SEQUENCE_MESSAGE.test(source)) {
    return "sequence";
  }
  // No sequence evidence: an empty document stays undetected (callers treat it as a blank Sequence), anything else
  // is a family without an editor.
  return isEmptyBody(source) ? undefined : "plantuml";
}

/**
 * The kind two sources are compared as. Class and Component share a model, and so do WBS and Kanban, so turning
 * one into the other is a change that review describes as WBS nodes.
 */
export function comparableKind<T extends string>(kind: T | undefined): T | "component" | "wbs" | undefined {
  if (kind === "class") return "component";
  return kind === "kanban" ? "wbs" : kind;
}

/**
 * State diagrams saved before State existed were stored as Sequence (`A --> B` reads as a message) or Gantt
 * (the fallback). Only the strong `[*]` transition signal moves them, so no other stored kind is second-guessed.
 */
function detectsAsOtherFamily(source: string): boolean {
  const start = /^\s*@start([a-z][a-z0-9]*)\b/im.exec(source)?.[1]?.toLowerCase();
  if (!start || start === "gantt") return false;
  if (start !== "uml") return start !== "wbs" && start !== "kanban" && start !== "mindmap";
  return (hasGenericFamilySignal(source) || hasErSignal(source)) && detectDiagramKind(source) === "plantuml";
}

/**
 * Re-detects a document that already has a kind, after its source changed (collaboration, external reload). One of
 * the ten editor kinds wins as in `detectDiagramKind`; `"plantuml"` replaces the current kind only on decisive
 * evidence, so a diagram trimmed to a title keeps its tools. Without a current kind the old fallback applies.
 */
export function redetectDiagramKind(
  current: DiagramKind | undefined,
  source: string,
  fallback?: DiagramKind,
): DiagramKind {
  const detected = detectDiagramKind(source);
  if (detected === undefined) return current ?? fallback ?? "gantt";
  // A document already stored as generic is not moved by ER evidence, which the Class editor has only since gained.
  if (current === "plantuml" && detected === "class" && hasErSignal(source) && !CLASS_DECLARATION.test(source))
    return current;
  if (detected !== "plantuml") return detected;
  if (current === "plantuml" || detectsAsOtherFamily(source)) return "plantuml";
  return current ?? "plantuml";
}

export function reclassifyStoredKind<T extends string>(
  kind: T,
  source: string,
): T | "state" | "class" | "plantuml" | "wbs" {
  // Boards saved as `@startwbs` with a mark are WBS diagrams now. A stored WBS keeps its kind (it may be linked).
  if (kind === "kanban" && breakdownStartKind(source) === "wbs") return "wbs";
  if (
    (kind === "sequence" || kind === "gantt") &&
    hasStateTransitionSignal(source) &&
    detectDiagramKind(source) === "state"
  )
    return "state";
  // ER documents were stored like this too, and the Class editor now reads them.
  if ((kind === "sequence" || kind === "gantt") && hasErSignal(source) && detectDiagramKind(source) === "class")
    return "class";
  // Timing, JSON and the like were stored as Sequence before the generic kind existed. Only decisive evidence moves
  // them: a Sequence diagram that was emptied while editing must keep its tools.
  if ((kind === "sequence" || kind === "gantt") && /^\s*@start/im.test(source) && detectsAsOtherFamily(source))
    return "plantuml";
  return kind;
}

export function normalizeDiagramKind(value: unknown, source: string): DiagramKind {
  if (value === "sequence" || value === "gantt" || value === "kanban") return reclassifyStoredKind(value, source);
  if (isDiagramKind(value)) return value;
  return detectDiagramKind(source) ?? "gantt";
}
