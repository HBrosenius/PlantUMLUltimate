// Drop targets a Sequence drag measures once at drag start, and the nearest-target lookups over them.

export function participantTargetPositions(root: HTMLDivElement | null): Array<{ id: string; x: number }> {
  const anchors = [
    ...(root?.querySelectorAll<SVGGraphicsElement>(".sequence-participant-anchor[data-sequence-participant-id]") ?? []),
  ];
  const candidates = anchors.length
    ? anchors
    : [...(root?.querySelectorAll<SVGGraphicsElement>("text[data-sequence-participant-id]") ?? [])];
  return candidates.flatMap((element) => {
    const id = element.getAttribute("data-sequence-participant-id");
    if (!id) return [];
    const rect = element.getBoundingClientRect();
    return [{ id, x: rect.left + rect.width / 2 }];
  });
}

export function timelineTargetPositions(root: HTMLDivElement | null): Array<{ id: string; y: number }> {
  const positions = new Map<string, number>();
  for (const element of root?.querySelectorAll<SVGGraphicsElement>(
    "[data-sequence-drag-hit][data-sequence-message-id], .sequence-structure-grip[data-sequence-structure-id]",
  ) ?? []) {
    const id = element.getAttribute("data-sequence-message-id") ?? element.getAttribute("data-sequence-structure-id");
    if (!id || positions.has(id)) continue;
    const rect = element.getBoundingClientRect();
    positions.set(id, rect.top + rect.height / 2);
  }
  return [...positions].map(([id, y]) => ({ id, y }));
}

export function nearestTimelineAtY(
  clientY: number,
  excludedId: string,
  targets: Array<{ id: string; y: number }> = [],
) {
  return targets
    .filter((item) => item.id !== excludedId)
    .sort((a, b) => Math.abs(a.y - clientY) - Math.abs(b.y - clientY))[0]?.id;
}

export function nearestParticipantAtX(
  root: HTMLDivElement | null,
  clientX: number,
  excludedId?: string,
  targets = participantTargetPositions(root),
): string | undefined {
  return targets
    .map((element) => {
      return { id: element.id, distance: Math.abs(element.x - clientX) };
    })
    .filter((item) => item.id && item.id !== excludedId)
    .sort((a, b) => a.distance - b.distance)[0]?.id;
}
