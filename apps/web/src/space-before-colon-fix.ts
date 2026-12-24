import { spaceBeforeColon } from "@plantuml-studio/diagram-tree";

export interface RemoveSpaceFix {
  from: number;
  to: number;
  replacement: string;
  message: string;
}

/** Removes the blanks before the colon of each line that has the `space-before-colon` error. */
export function removeSpaceFixes(
  source: string,
  diagnostics: readonly { code?: string; range: { from: number; to: number } }[],
): RemoveSpaceFix[] {
  return diagnostics.flatMap((item) => {
    const blanks =
      item.code === "space-before-colon" ? spaceBeforeColon(source.slice(item.range.from, item.range.to)) : undefined;
    return blanks
      ? [
          {
            from: item.range.from + blanks.from,
            to: item.range.from + blanks.to,
            replacement: "",
            message: "Remove the space before the colon",
          },
        ]
      : [];
  });
}
