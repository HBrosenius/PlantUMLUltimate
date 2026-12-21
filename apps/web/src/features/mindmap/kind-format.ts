import type { KindFormatHooks } from "../../kind-analysis-types";

/** The kind's own line rules for the source formatter. Loaded with the Format source dialog, not with the main chunk. */
export const mindmapFormat: KindFormatHooks = {
  statement(text) {
    // Mindmap markers and indentation (significant in the Markdown form) remain exactly authored.
    if (/^(?:\*+|[+-]+|#+)(?:\[#?\w+\]|_)*(?::|\s+)\S/.test(text)) return "keep";
    // Side and direction lines: indentation only.
    if (/^(?:(?:left|right) side|(?:left to right|top to bottom|right to left|bottom to top) direction)$/i.test(text))
      return "indent";
    return undefined;
  },
};
