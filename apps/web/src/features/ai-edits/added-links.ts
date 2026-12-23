/**
 * Links a proposal adds that the original document did not have. Diagram text can come from collaborators or Git,
 * so a prompt-injected proposal could slip in a new `[[https://…]]` target; the review flags those for a second look.
 */
import { hunksOf, type ReviewGroup } from "@plantuml-studio/review-core";

const BRACKET_LINK = /\[\[\s*([^\s\]{]+)/g;
const URL_STRING = /https?:\/\/[^\s"'<>\]{})]+/gi;

function clean(target: string): string {
  return target.replace(/[.,;:!?]+$/, "").trim();
}

/** Every link target in the text: `[[target …]]` targets and bare `http(s)://` strings, normalised for comparison. */
export function linkTargets(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(BRACKET_LINK)) found.add(clean(match[1]!));
  for (const match of text.matchAll(URL_STRING)) found.add(clean(match[0]));
  found.delete("");
  return [...found];
}

/** A short label for the warning: the host of a URL, otherwise the target as written. */
export function linkLabel(target: string): string {
  try {
    const url = new URL(target);
    if (url.hostname) return url.hostname;
  } catch {
    // Not an absolute URL (a relative link, an anchor or a scheme without a host): show it as written.
  }
  return target.length > 60 ? `${target.slice(0, 57)}...` : target;
}

/** Link targets in `after` that `before` does not contain. */
export function addedLinks(before: string, after: string): string[] {
  const known = new Set(linkTargets(before));
  return linkTargets(after).filter((target) => !known.has(target));
}

export function linkWarning(targets: readonly string[]): string {
  const labels = [...new Set(targets.map(linkLabel))];
  const shown = labels.slice(0, 3).join(", ") + (labels.length > 3 ? `, and ${labels.length - 3} more` : "");
  return labels.length === 1
    ? `Adds a link to ${shown} — check it before applying.`
    : `Adds links to ${shown} — check them before applying.`;
}

/** Warnings by group id for the groups whose replacement text adds a link the original source did not have. */
export function linkWarningsByGroup(
  before: string,
  groups: readonly ReviewGroup[],
  after: string,
): ReadonlyMap<string, string> {
  const known = new Set(linkTargets(before));
  const warnings = new Map<string, string>();
  for (const group of groups) {
    const added = linkTargets(
      hunksOf(group)
        .flatMap((hunk) => hunk.replacement)
        .join("\n"),
    ).filter((target) => !known.has(target));
    if (added.length) warnings.set(group.id, linkWarning(added));
  }
  // Links the groups do not account for (an unclassified rewrite) still get one proposal-level warning.
  if (!warnings.size) {
    const added = addedLinks(before, after);
    if (added.length) warnings.set("*", linkWarning(added));
  }
  return warnings;
}
