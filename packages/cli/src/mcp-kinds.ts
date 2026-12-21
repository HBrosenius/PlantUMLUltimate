import {
  DIAGRAM_KIND_ORDER,
  kindCliLabel,
  kindMeta,
  kindTagMarkers,
  type DiagramKind,
} from "@plantuml-studio/review-core";
import { PLANTUML_EXTENSIONS } from "./model";
import type { ToolOutcome } from "./mcp-tools";

/** One diagram kind as the `list_kinds` tool reports it. Every field comes from the kind registry in review-core. */
export interface KindInfo {
  id: DiagramKind;
  label: string;
  /** The `@start...` / `@end...` pair that marks a diagram of this kind. */
  markers: [start: string, end: string];
  /** `check` runs this kind's own syntax checks (the generic PlantUML kind only gets the boundary and include checks). */
  syntaxChecks: boolean;
  /** `review` names what changed in terms of meaning (elements, relations, messages) instead of line changes. */
  semanticReview: boolean;
}

export interface KindsResult {
  /** File extensions the CLI reads. The kind is detected from the text, not from the extension. */
  extensions: readonly string[];
  kinds: KindInfo[];
}

/** The registry, in display order. */
export function listKinds(): KindsResult {
  return {
    extensions: PLANTUML_EXTENSIONS,
    kinds: DIAGRAM_KIND_ORDER.map((id) => {
      const { capabilities } = kindMeta(id);
      return {
        id,
        label: kindCliLabel(id),
        markers: kindTagMarkers(id),
        syntaxChecks: capabilities.kindDiagnostics,
        semanticReview: capabilities.semanticReview,
      };
    }),
  };
}

/** The `list_kinds` tool: no input. */
export async function listKindsTool(): Promise<ToolOutcome> {
  const result = listKinds();
  const yes = (value: boolean) => (value ? "yes" : "no");
  const lines = result.kinds.map(
    (kind) =>
      `${kind.id}: ${kind.label} (${kind.markers[0]}); syntax checks ${yes(kind.syntaxChecks)}, semantic review ${yes(kind.semanticReview)}`,
  );
  return {
    isError: false,
    text: [
      `Diagram kinds (${result.kinds.length}); files ending ${result.extensions.join(" ")}, kind detected from the text:`,
      ...lines,
    ].join("\n"),
    structured: result as unknown as Record<string, unknown>,
  };
}
