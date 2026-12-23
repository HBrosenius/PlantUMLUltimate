import type { MermaidKind } from "./detect";

/** What `convertMermaid` returns: PlantUML source plus every line that was left out or only approximated. */
export interface MermaidConversion {
  kind: "sequence" | "gantt" | "class" | "state" | "activity" | "component" | "mindmap" | "kanban";
  source: string;
  /** One sentence per item, each naming the Mermaid line number(s). Never empty text; may be an empty list. */
  dropped: string[];
}

/** The Mermaid family is recognised (or the text is not Mermaid at all: `unsupported` is then `"unknown"`). */
export interface MermaidUnsupported {
  unsupported: MermaidKind | "unknown";
}

export type MermaidResult = MermaidConversion | MermaidUnsupported;

/** Collects the report: single items, and items that repeat on many lines folded into one entry. */
export class Report {
  private readonly items: string[] = [];
  private readonly grouped = new Map<string, number[]>();

  dropped(line: number, text: string, why: string): void {
    this.items.push(`Line ${line}: "${clip(text)}" ${why}`);
  }

  note(message: string): void {
    this.items.push(message);
  }

  /** The same reason on several lines becomes one entry: "Lines 3, 5: …". */
  grouping(reason: string, line: number): void {
    const lines = this.grouped.get(reason);
    if (lines) {
      if (lines.at(-1) !== line) lines.push(line);
    } else this.grouped.set(reason, [line]);
  }

  list(): string[] {
    const folded = [...this.grouped].map(([reason, lines]) => {
      const shown = lines.slice(0, 8).join(", ");
      return `${lines.length === 1 ? "Line" : "Lines"} ${shown}${lines.length > 8 ? ` and ${lines.length - 8} more` : ""}: ${reason}`;
    });
    return [...this.items, ...folded];
  }
}

function clip(text: string): string {
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

/** Text safe inside a PlantUML quoted name or after a colon: no raw quotes, Mermaid line breaks as `\n`. */
export function plantText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, "\\n")
    .replace(/&#34;|&quot;/g, "'")
    .replace(/"/g, "'")
    .trim();
}
