import { useEffect, type RefObject } from "react";

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/**
 * The accessible name of a rendered diagram as a whole, such as "Class diagram, 5 elements, 2 relationships".
 * Callers pass counts from the parsed document they already hold. Kinds without relationships leave them out.
 */
export function diagramSummaryName(kindLabel: string, elements: number, relationships?: number): string {
  const parts = [kindLabel, count(elements, "element", "elements")];
  if (relationships !== undefined) parts.push(count(relationships, "relationship", "relationships"));
  return parts.join(", ");
}

/**
 * Names the renderer's root `<svg>` as a group. It is not an image because its elements are focusable, and a
 * group keeps them reachable while giving the whole diagram a name. Runs after every render of the preview, and as
 * a passive effect so that it follows the layout effects through which some previews replace the SVG's markup:
 * setting two attributes is cheaper than tracking which render replaced it.
 */
export function useDiagramSvgName(host: RefObject<Element | null>, name: string, selector = "svg"): void {
  useEffect(() => {
    const svg = host.current?.querySelector(selector);
    if (!svg) return;
    if (svg.getAttribute("role") !== "group") svg.setAttribute("role", "group");
    if (svg.getAttribute("aria-label") !== name) svg.setAttribute("aria-label", name);
  });
}

/** useDiagramSvgName with the name built from counts: the one-line form for previews with little room to grow. */
export function useDiagramSvgSummary(
  host: RefObject<Element | null>,
  selector: string,
  kindLabel: string,
  elements: number,
  relationships?: number,
): void {
  useDiagramSvgName(host, diagramSummaryName(kindLabel, elements, relationships), selector);
}
