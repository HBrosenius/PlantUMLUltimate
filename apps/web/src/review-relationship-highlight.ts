/**
 * Finds the drawn shapes of a changed relationship in a rendered Class, Use Case or C4 SVG, so version history can
 * highlight both ends and the connecting line instead of only the label.
 *
 * The engine writes `<g class="entity" id="ent0001" data-qualified-name="Order">` (or `class="cluster"` for a
 * boundary or package) for every element and `<g class="link" data-entity-1="ent0001" data-entity-2="ent0002">` for
 * every relationship, with the label text inside the link group. The relationship's endpoints are matched to the
 * entity groups by qualified name (the last dotted segment is the alias or name), so nothing here builds a pattern
 * from source text.
 */
export type RelationshipShapes = {
  /** The entity or cluster groups of the two endpoints that could be told apart. */
  ends: Element[];
  /** The link group, when exactly one drawn link matches. */
  link?: Element;
};

/** `:Name:`, `(Name)` and `"Name"` wrappers and letter case do not take part in the comparison. */
function normalizeName(value: string): string {
  let text = value.trim();
  const wrapped = (open: string, close: string) => text.length > 1 && text.startsWith(open) && text.endsWith(close);
  for (const [open, close] of [
    [":", ":"],
    ["(", ")"],
    ['"', '"'],
  ] as const) {
    if (wrapped(open, close)) text = text.slice(1, -1).trim();
  }
  return text.toLowerCase();
}

function findEntity(entities: readonly Element[], name: string): Element | undefined {
  const wanted = normalizeName(name);
  if (!wanted) return undefined;
  const qualified = (entity: Element) => normalizeName(entity.getAttribute("data-qualified-name") ?? "");
  const exact = entities.filter((entity) => qualified(entity) === wanted);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return undefined;
  const byLastSegment = entities.filter((entity) => qualified(entity).split(".").at(-1) === wanted);
  return byLastSegment.length === 1 ? byLastSegment[0] : undefined;
}

/**
 * The two end shapes and, when it can be told apart, the link between `from` and `to` (either way round, since the
 * engine stores some arrow directions reversed). Several links between the same pair are narrowed by their label
 * text; an unlabeled relationship then prefers the links that draw no text.
 */
export function findRelationshipShapes(
  root: ParentNode,
  target: { from: string; to: string; label?: string },
): RelationshipShapes {
  const entities = [...root.querySelectorAll("g.entity[data-qualified-name], g.cluster[data-qualified-name]")];
  const first = findEntity(entities, target.from);
  const second = findEntity(entities, target.to);
  const ends = [first, second].filter((end): end is Element => end !== undefined);
  if (!first || !second || first === second) return { ends };
  const pair = [...root.querySelectorAll("g.link[data-entity-1][data-entity-2]")].filter((link) => {
    const one = link.getAttribute("data-entity-1");
    const two = link.getAttribute("data-entity-2");
    return (one === first.id && two === second.id) || (one === second.id && two === first.id);
  });
  const labelOf = (link: Element) => [...link.querySelectorAll("text")].map((text) => text.textContent?.trim() ?? "");
  const label = target.label?.trim();
  const narrowed = label
    ? pair.filter((link) => labelOf(link).includes(label))
    : pair.filter((link) => labelOf(link).every((text) => !text));
  const candidates = narrowed.length ? narrowed : pair;
  return candidates.length === 1 ? { ends, link: candidates[0]! } : { ends };
}
