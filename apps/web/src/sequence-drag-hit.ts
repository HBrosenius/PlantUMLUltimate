import type { SequenceMessage, SequenceParticipant } from "@plantuml-studio/diagram-sequence";

/** A message's accessible name with both endpoints, as in "Request from User to System". */
export function sequenceMessageName(message: SequenceMessage, participants: readonly SequenceParticipant[]): string {
  const named = (id: string) => participants.find((item) => item.id === id)?.label ?? id;
  return `${message.label || "unlabelled"} from ${named(message.from)} to ${named(message.to)}`;
}

/**
 * A participant is drawn twice, as a head box and again as a foot box. Only the first of each is a tab stop; the
 * other keeps its pointer target so it can still be dragged.
 */
export function demoteRepeatedParticipantStops(root: Element) {
  const seen = new Set<string>();
  for (const hit of root.querySelectorAll("rect[data-sequence-drag-hit][data-sequence-participant-id]")) {
    const id = hit.getAttribute("data-sequence-participant-id") ?? "";
    if (!seen.has(id)) {
      seen.add(id);
      continue;
    }
    hit.removeAttribute("tabindex");
    hit.removeAttribute("role");
    hit.setAttribute("aria-hidden", "true");
  }
}

export function addDragHitTarget(
  element: SVGGraphicsElement,
  attribute: "data-sequence-participant-id" | "data-sequence-message-id" | "data-sequence-structure-id",
  id: string,
  label: string,
  horizontalPadding: number,
  verticalPadding: number,
  fullRow: boolean,
) {
  try {
    const box = element.getBBox();
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const svg = element.ownerSVGElement;
    const viewBox = svg?.viewBox.baseVal;
    rect.setAttribute("x", String(fullRow && viewBox?.width ? viewBox.x : box.x - horizontalPadding));
    rect.setAttribute("y", String(box.y - verticalPadding));
    rect.setAttribute(
      "width",
      String(fullRow && viewBox?.width ? viewBox.width : Math.max(52, box.width + horizontalPadding * 2)),
    );
    rect.setAttribute("height", String(Math.max(24, box.height + verticalPadding * 2)));
    rect.setAttribute("data-sequence-drag-hit", "true");
    rect.setAttribute(attribute, id);
    rect.setAttribute("data-draggable", "true");
    rect.setAttribute("aria-label", label);
    rect.setAttribute("tabindex", "0");
    rect.setAttribute("role", "button");
    const transform = element.getAttribute("transform");
    if (transform) rect.setAttribute("transform", transform);
    // Appending makes the transparent target the topmost SVG hit surface while leaving the diagram visible.
    (svg ?? element.parentElement)?.appendChild(rect);
  } catch {
    // Some SVG implementations cannot measure text until after first paint; the text itself remains draggable.
  }
}
