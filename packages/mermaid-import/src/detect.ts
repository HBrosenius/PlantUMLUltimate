/** The Mermaid diagram families this package can name. Only `sequence`, `gantt`, `class`, `state`, `flowchart`, `mindmap` and `kanban` convert today. */
export type MermaidKind =
  | "sequence"
  | "gantt"
  | "class"
  | "state"
  | "flowchart"
  | "mindmap"
  | "er"
  | "journey"
  | "pie"
  | "git"
  | "timeline"
  | "quadrant"
  | "requirement"
  | "c4"
  | "sankey"
  | "xychart"
  | "block"
  | "packet"
  | "architecture"
  | "kanban"
  | "radar"
  | "zenuml"
  | "treemap";

export interface MermaidSource {
  kind: MermaidKind;
  /** The header word as written, for messages (`stateDiagram-v2`, `graph`). */
  header: string;
  /** Lines after the header, each with its 1-based line number in the text that was passed in. */
  lines: MermaidLine[];
  /**
   * For each line, how many whitespace characters were removed from its start, a tab counting as one (as Mermaid
   * counts it). Only mindmaps read it, because their hierarchy is the indentation.
   */
  indents: number[];
  /** `title:` from front matter, when there is one. */
  frontMatterTitle?: string;
  /** Front matter keys other than `title`, which are not converted. */
  frontMatterIgnored: string[];
  /** The lines between the front matter's `---`, without the block's own indentation. Kanban reads its config. */
  frontMatter?: string[];
}

export interface MermaidLine {
  /** 1-based line number in the original text. */
  number: number;
  /** The line with surrounding whitespace removed. */
  text: string;
}

const HEADERS: ReadonlyArray<readonly [RegExp, MermaidKind]> = [
  [/^sequenceDiagram$/, "sequence"],
  [/^gantt$/, "gantt"],
  [/^classDiagram(?:-v2)?$/, "class"],
  [/^stateDiagram(?:-v2)?$/, "state"],
  [/^(?:flowchart|graph)(?:-elk)?(?:\s+\S+)?$/, "flowchart"],
  [/^mindmap$/, "mindmap"],
  [/^erDiagram$/, "er"],
  [/^journey$/, "journey"],
  [/^pie(?:\s+.*)?$/, "pie"],
  [/^gitGraph(?:\s+.*)?$/, "git"],
  [/^timeline$/, "timeline"],
  [/^quadrantChart$/, "quadrant"],
  [/^requirementDiagram$/, "requirement"],
  [/^C4(?:Context|Container|Component|Dynamic|Deployment)$/, "c4"],
  [/^sankey(?:-beta)?$/, "sankey"],
  [/^xychart(?:-beta)?(?:\s+.*)?$/, "xychart"],
  [/^block(?:-beta)?$/, "block"],
  [/^packet(?:-beta)?$/, "packet"],
  [/^architecture(?:-beta)?$/, "architecture"],
  [/^kanban$/, "kanban"],
  [/^radar(?:-beta)?$/, "radar"],
  [/^zenuml$/, "zenuml"],
  [/^treemap(?:-beta)?$/, "treemap"],
];

const MAX_CHARS = 1_000_000;

/**
 * Finds a Mermaid header in `text`, tolerating blank lines, `%%` comments and `%%{…}%%` directives, a
 * `---` front matter block and a ```mermaid code fence before it. Returns the kind and the remaining lines,
 * or undefined when the text is not Mermaid. Pure, and cheap enough to run on every paste.
 */
export function detectMermaid(text: string): MermaidSource | undefined {
  if (text.length > MAX_CHARS) return undefined;
  const raw = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r\n|\r|\n/);
  let index = 0;
  const frontMatterIgnored: string[] = [];
  let frontMatterTitle: string | undefined;
  let frontMatter: string[] | undefined;
  const skipBlank = () => {
    while (index < raw.length) {
      const trimmed = raw[index]!.trim();
      if (trimmed === "") index++;
      else if (trimmed.startsWith("%%")) {
        if (trimmed.startsWith("%%{")) frontMatterIgnored.push("%%{…}%% directive");
        index++;
      } else break;
    }
  };
  skipBlank();
  if (raw[index]?.trim().startsWith("```") && /^`{3,}\s*mermaid\b/i.test(raw[index]!.trim())) index++;
  skipBlank();
  if (raw[index]?.trim() === "---") {
    const close = raw.findIndex((line, at) => at > index && line.trim() === "---");
    if (close < 0) return undefined;
    // A uniformly indented paste indents the keys as much as the `---` line.
    const margin = /^\s*/.exec(raw[index]!)![0];
    for (let at = index + 1; at < close; at++) {
      const line = raw[at]!.startsWith(margin) ? raw[at]!.slice(margin.length) : raw[at]!;
      (frontMatter ??= []).push(line);
      const key = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
      if (!key) continue; // nested `config:` values are reported through their parent key
      if (key[1]!.toLowerCase() === "title") frontMatterTitle = key[2]!.replace(/^(["'])(.*)\1$/, "$2").trim();
      else frontMatterIgnored.push(key[1]!);
    }
    index = close + 1;
  }
  skipBlank();
  const headerLine = raw[index]?.trim() ?? "";
  // A flowchart may carry its first statements after the header: `graph TD; A --> B`.
  const inline = /^((?:flowchart|graph)(?:-elk)?(?:[ \t]+(?:TB|TD|BT|LR|RL))?)[ \t]*;(.*)$/.exec(headerLine);
  const header = inline ? inline[1] : headerLine.replace(/;$/, "");
  if (!header || header.length > 80) return undefined;
  for (const [pattern, kind] of HEADERS) {
    if (!pattern.test(header)) continue;
    const lines: MermaidLine[] = [];
    const indents: number[] = [];
    if (inline?.[2]?.trim()) {
      lines.push({ number: index + 1, text: inline[2].trim() });
      indents.push(0);
    }
    for (let at = index + 1; at < raw.length; at++) {
      const text = raw[at]!.trim();
      if (text.startsWith("```")) break; // closing fence
      lines.push({ number: at + 1, text });
      indents.push(raw[at]!.length - raw[at]!.trimStart().length);
    }
    return {
      kind,
      header,
      lines,
      indents,
      frontMatterIgnored,
      ...(frontMatterTitle ? { frontMatterTitle } : {}),
      ...(frontMatter ? { frontMatter } : {}),
    };
  }
  return undefined;
}

/** Whether `text` is Mermaid at all; the only part of this package the app's main chunk needs. */
export function looksLikeMermaid(text: string): boolean {
  return detectMermaid(text) !== undefined;
}

/** True for the file names Mermaid is saved under. */
export function isMermaidFileName(name: string): boolean {
  return /\.(?:mmd|mermaid)$/i.test(name);
}

export function mermaidKindLabel(kind: MermaidKind): string {
  switch (kind) {
    case "sequence":
      return "sequence diagram";
    case "gantt":
      return "Gantt chart";
    case "class":
      return "class diagram";
    case "state":
      return "state diagram";
    case "flowchart":
      return "flowchart";
    case "mindmap":
      return "mindmap";
    case "kanban":
      return "Kanban board";
    case "er":
      return "entity relationship diagram";
    case "c4":
      return "C4 diagram";
    case "git":
      return "git graph";
    default:
      return `${kind} diagram`;
  }
}
