import type { KindFormatHooks } from "../../kind-analysis-types";

/** The kind's own line rules for the source formatter. Loaded with the Format source dialog, not with the main chunk. */
export const wbsFormat: KindFormatHooks = {
  // WBS prefixes and label whitespace remain exactly authored.
  statement: (text) => (/^(?:\*+|[+-]+)\s+\S/.test(text) ? "keep" : undefined),
};
