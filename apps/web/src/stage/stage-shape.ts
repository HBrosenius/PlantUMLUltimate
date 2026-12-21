import type { TextRange } from "./stage-selection";

/** Small helpers shared by the stage selection descriptions (the generic one and the per-kind ones). */
export interface RangedItem {
  sourceRange?: TextRange | undefined;
  range?: TextRange | undefined;
}

export const cssEscape = (value: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(value) : value);

export function unionRange(ranges: Array<TextRange | undefined>): TextRange | undefined {
  const present = ranges.filter((range): range is TextRange => Boolean(range));
  if (!present.length) return undefined;
  return { from: Math.min(...present.map((range) => range.from)), to: Math.max(...present.map((range) => range.to)) };
}

export const rangeOf = (item: RangedItem | undefined) => item?.sourceRange ?? item?.range;
